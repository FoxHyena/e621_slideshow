import { describe, expect, it } from "vitest";
import { DEFAULT_SEARCH } from "../../settings";
import type { Profile } from "../profile";
import { NO_OVERRIDES } from "../weights";
import { weave } from "./mix";
import { OLD_ARTISTS, oldQueries, topArtists } from "./old";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const tags = { a: { n: 9, cat: "artist" }, b: { n: 20, cat: "artist" }, once: { n: 2, cat: "artist" }, fox: { n: 50, cat: "species" }, unknown_artist: { n: 40, cat: "artist" } } as unknown as Profile["tags"];

describe("where older posts come from", () => {
  it("artists: the most favorited first, none by name only, nor one muted", () => {
    expect(topArtists({ tags }, NO_OVERRIDES)).toEqual(["b", "a"]);
    expect(topArtists({ tags }, { ...NO_OVERRIDES, muted: ["b"] })).toEqual(["a"]);
  });
  it("artists: a pinned one leads, and with Filter artists only the pinned", () => {
    expect(topArtists({ tags }, { ...NO_OVERRIDES, pinned: ["once"] })).toEqual(["once", "b", "a"]);
    expect(topArtists({ tags }, { ...NO_OVERRIDES, pinned: ["once"], noArtists: true })).toEqual(["once"]);
    expect(Object.keys(tags).length).toBeLessThan(OLD_ARTISTS);
  });
  it("asks for both, from before the week, under your own ratings and score", () => {
    const s = { ...DEFAULT_SEARCH, ratings: { s: false, q: false, e: true } };
    const [best, artists] = oldQueries(s, ["fox", "hat"], ["a", "b"], 40, NOW, 7);
    expect(best.split(" ")).toEqual(expect.arrayContaining(["~fox", "~hat", "rating:e", "date:<2026-12-15", "order:score"]));
    expect(best).not.toContain("score:>=");
    expect(artists.split(" ")).toEqual(expect.arrayContaining(["~a", "~b", "rating:e", "date:<2026-12-15", "score:>=50", "order:random", "randseed:7"]));
    expect(oldQueries({ ...s, minScore: 200 }, [], ["a"], 40, NOW, 7)[0].split(" ")).toEqual(expect.arrayContaining(["a", "score:>=200"]));
    expect(oldQueries(s, [], [], 40, NOW, 7)).toEqual([]);
  });
  it("keeps within e621's tag limit", () => {
    const many = Array.from({ length: 60 }, (_, i) => `t${i}`);
    for (const q of oldQueries(DEFAULT_SEARCH, many, many, 40, NOW, 7)) expect(q.split(" ").length).toBeLessThanOrEqual(40);
  });
});

describe("weave", () => {
  it("keeps each list's order and loses nothing, whichever ends first", () => {
    const [a, b] = [[1, 2, 3, 4, 5, 6, 7], [10, 20, 30, 40, 50, 60]];
    const out = weave(a, b, 0.3);
    expect(out.slice(0, 10)).toEqual([1, 2, 3, 10, 4, 5, 20, 6, 7, 30]);
    expect(out.slice(10)).toEqual([40, 50, 60]);
    expect(weave(a, [], 0.3)).toEqual(a);
    expect(weave([], b, 0.3)).toEqual(b);
  });
});
