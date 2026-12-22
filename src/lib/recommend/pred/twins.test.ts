import { describe, expect, it } from "vitest";
import { e6Id } from "../../ib/ids";
import { MIN_SHARED, pickSeeds, pickTwins, twinVotes, type Favoriter } from "./twins";

const p = (id: number, favs: number) => ({ id: e6Id(id), stats: { fav_count: favs, is_favorited: false, score: { up: 0, down: 0, total: 0 } } });
const who = (...ids: number[]): Favoriter[] => ids.map((id) => ({ id, favorites: 1000 }));

describe("taste twins", () => {
  it("asks only about posts few people favorited, so one page holds everyone", () => {
    const seeds = pickSeeds([p(1, 5), p(2, 20), p(3, 100), p(4, 101), p(5, 4000)]);
    expect(seeds.map((s) => s.stats.fav_count)).toEqual([20, 100]);
  });
  it("spreads the seeds over the favorites instead of taking one evening's", () => {
    const seeds = pickSeeds(Array.from({ length: 300 }, (_, i) => p(i + 1, 50)), 10);
    expect(seeds).toHaveLength(10);
    expect(seeds.at(-1)).toEqual(p(46, 50));
  });
  it("never makes you your own twin", () => {
    const twins = pickTwins([{ favCount: 30, by: who(7, 8) }, { favCount: 30, by: who(7, 8) }], 7);
    expect(twins.map((t) => t.id)).toEqual([8]);
  });
  it(`needs ${MIN_SHARED} shared posts, prefers rarer ones, and holds back people who favorite everything`, () => {
    const by = (rare: Favoriter[], common: Favoriter[]) => [
      { favCount: 20, by: rare }, { favCount: 20, by: rare },
      { favCount: 100, by: common }, { favCount: 100, by: common },
    ];
    expect(pickTwins([{ favCount: 20, by: who(1) }], 9)).toEqual([]);
    const [first, second] = pickTwins(by(who(1), who(2)), 9);
    expect([first.id, second.id]).toEqual([1, 2]);
    expect(first.sim).toBe(1);
    expect(second.sim).toBeLessThan(1);
    expect(pickTwins(by([{ id: 1, favorites: 80_000 }], who(2)), 9)[0].id).toBe(2);
  });
  it("adds up likeness, counting each twin once per post", () => {
    const votes = twinVotes(
      [{ id: 1, sim: 1, shared: 3 }, { id: 2, sim: 0.5, shared: 2 }],
      new Map([[1, [p(10, 1), p(10, 1), p(11, 1)]], [2, [p(10, 1)]]]),
    );
    expect([...votes]).toEqual([[10, 1.5], [11, 1]]);
  });
});
