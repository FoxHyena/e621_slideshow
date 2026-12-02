// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteFailure } from "@/lib/ib/merge";
import { createStore } from "@/state/store";
import type { IbFlags } from "@/state/ibFlags";
import { ScreenContext } from "@/shell/context";

/**
 * The real BothRow, run: Inkbunny's back-off counted to its real end and retried once (a hidden tab, then back, is one retry),
 * and the two toasts asked for once (the limit per screen, "isn't available" per visit and account).
 */
const flags = createStore<IbFlags>({ on: true, user: "me", hearts: "ok" });
vi.mock("@/state/ibFlags", () => ({ getIbFlags: () => ({ store: flags }) }));
const say = vi.fn();
vi.mock("@/shell/toast", () => ({ toast: (...a: unknown[]) => say(...a) }));
vi.mock("@/nav/scroll", () => ({ scrollY: () => 0 }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fail = (site: "e6" | "ib", cause: SiteFailure["cause"], resumeAt?: number): SiteFailure => ({ site, cause, message: "", resumeAt });
let root: Root;
let host: HTMLElement;

async function mount(failures: SiteFailure[], o: { visible?: boolean; retry?: () => void; lift?: () => void } = {}) {
  const { BothRow } = await import("../BothRow");
  const ctx = { entry: {} as never, visible: o.visible ?? true, sheet: null, play: null };
  const tree = createElement(ScreenContext.Provider, { value: ctx }, createElement(BothRow, { failures, retry: o.retry ?? (() => {}), lift: o.lift }));
  await act(async () => root.render(tree));
  return (next: SiteFailure[], visible = o.visible ?? true) =>
    act(async () => root.render(createElement(ScreenContext.Provider, { value: { ...ctx, visible } }, createElement(BothRow, { failures: next, retry: o.retry ?? (() => {}), lift: o.lift }))));
}
const setHidden = (h: boolean) => {
  Object.defineProperty(document, "hidden", { value: h, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000_000_000);
  say.mockClear();
  setHidden(false);
  host = document.createElement("div");
  root = createRoot(host);
  flags.set((f) => ({ ...f, on: true, user: "me" }));
  (await import("../BothRow")).resetOffTold();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("the slow-down row counts Inkbunny's real back-off", () => {
  it("says the seconds left, and retries once when it is up", async () => {
    const retry = vi.fn();
    await mount([fail("ib", "busy", Date.now() + 30_000)], { retry });
    expect(host.textContent).toContain("Trying again in 30 s.");
    await act(async () => void vi.advanceTimersByTime(10_000));
    expect(host.textContent).toContain("Trying again in 20 s.");
    expect(retry).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(20_100));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("a hidden tab, then a return, is exactly one retry", async () => {
    const retry = vi.fn();
    await mount([fail("ib", "busy", Date.now() + 30_000)], { retry });
    setHidden(true);
    // ticks are throttled or missed while hidden: five minutes go by
    await act(async () => void vi.advanceTimersByTime(300_000));
    expect(retry).not.toHaveBeenCalled();
    setHidden(false);
    setHidden(false);
    expect(retry).toHaveBeenCalledTimes(1);
    await act(async () => void vi.advanceTimersByTime(60_000));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen and coming back does not start the 30 s over: the words match the wait that is left", async () => {
    const end = Date.now() + 30_000;
    const again = await mount([fail("ib", "busy", end)]);
    await act(async () => void vi.advanceTimersByTime(12_000));
    await again([fail("ib", "busy", end)], false);
    await act(async () => void vi.advanceTimersByTime(5_000));
    await again([fail("ib", "busy", end)], true);
    // the clock is read again as it comes back
    await act(async () => void vi.advanceTimersByTime(1));
    expect(host.textContent).toContain("Trying again in 13 s.");
  });
});

describe("the toasts", () => {
  it("the limit is said once when reached and not again on a refill, a new end of the wait, or a return to the tab", async () => {
    const at = Date.now() + 5 * 60_000;
    const again = await mount([], { visible: true });
    expect(say).not.toHaveBeenCalled();
    await again([fail("ib", "cap", at)]);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][0]).toBe("You've seen a lot from Inkbunny this hour");
    expect(say.mock.calls[0][1]).toMatchObject({ description: "More in 5 min." });
    await again([fail("ib", "cap", at + 60_000)]);
    await again([fail("ib", "cap", at + 60_000)], false);
    await again([fail("ib", "cap", at + 60_000)], true);
    expect(say).toHaveBeenCalledTimes(1);
    // lifted, then reached again
    await again([]);
    await again([fail("ib", "cap", at)]);
    expect(say).toHaveBeenCalledTimes(2);
  });

  it("a screen that is hidden when the limit is reached says it when first shown", async () => {
    const again = await mount([fail("ib", "cap", Date.now() + 120_000)], { visible: false });
    expect(say).not.toHaveBeenCalled();
    await again([fail("ib", "cap", Date.now() + 120_000)], true);
    expect(say).toHaveBeenCalledTimes(1);
  });

  it("'isn't available' is said once per visit, again after a sign-out, and not on another screen of the same account", async () => {
    const off = [fail("ib", "off")];
    const first = await mount(off);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][0]).toBe("Inkbunny isn't available right now");
    await first([]);
    await first(off);
    expect(say).toHaveBeenCalledTimes(1);
    // another Both screen, same visit
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount(off);
    expect(say).toHaveBeenCalledTimes(1);
    // signed out, then off again: a new telling
    await act(async () => flags.set((f) => ({ ...f, user: null })));
    expect(say).toHaveBeenCalledTimes(2);
  });
});

describe("the limit's minutes are read from now when the end of the wait changes", () => {
  it("a new `until` is shown from the time it came, not the time the screen mounted", async () => {
    const { useCapNow, capMore } = await import("@/components/StatePanels");
    let until = Date.now() + 10 * 60_000;
    const Probe = ({ u }: { u: number }) => createElement("span", null, capMore(u, useCapNow(u)));
    await act(async () => root.render(createElement(Probe, { u: until })));
    expect(host.textContent).toBe("More in 10 min.");
    // forty minutes pass in a tab nothing ran in; the wait is now renewed to ten minutes from here
    vi.setSystemTime(Date.now() + 40 * 60_000);
    until = Date.now() + 10 * 60_000;
    await act(async () => root.render(createElement(Probe, { u: until })));
    await act(async () => void vi.advanceTimersByTime(1));
    expect(host.textContent).toBe("More in 10 min.");
  });
});
