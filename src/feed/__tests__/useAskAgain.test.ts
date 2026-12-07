// @vitest-environment jsdom
import { createElement, act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SlideQueue } from "@/lib/slideshow/queue";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const { useAskAgain, ASK_AGAIN_MAX } = await import("../useAskAgain");

/** A queue whose fields the test sets; a screen re-renders on each change, as the registry's version does. */
function fakeQueue() {
  const q = {
    posts: [],
    exhausted: false,
    loading: false,
    error: null,
    cause: null,
    stats: { hidden: 0, blacklisted: 0 },
    query: "q",
    ensure: vi.fn(() => Promise.resolve()),
    remove() {},
    patch() {},
    retry() {},
    setRules() {},
  } as unknown as { -readonly [K in keyof SlideQueue]: SlideQueue[K] } & { ensure: ReturnType<typeof vi.fn> };
  return q;
}

describe("useAskAgain (P7: a feed cancelled during its first page is asked again)", () => {
  const roots: (() => void)[] = [];
  afterEach(() => {
    for (const u of roots.splice(0)) u();
  });

  /** The hook on a screen; the returned function re-renders it (the registry's version bump). */
  function mount(q: SlideQueue, inReach = true) {
    const Screen = ({ n: _n }: { n: number }): ReactNode => {
      void _n;
      useAskAgain(q, inReach);
      return null;
    };
    const root = createRoot(document.createElement("div"));
    let n = 0;
    const rerender = () => act(() => root.render(createElement(Screen, { n: n++ })));
    rerender();
    roots.push(() => act(() => root.unmount()));
    return rerender;
  }

  it("asks again when a load ends with nothing and the feed isn't over or failed", () => {
    const q = fakeQueue();
    const render = mount(q);
    q.loading = true;
    render();
    expect(q.ensure).not.toHaveBeenCalled();
    // cancelled: loading falls, no posts, no error
    q.loading = false;
    render();
    expect(q.ensure).toHaveBeenCalledTimes(1);
    expect(q.ensure).toHaveBeenCalledWith(-1);
  });

  it("not when the feed is over, failed or the end is out of reach, and never more than a few times for the same count", () => {
    const q = fakeQueue();
    const render = mount(q);
    for (let i = 0; i < ASK_AGAIN_MAX + 3; i++) {
      q.loading = true;
      render();
      q.loading = false;
      render();
    }
    expect(q.ensure).toHaveBeenCalledTimes(ASK_AGAIN_MAX);
    // a page came in: it may ask again
    (q.posts as unknown[]).push({ id: 1 });
    q.loading = true;
    render();
    q.loading = false;
    render();
    expect(q.ensure).toHaveBeenCalledTimes(ASK_AGAIN_MAX + 1);

    const failed = fakeQueue();
    const r2 = mount(failed);
    failed.loading = true;
    r2();
    failed.loading = false;
    (failed as { error: string | null }).error = "Couldn't reach Inkbunny";
    r2();
    expect(failed.ensure).not.toHaveBeenCalled();

    const far = fakeQueue();
    const r3 = mount(far, false);
    far.loading = true;
    r3();
    far.loading = false;
    r3();
    expect(far.ensure).not.toHaveBeenCalled();
  });
});
