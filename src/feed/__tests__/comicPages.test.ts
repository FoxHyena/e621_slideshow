// @vitest-environment jsdom
import { createElement as h, act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import type { Post } from "@/lib/e621/types";
import { e6Id } from "@/lib/ib/ids";
import { aroundOf, END, mergeBatch, pageWaiting, releaseSpeed, settleMs, stepFrom, turnsOn, WAIT } from "../comicPages";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** e621's answers, one deferred promise per `id:` ask, in the order asked */
const asks: { q: string; lane: string | undefined; resolve: (p: Post[]) => void; reject: (e: unknown) => void }[] = [];
vi.mock("@/lib/e621/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/e621/client")>()),
  searchPosts: (q: string, _page: number, _limit: number, _creds: unknown, _signal: unknown, lane?: string) =>
    new Promise<Post[]>((resolve, reject) => asks.push({ q, lane, resolve, reject })),
}));
vi.mock("@/state/session", async () => {
  const { createStore } = await import("@/state/store");
  const store = createStore({ creds: null, user: null, ready: true });
  return { getSession: () => ({ store }) };
});

const post = (n: number) => makePost({ id: e6Id(n) });

describe("a comic's pages, as they come", () => {
  it("puts one batch's answer in its place; a page e621 didn't send, or sent deleted, is null", () => {
    const ids = [1, 2, 3, 4, 5];
    const got = new Map([
      [3, post(3)],
      [4, { ...post(4), flags: { deleted: true } } as Post],
    ]);
    const list = mergeBatch([], ids, 1, 2, got);
    expect(list.map((p) => (p === undefined ? "?" : p === null ? "-" : p.id))).toEqual(["?", "?", e6Id(3), "-", "?"]);
  });
  it("a failed batch keeps what an earlier ask had", () => {
    const before = [post(1), post(2), null];
    expect(mergeBatch(before, [1, 2, 3], 0, 2, null)).toEqual(before);
  });
  it("a page whose batch is out, and isn't known from before, is waiting", () => {
    const list = [post(1), undefined, undefined, post(4)];
    const out = new Set([1]);
    expect(pageWaiting(list, out, 0, 2)).toBe(false);
    expect(pageWaiting(list, out, 2, 2)).toBe(true);
    expect(pageWaiting(list, out, 3, 2)).toBe(false);
    expect(pageWaiting(list, undefined, 2, 2)).toBe(false);
  });
});

describe("where a turn lands", () => {
  const land = (yes: number[], wait: number[] = []) => (i: number) => (wait.includes(i) ? ("wait" as const) : yes.includes(i));
  it("passes the pages it can't land on, and stops at either end", () => {
    expect(stepFrom(6, 2, 1, land([0, 1, 2, 4, 5]))).toBe(4);
    expect(stepFrom(6, 2, -1, land([0, 2]))).toBe(0);
    expect(stepFrom(6, 5, 1, land([0, 1, 2, 3, 4, 5]))).toBe(END);
    expect(stepFrom(6, 0, -1, land([0, 1]))).toBe(END);
    expect(stepFrom(6, -1, 1, land([0, 1]))).toBe(END);
  });
  it("waits at a page still on its way rather than skip it", () => {
    expect(stepFrom(6, 2, 1, land([2, 4], [3]))).toBe(WAIT);
    expect(stepFrom(6, 2, 1, land([2, 5], [4]))).toBe(WAIT);
  });
  it("has two pages ready each way, and a third ahead the way the pages are turning, nearest first", () => {
    const all = land([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(aroundOf(10, 5, 0, all)).toEqual([6, 4, 7, 3]);
    expect(aroundOf(10, 5, 1, all)).toEqual([6, 4, 7, 3, 8]);
    expect(aroundOf(10, 5, -1, all)).toEqual([6, 4, 7, 3, 2]);
    expect(aroundOf(10, 1, 0, land([0, 1, 3, 5, 9]))).toEqual([3, 0, 5]);
    expect(aroundOf(10, 1, 0, land([0, 1, 2], [3]))).toEqual([2, 0]);
  });
});

describe("a sideways drag", () => {
  it("turns past 60 px, or flung that way past 20", () => {
    expect(turnsOn(-61, 0, 60, 20, 0.45)).toBe(true);
    expect(turnsOn(-40, 0, 60, 20, 0.45)).toBe(false);
    expect(turnsOn(-40, -0.8, 60, 20, 0.45)).toBe(true);
    expect(turnsOn(-10, -2, 60, 20, 0.45)).toBe(false);
    expect(turnsOn(40, 0.8, 60, 20, 0.45)).toBe(true);
  });
  it("doesn't turn when flung back toward where it began, however far it went", () => {
    expect(turnsOn(-120, 0.8, 60, 20, 0.45)).toBe(false);
    expect(turnsOn(-120, 0.2, 60, 20, 0.45)).toBe(true);
  });
  it("knows the finger's speed over its last moves, and none when it rested first", () => {
    const seen = [
      { x: 100, t: 0 },
      { x: 90, t: 50 },
      { x: 70, t: 70 },
      { x: 50, t: 90 },
    ];
    expect(releaseSpeed(seen, { x: 40, t: 100 })).toBeCloseTo((40 - 90) / 50);
    expect(releaseSpeed(seen, { x: 50, t: 400 })).toBe(0);
    expect(releaseSpeed([], { x: 50, t: 400 })).toBe(0);
  });
  it("settles in one motion: no longer than a turn, quicker when flung or nearly there", () => {
    expect(settleMs(400, 400, 0, 320)).toBe(320);
    expect(settleMs(200, 400, 0, 320)).toBe(160);
    expect(settleMs(300, 400, 3, 320)).toBe(200);
    expect(settleMs(10, 400, 0, 320)).toBe(140);
    expect(settleMs(-300, 400, -3, 320)).toBe(200);
  });
});

// ---- usePages: each hundred shows as it comes ------------------------------------------------

const { usePagesOf } = await import("../comics");
type Got = ReturnType<typeof usePagesOf>;

let root: Root;
let host: HTMLDivElement;
let seen: Got;
beforeEach(() => {
  asks.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const report = (got: Got) => void (seen = got);
function Probe({ ids, pool }: { ids: number[]; pool: number }) {
  const got = usePagesOf({ pool: { id: pool, name: "Riverbank", category: "series", post_ids: ids }, name: "Riverbank", page: 1, total: ids.length });
  useLayoutEffect(() => report(got));
  return null;
}
const answer = (k: number, ids: number[]) => act(async () => void asks[k].resolve(ids.map(post)));
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe("usePages", () => {
  it("shows the first hundred as soon as it answers, and the rest as each comes; a turn waits on the ones still out", async () => {
    const ids = range(1, 250);
    act(() => root.render(h(Probe, { ids, pool: 501 })));
    expect(asks.map((a) => a.lane)).toEqual(["user", "bg", "bg"]);
    expect(seen.list).toBeNull();
    await answer(0, range(1, 100));
    expect(seen.list).toHaveLength(250);
    expect(seen.list![0]?.id).toBe(e6Id(1));
    expect(seen.waiting(50)).toBe(false);
    expect(seen.waiting(150)).toBe(true);
    expect(seen.waiting(220)).toBe(true);
    // the third hundred comes before the second: shown at once
    await answer(2, range(201, 50));
    expect(seen.list![220]?.id).toBe(e6Id(221));
    expect(seen.waiting(220)).toBe(false);
    expect(seen.waiting(150)).toBe(true);
    await answer(1, range(101, 100));
    expect(seen.list![150]?.id).toBe(e6Id(151));
    expect(seen.waiting(150)).toBe(false);
  });

  it("a hundred that fails leaves its pages not known (a turn lands on them) and asks again later", async () => {
    vi.useFakeTimers();
    try {
      const ids = range(1001, 150);
      act(() => root.render(h(Probe, { ids, pool: 502 })));
      await answer(0, range(1001, 99));
      // page 100 wasn't sent: null
      expect(seen.list![99]).toBeNull();
      await act(async () => void asks[1].reject(new Error("e621 is busy")));
      expect(seen.waiting(120)).toBe(false);
      expect(seen.list![120]).toBeUndefined();
      expect(asks).toHaveLength(2);
      // 30 s on, the comic is asked again (both hundreds), and what came before stays shown meanwhile
      await act(async () => void vi.advanceTimersByTime(30_000));
      expect(asks).toHaveLength(4);
      expect(seen.list![0]?.id).toBe(e6Id(1001));
      expect(seen.waiting(120)).toBe(true);
      expect(seen.waiting(10)).toBe(false);
      await answer(3, range(1101, 50));
      expect(seen.list![120]?.id).toBe(e6Id(1121));
    } finally {
      vi.useRealTimers();
    }
  });
});
