import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The busy re-ask and the cap said once (S1g review rounds 2 and 3; docs/inkbunny/UX.md §12): a screen that
 * asks Inkbunny for one submission asks again by itself after "slow down", at most five times in a row.
 */
let panel: typeof import("@/components/IbAskPanel");
let pages: typeof import("@/lib/slideshow/pages");

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  panel = await import("@/components/IbAskPanel");
  pages = await import("@/lib/slideshow/pages");
});
afterAll(() => vi.unstubAllEnvs());

const busy = (until: number | null) => ({ message: "Inkbunny asked us to slow down", cause: "busy" as const, until, n: 1 });

describe("the busy re-ask", () => {
  it("a screen asks again by itself for five busy answers in a row, then waits for Try now (BUSY_AUTO_MAX)", () => {
    expect([0, 1, 4].map(panel.autoAllowed)).toEqual([true, true, true]);
    expect([5, 6].map(panel.autoAllowed)).toEqual([false, false]);
  });

  it("the timer asks once when the lane's wait is up, never when auto is off or the cause isn't busy, and stops on unmount", () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const retry = vi.fn();
      panel.scheduleBusyRetry(busy(now + 30_000), true, retry, now);
      vi.advanceTimersByTime(29_999);
      expect(retry).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(retry).toHaveBeenCalledTimes(1);

      const off = vi.fn();
      panel.scheduleBusyRetry(busy(now + 1000), false, off, now);
      panel.scheduleBusyRetry({ ...busy(now + 1000), cause: "unreachable" }, true, off, now);
      vi.advanceTimersByTime(60_000);
      expect(off).not.toHaveBeenCalled();

      const gone = vi.fn();
      panel.scheduleBusyRetry(busy(now + 5000), true, gone, now)();
      vi.advanceTimersByTime(60_000);
      expect(gone).not.toHaveBeenCalled();

      // no known wait: 30 s; a wait already past: a second
      const unknown = vi.fn();
      panel.scheduleBusyRetry(busy(null), true, unknown, now);
      vi.advanceTimersByTime(29_999);
      expect(unknown).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(unknown).toHaveBeenCalledTimes(1);
      const past = vi.fn();
      panel.scheduleBusyRetry(busy(now - 5000), true, past, now);
      vi.advanceTimersByTime(1000);
      expect(past).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a lane that isn't paused (0) has no wait to count to, so the panel counts its own 30 s", () => {
    expect(panel.askError(new Error("x"), 0).until).toBeNull();
    expect(panel.askError(new Error("x"), 123).until).toBe(123);
  });
});

describe("the cap, said once", () => {
  it("two moves meeting it together: only the first says so; moving off the end allows it again", () => {
    const cap = pages.capOnce();
    expect(cap.seen()).toBe(false);
    expect([cap.hit(), cap.hit()]).toEqual([true, false]);
    expect(cap.seen()).toBe(true);
    cap.reset();
    expect([cap.seen(), cap.hit()]).toEqual([false, true]);
  });
});
