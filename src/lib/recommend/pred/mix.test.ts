import { describe, expect, it } from "vitest";
import type { Post } from "../../e621/types";
import { e6Id, e6Number } from "../../ib/ids";
import { makePost } from "../../__tests__/fixtures";
import { ARTIST_MAX, familyOf, mix, STRETCH } from "./mix";
import { seeded } from "./stats";

const p = (id: number, artist?: string, parent?: number) =>
  ({ id: e6Id(id), tags: { artist: artist ? [artist] : [] }, relationships: { parent_id: parent ?? null } }) as unknown as Post;
const ids = (xs: Post[]) => xs.map((x) => e6Number(x.id));

describe("a good mix", () => {
  it("leaves an order with nothing to fix alone", () => {
    const posts = Array.from({ length: 50 }, (_, i) => p(i + 1, `a${i}`));
    expect(ids(mix(posts, { every: 0 }).posts)).toEqual(ids(posts));
  });
  it("no artist gets more than the cap in any stretch while others are left, and nothing is lost", () => {
    const posts = Array.from({ length: 200 }, (_, i) => p(i + 1, i < 30 ? "big" : `a${i}`));
    const out = mix(posts, { every: 0 }).posts;
    expect(ids(out).sort((a, b) => a - b)).toEqual(ids(posts));
    for (let i = 0; i + STRETCH <= 170; i++) {
      expect(out.slice(i, i + STRETCH).filter((x) => x.tags.artist![0] === "big").length, `at ${i}`).toBeLessThanOrEqual(ARTIST_MAX);
    }
    // held back, not sent to the end: the third comes as soon as the window has moved on
    expect(ids(out).indexOf(3)).toBe(STRETCH);
  });
  it("a pinned artist isn't held back, and unknown artists aren't one artist", () => {
    const pinned = Array.from({ length: 10 }, (_, i) => p(i + 1, "mine"));
    expect(ids(mix(pinned, { every: 0, pinned: new Set(["mine"]) }).posts)).toEqual(ids(pinned));
    const anon = [...Array.from({ length: 5 }, (_, i) => p(i + 1, "unknown_artist")), p(9, "x")];
    expect(ids(mix(anon, { every: 0 }).posts)).toEqual(ids(anon));
  });
  it("shows a family's best one only, whether the parent or a child ranks first", () => {
    expect(ids(mix([p(5, "a", 4), p(4, "a"), p(6, "a", 4), p(7, "b")], { every: 0 }).posts)).toEqual([5, 7]);
    expect(ids(mix([p(4, "a"), p(5, "a", 4)], { every: 0, families: new Set([4]) }).posts)).toEqual([]);
  });
  it("still shows everything when one artist is all there is", () => {
    const posts = Array.from({ length: 6 }, (_, i) => p(i + 1, "solo"));
    expect(ids(mix(posts, { every: 0 }).posts)).toEqual(ids(posts));
  });
  it("tries take every tenth slot after the first twenty, once each, and are named as tries", () => {
    const posts = Array.from({ length: 40 }, (_, i) => p(i + 1, `a${i}`));
    const tries = [p(3, "a2"), p(100, "z"), p(101, "z2"), p(102, "z3")];
    const { posts: out, tried } = mix(posts, { tries, every: 10 });
    expect([out[29], out[39]].map((x) => e6Number(x.id))).toEqual([100, 101]);
    expect([...tried]).toEqual([100, 101]);
    expect(ids(out).slice(0, 20)).toEqual(ids(posts).slice(0, 20));
    expect(new Set(ids(out)).size).toBe(42);
  });

  /** the rule said plainly: always the best post left that fits, and the best of all when none does */
  const plainly = (ranked: Post[], pinned = new Set<string>()) => {
    const left = [...ranked];
    const out: Post[] = [];
    const families = new Set<number>();
    while (left.length) {
      const gone = left.findIndex((x) => families.has(familyOf(x)));
      if (gone >= 0) {
        left.splice(gone, 1);
        continue;
      }
      const last = out.slice(-STRETCH + 1);
      const ok = (x: Post) => x.tags.artist!.every((a) => pinned.has(a) || last.filter((o) => o.tags.artist!.includes(a)).length < ARTIST_MAX);
      const at = Math.max(0, left.findIndex(ok));
      families.add(familyOf(left[at]));
      out.push(left.splice(at, 1)[0]);
    }
    return out;
  };
  it("is that rule exactly, on lists of every kind", () => {
    const rnd = seeded(5);
    for (let k = 0; k < 60; k++) {
      const artists = 1 + Math.floor(rnd() * 12);
      const name = () => `a${Math.floor(rnd() ** 2 * artists)}`;
      const list = Array.from({ length: 120 }, (_, i) => {
        const names = rnd() < 0.2 ? [...new Set([name(), name()])] : [name()];
        const parent = rnd() < 0.1 ? 1 + Math.floor(rnd() * 120) : null;
        return makePost({ id: e6Id(i + 1), tags: { artist: names }, relationships: { parent_id: parent } } as never);
      });
      const pinned = new Set(k % 3 ? [] : ["a1"]);
      expect(ids(mix(list, { every: 0, pinned }).posts)).toEqual(ids(plainly(list, pinned)));
    }
  });
  it("stays quick when a few artists are most of the list", () => {
    const list = Array.from({ length: 8000 }, (_, i) => p(i + 1, i % 5 ? `big${i % 3}` : `a${i}`));
    const t = performance.now();
    expect(mix(list).posts).toHaveLength(8000);
    expect(performance.now() - t).toBeLessThan(400);
  });
});
