import { describe, expect, it } from "vitest";
import { capToastDue, isToastCause, offToastDue } from "../bothNotices";

/**
 * Which of Both's notices are a toast, and when one is asked for (DESIGN.md "Notices on Both: a toast, or a row with a button"):
 * once, never again on a render, a refill or coming back to the tab.
 */
describe("which notice is a toast", () => {
  it("the hour's limit and 'isn't available' have nothing to press; the rest stay rows", () => {
    expect(isToastCause("ib", "cap")).toBe(true);
    expect(isToastCause("ib", "off")).toBe(true);
    for (const c of ["unreachable", "busy", "signed-out", "bug"]) expect(isToastCause("ib", c), c).toBe(false);
    // e621 never has either
    expect(isToastCause("e6", "unreachable")).toBe(false);
  });
});

describe("the hour's limit toast", () => {
  /** Walks the rule over a list of (on, visible) moments, as the screen's effect does; returns the moments that toasted. */
  const walk = (steps: Array<[on: boolean, visible: boolean]>) => {
    let told = false;
    const fired: number[] = [];
    steps.forEach(([on, visible], i) => {
      const d = capToastDue(told, on, visible);
      told = d.told;
      if (d.fire) fired.push(i);
    });
    return fired;
  };

  it("once when it is reached on a screen that shows, not on every render or refill after", () => {
    expect(walk([[false, true], [true, true], [true, true], [true, true]])).toEqual([1]);
  });

  it("once when a screen is first shown while it is on", () => {
    expect(walk([[true, true], [true, true]])).toEqual([0]);
  });

  it("a screen that is hidden when it is reached says it when it is first shown", () => {
    expect(walk([[false, false], [true, false], [true, false], [true, true], [true, true]])).toEqual([3]);
  });

  it("not on coming back to the tab", () => {
    expect(walk([[true, true], [true, false], [true, true], [true, false], [true, true]])).toEqual([0]);
  });

  it("when it lifts and is reached again, it is new", () => {
    expect(walk([[true, true], [true, true], [false, true], [true, true]])).toEqual([0, 3]);
  });
});

describe("the 'isn't available right now' toast", () => {
  it("once per visit to the app, not per screen: the told flag is the visit's", () => {
    let told = false;
    const fired: string[] = [];
    // three screens one after another, each shown while it is off
    for (const screen of ["following", "favorites", "results", "following"]) {
      const d = offToastDue(told, true, true);
      told = d.told;
      if (d.fire) fired.push(screen);
    }
    expect(fired).toEqual(["following"]);
  });

  it("waits for a screen that shows, and says nothing while it is not off", () => {
    expect(offToastDue(false, true, false)).toEqual({ told: false, fire: false });
    expect(offToastDue(false, false, true)).toEqual({ told: false, fire: false });
    expect(offToastDue(false, true, true)).toEqual({ told: true, fire: true });
  });
});
