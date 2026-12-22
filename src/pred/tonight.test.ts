import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "@/lib/recommend/pred/looks";
import { emptyKept, type Kept } from "@/lib/recommend/pred/memory";
import { createStore } from "@/state/store";
import { FEEL_EVERY, FEEL_MS, openTonight } from "./tonight";

const look = (id: number, over: Partial<Look> = {}): Look => ({ id, at: Date.now() + id, s: "feed", m: "image", ms: 9000, ...over });

describe("this visit's looks", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_800_000_000_000 }));
  afterEach(() => void vi.useRealTimers());
  const open = () => {
    const store = createStore<Kept>(emptyKept("a"));
    const feel = vi.fn();
    return { store, feel, t: openTonight({ store }, feel) };
  };
  const some = (t: ReturnType<typeof open>["t"], n: number, from = 0, tag = "scarf") => {
    for (let i = 0; i < n; i++) t.felt(look(from + i), [tag]);
    vi.runAllTimers();
  };

  it("speaks after a few looks, and not again too soon", () => {
    const { feel, t } = open();
    some(t, FEEL_EVERY - 1);
    expect(feel).not.toHaveBeenCalled();
    some(t, 1, 50);
    expect(feel).toHaveBeenCalledTimes(1);
    expect(feel.mock.calls[0][0].n).toBe(FEEL_EVERY);
    some(t, FEEL_EVERY, 100);
    expect(feel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(FEEL_MS);
    some(t, 1, 200);
    expect(feel).toHaveBeenCalledTimes(2);
  });
  it("counts a look told twice once, and a no until it's taken back", () => {
    const { feel, t } = open();
    const at = Date.now();
    t.felt(look(1, { at, ms: 400 }), ["hat"]);
    t.felt(look(1, { at }), ["hat"]);
    t.no(7, ["mud"]);
    t.no(8, ["rain"]);
    t.no(8, null);
    vi.runAllTimers();
    const mood = feel.mock.calls[0][0];
    expect(mood.n).toBe(2);
    expect(mood.tags.get("mud")).toBeLessThan(0);
    expect(mood.tags.get("hat")).toBeGreaterThan(0);
    expect(mood.tags.has("rain")).toBe(false);
  });
  it("Clear forgets tonight too", () => {
    const { store, feel, t } = open();
    some(t, FEEL_EVERY - 1);
    store.set(emptyKept("b"));
    some(t, 1, 50, "hat");
    expect(feel.mock.calls.at(-1)?.[0].tags.has("scarf") ?? false).toBe(false);
  });
});
