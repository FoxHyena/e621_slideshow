import { describe, expect, it } from "vitest";
import type { Post } from "../../e621/types";
import { rankAll } from "../rank";
import { backing, blend } from "./blend";

const post = (id: number, favs = id, at = id): Post =>
  ({ id, created_at: new Date(at * 3600_000).toISOString(), stats: { fav_count: favs, score: { total: 0 } }, tags: {}, rating: "s" }) as unknown as Post;
const posts = Array.from({ length: 30 }, (_, i) => post(i + 1, (i * 7) % 31));
const taste = (p: Post) => (Number(p.id) * 13) % 17;

describe("blend", () => {
  it("is today's order without twins", () => {
    const v = blend(posts, taste, new Map(), { quality: 1, twins: 1 });
    const mine = posts.map((p, i) => ({ p, v: v[i] })).sort((a, b) => b.v - a.v);
    const today = rankAll(posts.map((post) => ({ post, score: 0, reasons: [] })), 1, (r) => taste(r.post)).map((r) => r.post);
    const value = new Map(posts.map((p, i) => [p.id, v[i]]));
    // (equal values are the caller's to settle)
    expect(today.map((p) => value.get(p.id))).toEqual(mine.map((m) => m.v));
  });

  it("lifts what twins have, the most backed by the whole weight", () => {
    const plain = blend(posts, taste, new Map(), { quality: 1, twins: 2 });
    const v = blend(posts, taste, new Map([[1, 4], [2, 1]]), { quality: 1, twins: 2 });
    expect(v[0] - plain[0]).toBeCloseTo(2);
    expect(v[1] - plain[1]).toBeCloseTo(1);
    expect(v[2]).toBe(plain[2]);
  });

  it("backs nothing when nobody has any", () => {
    expect(backing(posts.slice(0, 2), new Map([[99, 3]]))).toEqual([0, 0]);
  });
});
