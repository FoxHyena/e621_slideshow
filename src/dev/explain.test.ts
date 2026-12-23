import { describe, expect, it } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, e6Number } from "@/lib/ib/ids";
import { emptyKept } from "@/lib/recommend/pred/memory";
import type { LooksFit } from "@/lib/recommend/pred/model";
import { IdListQueue } from "@/lib/recommend/restore";
import { RecommendedQueue } from "@/lib/recommend/stream";
import { PredQueue, type PredOptions, type QueueArgs } from "@/pred/queue";
import { badge, explain, overview, seen, sharesOf } from "./explain";

const NOW = Date.now();
const today = Math.floor(NOW / 86_400_000);
const post = (id: number, tagList: string[]) => makePost({ id: e6Id(id), tagList, created_at: new Date(NOW - id * 7e6).toISOString() } as never);
const found = Array.from({ length: 40 }, (_, i) => post(i + 1, ["fox", ...(i % 3 ? ["hat"] : ["solo"]), ...(i % 5 ? [] : ["odd"])]));
const learned = new Map([["fox", 1], ["solo", 0.5], ["hat", -0.4]]);
const looks: LooksFit = { n: 300, nos: 0, long: [["hat", 2]], pass: [["solo", 1]], sure: { long: 0.5, pass: 0.5 } };
const args = (own: Map<string, number> | null = learned): QueueArgs => [
  [{ tag: "candidates", query: "~fox", pages: 1 }, { tag: "popular", query: "date:>=7_days_ago score:>=5 order:score", pages: 1 }],
  async (q) => (q.startsWith("~") ? found.slice(0, 30) : q.includes("id:") ? [] : found.slice(20)),
  new Map([["fox", 1]]),
  { media: { image: true, gif: true, video: true }, rules: [], ctx: {} } as unknown as QueueArgs[3],
  new Set(),
  undefined,
  own,
];
const pred = (o: Partial<PredOptions> = {}) => new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set(), ...o }, ...args());

describe("explain", () => {
  it("takes plain For You's order apart as it was made", async () => {
    const q = new RecommendedQueue(...args());
    await q.ensure();
    const all = q.posts.map((p) => explain(q, p)!);
    expect(all.map((x) => x.place)).toEqual(all.map((_, i) => i + 1));
    // nothing else moves a post: its place is its value's
    expect(all.map((x) => x.byValue)).toEqual(all.map((x) => x.place));
    expect(all.map((x) => x.value)).toEqual(all.map((x) => x.value).sort((a, b) => b - a));
    for (const x of all) expect(x.taste + x.popular).toBeCloseTo(x.value, 10);
    expect(all[0]).toMatchObject({ of: 40, pred: null, kind: null, team: null, learned: true });
  });

  it("names the tags that raised and lowered it, and how many the model doesn't know", async () => {
    const q = new RecommendedQueue(...args());
    await q.ensure();
    const at = (id: number) => explain(q, q.posts.find((p) => e6Number(p.id) === id)!)!;
    // 6: fox, hat, odd, and its rating
    // (every post has fox, so it sets none apart; hat is on 26 of 40)
    expect(at(6).tags).toMatchObject({ up: [], down: [["hat", expect.closeTo(-0.4 * (1 - 26 / 40), 10)]], unknown: 2, of: 4 });
    // what it lacks, it's set apart by too: solo is on the other 14
    expect(at(6).tags.without).toEqual([["solo", expect.closeTo(-0.5 * (14 / 40), 10)]]);
    expect(at(6).tags.sum).toBeCloseTo(0.6);
    expect([at(1).from, at(40).from]).toEqual(["candidates", "popular"]);
  });

  it("sets tags against the list as it is now, and posts as they were scored", () => {
    const list = found.slice(0, 2);
    expect(sharesOf(list).get("hat")).toBe(0.5);
    list.push(...found.slice(2, 4));
    expect(sharesOf(list).get("hat")).toBe(0.5);
    list.push(found[4]);
    expect(sharesOf(list).get("hat")).toBe(3 / 5);
    const bare = sharesOf(found.slice(), (p) => ({ ...p, tags: { general: ["fox"] } }) as typeof p);
    expect([bare.get("fox"), bare.has("hat")]).toEqual([1, false]);
  });

  it("without a learned model, tells of the tags that matched", async () => {
    const q = new RecommendedQueue(...args(null));
    await q.ensure();
    expect(explain(q, q.posts[0])).toMatchObject({ learned: false, tags: { sum: 1, up: [["fox", 1]], down: [] } });
  });

  it("says what similar people and looks added in Pred mode, and that the parts are the whole", async () => {
    const q = pred({ looks, trust: 1, votes: [[2, 4, today], [3, 6, today]] });
    await q.ensure();
    const all = q.posts.map((p) => explain(q, p)!);
    for (const x of all) expect(x.taste + x.popular + x.similar + x.looks).toBeCloseTo(x.value, 10);
    const three = explain(q, q.posts.find((p) => e6Number(p.id) === 3)!)!;
    expect(three).toMatchObject({ similar: 0.5, pred: { similar: 6, trust: 1, longTrust: 0.5 } });
    expect(three.pred!.long!.up).toEqual([["hat", 2]]);
    expect(new Set(all.map((x) => x.byPlain)).size).toBe(40);
    expect(all.some((x) => x.byPlain !== x.byValue)).toBe(true);
  });

  it("counts only the posts still in the list, and keeps the scores they were ranked by", async () => {
    for (const q of [new RecommendedQueue(...args()), pred({ looks, trust: 1, votes: [[2, 4, today]] })]) {
      await q.ensure();
      const was = explain(q, q.posts[5])!;
      const post = q.posts[5];
      for (const p of q.posts.slice(0, 5)) q.remove(p.id);
      const now = explain(q, post)!;
      expect(now).toMatchObject({ place: 1, of: 35, value: was.value, taste: was.taste });
      expect(now.byValue).toBeLessThanOrEqual(was.byValue);
      expect(Math.max(...q.posts.map((p) => explain(q, p)!.byValue))).toBe(35);
      expect(badge(q, post)).toEqual({ place: 1, value: was.value });
      q.patch(post.id, { stats: { ...post.stats, fav_count: post.stats.fav_count + 1 } });
      expect(explain(q, q.posts[0])).toMatchObject({ place: 1, value: was.value });
    }
  });

  it("scores an older post mixed in among the others that were, and its parts still make its score", async () => {
    const olds = Array.from({ length: 60 }, (_, i) => post(500 + i, ["fox", ...(i % 2 ? ["hat"] : [])]));
    const q = new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set(), old: { queries: ["old"], pages: 1 } }, args()[0], async (query) => (query === "old" ? olds : found), ...(args().slice(2) as [never, never, never]));
    await q.ensure();
    const all = q.posts.map((p) => explain(q, p)!);
    const [mixed, fresh] = [all.filter((x) => x.mixed), all.filter((x) => !x.mixed)];
    expect([mixed.length, fresh.length]).toEqual([60, 40]);
    const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
    expect(sorted(mixed.map((x) => x.byValue))).toEqual(olds.map((_, i) => i + 1));
    expect(sorted(fresh.map((x) => x.byValue))).toEqual(found.map((_, i) => i + 1));
    expect(mixed.every((x) => x.byPlain === null && x.weight > fresh[0].weight)).toBe(true);
    for (const x of mixed) expect(x.taste + x.popular + x.similar + x.looks).toBeCloseTo(x.value, 6);
  });
  it("tells of an older post within its own list", async () => {
    const old = [post(101, ["fox"]), post(102, ["fox", "solo"])];
    const q = new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set(), older: (i) => (i ? null : [{ tag: "candidates", query: "older", pages: 1 }]) }, args()[0], async (query, ...a) => (query === "older" ? old : args()[1](query, ...a)), ...(args().slice(2) as [never, never, never]));
    await q.ensure();
    await q.ensure(39);
    expect(q.posts).toHaveLength(42);
    expect(explain(q, q.posts[40])).toMatchObject({ place: 1, of: 2, older: true });
    expect(explain(q, q.posts[39])).toMatchObject({ place: 40, of: 40, older: false });
  });

  it("has nothing for a list played back by id", async () => {
    const q = new IdListQueue([1], async () => [found[0]], { media: { image: true, gif: true, video: true }, rules: [], ctx: {} } as never);
    await q.ensure(0);
    expect(explain(q, q.posts[0])).toBeNull();
    expect(overview(q)).toBeNull();
  });
});

describe("overview", () => {
  it("counts what was found by which search, and names the strongest tags both ways", async () => {
    const q = pred({ looks, trust: 0 });
    await q.ensure();
    const o = overview(q, 20)!;
    expect(o).toMatchObject({ found: 40, from: { candidates: 30, popular: 10 }, first: 20, up: [["solo", expect.closeTo(0.5 * (26 / 40), 10)]], down: [["hat", expect.closeTo(-0.4 * (14 / 40), 10)]], pred: { trust: 0, agreed: 0 } });
    expect(Object.values(o.kinds).reduce((a, b) => a + b, 0)).toBe(20);
  });
});

describe("seen", () => {
  it("tells of the last look at a post, and what it counted as", () => {
    const l = (id: number, ms: number) => ({ id, at: NOW, s: "feed", m: "image", ms }) as const;
    const all = [l(1, 500), l(2, 9000), l(1, 8000)];
    expect(seen(all, 1)).toMatchObject({ look: { ms: 8000 }, said: "long", limit: 6000, times: 2 });
    expect(seen(all, 3)).toBeNull();
  });

  it("names what who made it did, and an open that counts by half", async () => {
    const q = pred({ artist: (p) => (e6Number(p.id) === 7 ? 0.2 : 0) });
    await q.ensure();
    const at = (id: number) => explain(q, q.posts.find((p) => e6Number(p.id) === id)!)!;
    expect([at(7).artist, at(8).artist]).toEqual([0.2, 0]);
    const x = at(7);
    expect(x.taste + x.popular + x.similar + x.looks + x.artist).toBeCloseTo(x.value, 10);
    const opened = (ms: number) => seen([{ id: 1, at: 1, s: "viewer", m: "image", ms, did: ["open"] }], 1)!;
    expect([opened(900), opened(4000), opened(30_000)].map((s) => [s.said, s.half])).toEqual([[null, false], ["long", true], ["long", false]]);
  });
});
