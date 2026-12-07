import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Code the screen on show doesn't need waits for its first pictures (src/shell/lazy.ts, DECISIONS 2026-12-07). */

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const load = () => import("../lazy");

describe("afterFirstPictures", () => {
  it("waits for two pictures to answer, then for the next idle moment (a short timer without one)", async () => {
    const { afterFirstPictures, pictureSettled } = await load();
    const go = vi.fn();
    afterFirstPictures(go);
    // no 1.5 s timer any more: nothing goes while the first pictures load
    await vi.advanceTimersByTimeAsync(2000);
    pictureSettled();
    await vi.advanceTimersByTimeAsync(500);
    expect(go).not.toHaveBeenCalled();
    pictureSettled();
    await vi.advanceTimersByTimeAsync(150);
    expect(go).toHaveBeenCalledTimes(1);
    // later callers find them in already
    const late = vi.fn();
    afterFirstPictures(late);
    await vi.advanceTimersByTimeAsync(150);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("goes after its ceiling on a screen with no pictures, through requestIdleCallback when there is one", async () => {
    const idle = vi.fn((f: () => void) => setTimeout(f, 10) as unknown as number);
    vi.stubGlobal("requestIdleCallback", idle);
    vi.stubGlobal("cancelIdleCallback", (id: number) => clearTimeout(id));
    const { afterFirstPictures, FIRST_PICTURES_MS } = await load();
    const go = vi.fn();
    afterFirstPictures(go);
    await vi.advanceTimersByTimeAsync(FIRST_PICTURES_MS - 1);
    expect(go).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("a cancel before then runs nothing", async () => {
    const { afterFirstPictures, pictureSettled } = await load();
    const go = vi.fn();
    const cancel = afterFirstPictures(go);
    cancel();
    pictureSettled();
    pictureSettled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(go).not.toHaveBeenCalled();
  });
});
