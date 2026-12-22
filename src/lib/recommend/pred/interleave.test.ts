import { describe, expect, it } from "vitest";
import { ahead, evidence, EVEN_AT, LOOKS, tally, teamDraft } from "./interleave";
import { seeded } from "./stats";

describe("the scoreboard", () => {
  it("weaves both lists, each post once, each side one pick a round", () => {
    const { order, by } = teamDraft([1, 2, 3, 4], [3, 1, 5, 6], (r) => r % 2 === 0);
    expect([...order].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect([order[0], by.get(1)]).toEqual([1, "pred"]);
    expect([order[1], by.get(3)]).toEqual([3, "today"]);
  });
  it("favors neither: two like lists get as many of the good places", () => {
    let seed = 7;
    const coin = () => ((seed = (seed * 16807) % 2147483647) & 64) > 0;
    let pred = 0;
    for (let k = 0; k < 400; k++) {
      const a = Array.from({ length: 30 }, (_, i) => i + 1);
      const { order, by } = teamDraft(a, a, coin);
      pred += order.slice(0, 1).filter((id) => by.get(id) === "pred").length;
    }
    expect(Math.abs(pred - 200)).toBeLessThan(45);
  });
  it("goes on with the longer list when one runs out, for neither side's count", () => {
    const { order, by } = teamDraft([1], [2, 3, 4], () => true);
    expect(order).toEqual([1, 2, 3, 4]);
    expect([...by]).toEqual([[1, "pred"], [2, "today"]]);
    expect(teamDraft([], [], () => true).order).toEqual([]);
  });
  it("says it's early until the difference is real", () => {
    expect(ahead({ picks: 90, favs: 40 }, { picks: 90, favs: 2 })).toBe("early");
    expect(ahead({ picks: 120, favs: 14 }, { picks: 118, favs: 6 })).toBe("early");
    expect(ahead({ picks: 400, favs: 60 }, { picks: 400, favs: 20 })).toBe("a");
    expect(ahead({ picks: 400, favs: 20 }, { picks: 400, favs: 60 })).toBe("b");
    expect(ahead({ picks: EVEN_AT, favs: 50 }, { picks: EVEN_AT, favs: 52 })).toBe("even");
  });
  it("doesn't favor a side for being seen more", () => {
    // 60 of 300 and 20 of 100: the same
    expect(ahead({ picks: 300, favs: 60 }, { picks: 100, favs: 20 })).toBe("early");
    expect(ahead({ picks: 300, favs: 60 }, { picks: 100, favs: 60 })).toBe("b");
  });
  it("two alike are called ahead in fewer than 1 night in 20, even looked at after every favorite", () => {
    expect(evidence(1, 1)).toBeCloseTo(4 / 6);
    const rnd = seeded(11);
    let wrong = 0;
    for (let k = 0; k < 1000; k++) {
      let [a, b] = [0, 0];
      for (let i = 0; i < 400; i++) {
        if (rnd() < 0.5) a++;
        else b++;
        if (evidence(a, b) >= 20) {
          wrong++;
          break;
        }
      }
    }
    expect(wrong / 1000).toBeLessThan(0.05);
  });
  it("counts a post once, for whoever placed it first, and only what was seen", () => {
    expect(
      tally([{ id: 1, by: "pred" }, { id: 1, by: "today", did: ["fav"] }, { id: 2, by: "today" }, { id: 3, did: ["fav"] }, { id: 4, by: "try", did: ["fav"] }]),
    ).toEqual([{ picks: 1, favs: 1 }, { picks: 1, favs: 0 }]);
  });
  it("two orders nearly the same are judged only where they differ", () => {
    for (const first of [true, false]) {
      const { order, by } = teamDraft([1, 2, 3, 4, 5], [1, 3, 2, 4, 5], () => first, LOOKS, true);
      expect(order).toEqual(first ? [1, 2, 3, 4, 5] : [1, 3, 2, 4, 5]);
      expect(Object.fromEntries(by)).toEqual({ 2: "looks", 3: "blind" });
    }
    const same = teamDraft([1, 2, 3], [1, 2, 3], () => true, LOOKS, true);
    expect([same.order, same.by.size]).toEqual([[1, 2, 3], 0]);
    expect(teamDraft([1], [1, 2, 3], () => true, LOOKS, true).by.size).toBe(0);
  });
  it("that way favors neither side: whose list is called which changes nothing", () => {
    const a = [1, 5, 2, 3, 9, 4, 6, 7, 8];
    const b = [1, 2, 3, 5, 4, 6, 9, 8, 7];
    const coin = (r: number) => r % 3 === 0;
    const one = teamDraft(a, b, coin, LOOKS, true);
    const two = teamDraft(b, a, (r) => !coin(r), LOOKS, true);
    expect(two.order).toEqual(one.order);
    expect([...two.by].map(([id, t]) => [id, t === "looks" ? "blind" : "looks"])).toEqual([...one.by]);
  });
  it("keeps the two comparisons' counts apart", () => {
    const looks = [{ id: 1, by: "pred", did: ["fav"] }, { id: 2, by: "looks", did: ["fav"] }, { id: 3, by: "blind" }, { id: 4 }];
    expect(tally(looks)).toEqual([{ picks: 1, favs: 1 }, { picks: 0, favs: 0 }]);
    expect(tally(looks, LOOKS)).toEqual([{ picks: 1, favs: 1 }, { picks: 1, favs: 0 }]);
    // favorited in one, seen again in the other: the other didn't earn it
    const both = [{ id: 1, by: "pred", did: ["fav"] }, { id: 1, by: "blind" }];
    expect([tally(both)[0].favs, tally(both, LOOKS)[1]]).toEqual([1, { picks: 1, favs: 0 }]);
  });
});
