import { describe, expect, it } from "vitest";
import { ahead, EVEN_AT, tally, teamDraft } from "./interleave";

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
  it("goes on with the longer list when one runs out", () => {
    expect(teamDraft([1], [2, 3, 4], () => true).order).toEqual([1, 2, 3, 4]);
    expect(teamDraft([], [], () => true).order).toEqual([]);
  });
  it("says it's early until the difference is real", () => {
    expect(ahead({ picks: 90, favs: 40 }, { picks: 90, favs: 2 })).toBe("early");
    expect(ahead({ picks: 120, favs: 14 }, { picks: 118, favs: 6 })).toBe("early");
    expect(ahead({ picks: 400, favs: 60 }, { picks: 400, favs: 20 })).toBe("pred");
    expect(ahead({ picks: 400, favs: 20 }, { picks: 400, favs: 60 })).toBe("today");
    expect(ahead({ picks: EVEN_AT, favs: 50 }, { picks: EVEN_AT, favs: 52 })).toBe("even");
  });
  it("counts a post once, for whoever placed it first, and only what was seen", () => {
    expect(
      tally([{ id: 1, by: "pred" }, { id: 1, by: "today", did: ["fav"] }, { id: 2, by: "today" }, { id: 3, did: ["fav"] }, { id: 4, by: "try", did: ["fav"] }]),
    ).toEqual({ pred: { picks: 1, favs: 1 }, today: { picks: 1, favs: 0 } });
  });
});
