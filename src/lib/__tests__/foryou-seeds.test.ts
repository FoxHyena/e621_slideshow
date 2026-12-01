import { describe, expect, it } from "vitest";
import { e6Id } from "@/lib/ib/ids";
import { addFavorites, emptyProfile, type Seed } from "../recommend/profile";
import { withSeeds } from "../recommend/seeds";
import { features } from "../recommend/learn";
import { mergeFeatures } from "../recommend/model";
import { RecommendedQueue, REC_PAGE_SIZE, type RecFetch } from "../recommend/stream";
import { DEFAULT_SEARCH } from "../settings";
import { makePost } from "./fixtures";

/**
 * S3b, the For You side (O-S3b.3, O-S3b.4): matched Inkbunny favorites count as favorites in the profile, after the real
 * ones, and are not recommended back. With none, nothing differs.
 */
const NOW = 1_700_000_000_000;
const seed = (id: number, tags: Seed["tags"], rating: Seed["rating"] = "s"): Seed => ({ id, rating, tags });
const base = () => addFavorites(emptyProfile("me"), [makePost({ id: e6Id(3), tagList: ["wolf"] }), makePost({ id: e6Id(2), tagList: ["wolf", "fox"] })], NOW);

describe("O-S3b.3 · withSeeds", () => {
  it("with no seeds, or none new, it returns the profile itself", () => {
    const p = base();
    expect(withSeeds(p, [])).toBe(p);
    expect(withSeeds(p, [seed(3, { general: ["wolf"] })])).toBe(p);
  });

  it("counts each seed's tags once with their category, after the real favorites, and lists its e621 id as Inkbunny's", () => {
    const p = base();
    const m = withSeeds(p, [seed(10, { general: ["fox", "red_fox"], artist: ["an_artist"] }), seed(11, { general: ["fox"] })]);
    expect(m.favIds).toEqual([3, 2, 10, 11]);
    expect(m.favIds[0]).toBe(p.favIds[0]); // where an incremental sync stops
    expect(m.ib).toEqual([10, 11]);
    expect(m.tags.fox).toEqual({ n: 3, cat: "general" });
    expect(m.tags.red_fox).toEqual({ n: 1, cat: "general" });
    expect(m.tags.an_artist).toEqual({ n: 1, cat: "artist" });
    expect(m.tags.wolf.n).toBe(2);
    expect(m.reported).toBe(p.reported);
  });

  it("does not change the profile it was given, and a seed the account has favorited already counts once", () => {
    const p = base();
    const before = JSON.stringify(p);
    const m = withSeeds(p, [seed(2, { general: ["fox"] }), seed(10, { general: ["fox"] }), seed(10, { general: ["fox"] })]);
    expect(JSON.stringify(p)).toBe(before);
    expect(m.favIds).toEqual([3, 2, 10]);
    expect(m.ib).toEqual([10]);
    expect(m.tags.fox.n).toBe(2);
  });

  it("a profile with no e621 favorites is built from the seeds alone", () => {
    const m = withSeeds(emptyProfile("me"), [seed(10, { general: ["fox"] })]);
    expect(m.favIds).toEqual([10]);
    expect(m.tags.fox.n).toBe(1);
  });

  it("each seed's features (tags and rating) go to the learned ranking like a favorite's", () => {
    const m = withSeeds(base(), [seed(10, { general: ["fox"], species: ["canine"] }, "q")]);
    const feats = mergeFeatures(undefined, m, [makePost({ id: e6Id(10), tagList: ["ignored"] }), { id: e6Id(10), tags: { general: ["fox"], species: ["canine"] }, rating: "q" }]);
    expect(feats.feats[10]).toEqual(["fox", "canine", "rating:q"]);
    expect(features({ tags: { general: ["fox"] }, rating: "s" })).toEqual(["fox", "rating:s"]);
  });
});

/** A fetcher that answers each query with the same page. */
const answer = (page: ReturnType<typeof makePost>[]): RecFetch => async () => page;
const full = (...posts: ReturnType<typeof makePost>[]) => [...posts, ...Array.from({ length: REC_PAGE_SIZE - posts.length }, () => makePost({ tagList: ["filler"] }))];
const filter = { media: DEFAULT_SEARCH.media, rules: [], ctx: {} };

describe("O-S3b.4 · an Inkbunny favorite's e621 post is not recommended back", () => {
  const weights = new Map([["good", 5]]);
  const queue = (skip?: number[]) =>
    new RecommendedQueue([{ tag: "good", query: "good q", pages: 1 }], answer(full(makePost({ id: e6Id(50), tagList: ["good"] }), makePost({ id: e6Id(51), tagList: ["good"] }))), weights, filter, new Set(), () => {}, null, null, undefined, undefined, skip?.map(e6Id));

  it("a post in `skip` never appears; the others do", async () => {
    const q = queue([50]);
    await q.ensure();
    expect(q.posts.map((p) => Number(p.id))).toEqual([51]);
  });

  it("with nothing to skip, both appear, as before", async () => {
    const q = queue();
    await q.ensure();
    expect(q.posts.map((p) => Number(p.id)).sort()).toEqual([50, 51]);
    const none = queue([]);
    await none.ensure();
    expect(none.posts).toHaveLength(2);
  });

  it("a skipped post is not counted as hidden or blacklisted", async () => {
    const q = queue([50]);
    await q.ensure();
    expect(q.stats).toMatchObject({ hidden: 0, blacklisted: 0 });
  });
});

describe("S3b review round 1, finding 2: two seed sets of one size are two profiles to the fit and the ranking", () => {
  it("favKey and seedKey differ by the seeds' ids, and are as before without seeds", async () => {
    const { favKey } = await import("../recommend/model");
    const { seedKey } = await import("../recommend/seeds");
    const p = base();
    const a = withSeeds(p, [seed(10, { general: ["a"] }), seed(11, { general: ["a"] })]);
    const b = withSeeds(p, [seed(10, { general: ["a"] }), seed(12, { general: ["a"] })]);
    expect(a.favIds.length).toBe(b.favIds.length);
    expect(favKey(a)).not.toBe(favKey(b));
    expect(seedKey(a.ib)).not.toBe(seedKey(b.ib));
    expect(favKey(p)).toBe("me:2:3");
    expect(seedKey(undefined)).toBe("");
  });
});
