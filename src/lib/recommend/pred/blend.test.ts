import { describe, expect, it } from "vitest";
import type { Post } from "../../e621/types";
import { rankAll } from "../rank";
import { AGREE_FULL, ARTIST, blend, blendParts, POPULAR, popularShare } from "./blend";

const post = (id: number, favs = id, at = id): Post =>
  ({ id, created_at: new Date(at * 3600_000).toISOString(), stats: { fav_count: favs, score: { total: 0 } }, tags: {}, rating: "s" }) as unknown as Post;
const posts = Array.from({ length: 30 }, (_, i) => post(i + 1, (i * 7) % 31));
const taste = (p: Post) => (Number(p.id) * 13) % 17;

describe("popularShare", () => {
  it("counts popularity less in a week's posts than when older ones are among them", () => {
    const now = 40 * 86_400_000;
    const old = (days: number) => ({ created_at: new Date(now - days * 86_400_000).toISOString() });
    expect(popularShare([old(0), old(7.5)], now)).toBe(POPULAR.week);
    expect(popularShare([old(0), old(9)], now)).toBe(POPULAR.older);
  });
});

describe("blend", () => {
  it("is today's order without twins", () => {
    const v = blend(posts, taste, new Map(), { quality: 1, twins: 1, long: 1, pass: 1 });
    const mine = posts.map((p, i) => ({ p, v: v[i] })).sort((a, b) => b.v - a.v);
    const today = rankAll(posts.map((post) => ({ post, score: 0, reasons: [] })), 1, (r) => taste(r.post)).map((r) => r.post);
    const value = new Map(posts.map((p, i) => [p.id, v[i]]));
    // (equal values are the caller's to settle)
    expect(today.map((p) => value.get(p.id))).toEqual(mine.map((m) => m.v));
  });

  it("lifts what twins agree on, and nothing for one alone", () => {
    const w = { quality: 1, twins: 2, long: 1, pass: 1 };
    const plain = blend(posts, taste, new Map(), w);
    const v = blend(posts, taste, new Map([[1, AGREE_FULL + 3], [2, 1], [3, 2]]), w);
    expect(v[0] - plain[0]).toBeCloseTo(2);
    expect(v[1]).toBe(plain[1]);
    expect(v[2] - plain[2]).toBeCloseTo(2 / (AGREE_FULL - 1));
  });

  it("lets the looks in by how much they're trusted", () => {
    const w = { quality: 1, twins: 1, long: 1, pass: 0.5 };
    const say = (t: number) => ({ trust: { long: t, pass: t }, long: (p: Post) => Number(p.id), pass: (p: Post) => -Number(p.id) });
    const plain = blend(posts, taste, new Map(), w);
    expect(blend(posts, taste, new Map(), w, say(0))).toEqual(plain);
    const v = blend(posts, taste, new Map(), w, say(0.5));
    expect(v[29] - plain[29]).toBeCloseTo(0.5);
    expect(v[0] - plain[0]).toBeCloseTo(-0.25);
  });

  it("adds what an artist is worth to that post alone", () => {
    const w = { quality: 1, twins: 1, long: 1, pass: 1 };
    const [plain, v] = [blendParts(posts, taste, new Map(), w), blendParts(posts, taste, new Map(), w, null, (p) => (Number(p.id) === 3 ? ARTIST.follow : Number(p.id) === 4 ? ARTIST.snooze : 0))];
    expect([v[2].artist, v[3].artist]).toEqual([ARTIST.follow, ARTIST.snooze]);
    expect(v[2].value - plain[2].value).toBeCloseTo(ARTIST.follow);
    expect(v[3].value - plain[3].value).toBeCloseTo(ARTIST.snooze);
    expect(v.filter((_, i) => i !== 2 && i !== 3)).toEqual(plain.filter((_, i) => i !== 2 && i !== 3));
  });
});
