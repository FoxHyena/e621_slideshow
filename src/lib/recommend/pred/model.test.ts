import { seeded } from "./stats";
import { describe, expect, it } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id } from "@/lib/ib/ids";
import { learnWeights } from "../learn";
import { favKey } from "../model";
import type { Profile } from "../profile";
import type { Look } from "./looks";
import { emptyKept, type Kept } from "./memory";
import { auc, cleanProfile, fitFavorites, fitLooks, FULL_AT, looksSay } from "./model";

const E = "rating:e";
const profile = (feats: Record<string, string[]>): Profile => {
  const tags: Profile["tags"] = {};
  for (const f of Object.values(feats)) for (const t of f) tags[t] = { n: (tags[t]?.n ?? 0) + 1, cat: "general" } as never;
  return { username: "u", tags, favIds: Object.keys(feats).map(Number), reported: 0, syncedAt: 0 };
};

describe("learn.ts with weights", () => {
  const pos = Array.from({ length: 30 }, (_, i) => ["a", i % 2 ? "b" : "c", `x${i % 5}`]);
  const neg = Array.from({ length: 50 }, (_, i) => ["d", i % 3 ? "b" : "c", `x${i % 5}`]);
  it("is bit for bit the same without them, and with all of them 1", () => {
    const plain = learnWeights(pos, neg);
    expect([...learnWeights(pos, neg, { weights: [...pos, ...neg].map(() => 1) })]).toEqual([...plain]);
  });
  it("follows the examples that count more", () => {
    const w = (of: number) => learnWeights(pos, neg, { weights: [...pos.map((_, i) => (i % 2 ? of : 1)), ...neg.map(() => 1)] });
    expect(w(5).get("b")!).toBeGreaterThan(w(1).get("b")!);
  });
});

describe("Pred mode's own profile and fit", () => {
  const feats = { 1: ["fox", E], 2: ["fox", E], 3: ["fox", "young", "hat", E], 4: ["young", "rating:s"], 5: ["wolf", E] };
  it("count no young favorite, unless it's rated safe", () => {
    const p = profile(feats);
    const c = cleanProfile(p, { username: "u", feats });
    expect(c.favIds).toEqual([1, 2, 4, 5]);
    expect(c.tags.fox.n).toBe(2);
    expect(c.tags.hat).toBeUndefined();
    expect(c.tags.young.n).toBe(1);
    expect(p.favIds).toHaveLength(5);
  });
  it("are today's own when there is none to leave out", () => {
    const rest = { 1: feats[1], 2: feats[2] };
    const p = profile(rest);
    expect(cleanProfile(p, { username: "u", feats: rest })).toBe(p);
  });
  it("aren't fitted on one either, on either side", () => {
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i < 6 ? ["fox", E] : ["young", "hat", E]]));
    const clean = cleanProfile(profile(many), { username: "u", feats: many });
    const neg = { at: 7, ids: Array.from({ length: 12 }, (_, i) => 100 + i), feats: Array.from({ length: 12 }, (_, i) => (i % 2 ? ["dog", E] : ["child", "shoe", E])) };
    const fit = fitFavorites(clean, { username: "u", feats: many }, neg);
    expect(fit.favKey).toBe(favKey(clean));
    expect(fit.weights.map(([t]) => t).filter((t) => t !== E).sort()).toEqual(["dog", "fox"]);
  });
  it("weigh a tag by how telling it is, not by how common, and its year and resolution not at all", () => {
    // everyone's posts have sky; hat is on a few favorites and nothing else
    const favs = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, ["fox", "2025", "hi_res", ...(i < 99 ? ["sky"] : []), ...(i % 12 ? [] : ["hat"]), `n${i % 9}`, E]]));
    const other = Array.from({ length: 300 }, (_, i) => ["2026", ...(i % 5 ? ["sky"] : []), ...(i % 4 ? [] : ["fox"]), `n${i % 9}`, E]);
    const fit = new Map(fitFavorites(profile(favs), { username: "u", feats: favs }, { at: 7, ids: other.map((_, i) => 1000 + i), feats: other }).weights);
    expect(fit.get("hat")!).toBeGreaterThan(3 * fit.get("sky")!);
    expect(fit.get("fox")!).toBeGreaterThan(fit.get("sky")!);
    expect(["2025", "2026", "hi_res"].filter((t) => fit.has(t))).toEqual([]);
  });
  it("never count a tag you favorite more than most against a post, though its siblings took the credit", () => {
    // bow comes only with hat, and with it more often elsewhere: alone it would be held against a post
    const favs = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, [...(i < 60 ? ["hat"] : []), ...(i < 12 ? ["bow"] : []), `n${i % 9}`, E]]));
    const other = Array.from({ length: 300 }, (_, i) => [...(i < 30 ? ["hat"] : []), ...(i < 20 ? ["bow"] : []), `n${i % 9}`, E]);
    const plain = learnWeights(Object.values(favs), other);
    const fit = new Map(fitFavorites(profile(favs), { username: "u", feats: favs }, { at: 7, ids: other.map((_, i) => 1000 + i), feats: other }).weights);
    expect(plain.get("bow")!).toBeLessThan(0);
    expect(fit.get("bow") ?? 0).toBeGreaterThanOrEqual(0);
    expect(fit.get("hat")!).toBeGreaterThan(0);
  });
});

/** `n` looks: a third at `long` for ten seconds, the rest at `short` for half a second. */
function viewer(n: number, long: string[], short: string[]): Kept {
  const k = emptyKept("e");
  for (let i = 1; i <= n; i++) {
    const good = i % 3 === 0;
    k.looks.push({ id: i, at: i, s: "feed", m: "image", ms: good ? 10_000 : 500 } as Look);
    k.feats[i] = [...(good ? long : short), `noise${i % 7}`, E];
  }
  return k;
}
const post = (id: number, tagList: string[]) => makePost({ id: e6Id(id), tagList, rating: "e" } as never);

describe("saved and shared posts", () => {
  const favs = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, ["fox", `n${i % 9}`, E]]));
  const other = Array.from({ length: 120 }, (_, i) => [i % 3 ? "dog" : "hat", `n${i % 9}`, E]);
  const neg = { at: 7, ids: other.map((_, i) => 1000 + i), feats: other };
  const fit = (yes?: Kept["yes"]) => fitFavorites(profile(favs), { username: "u", feats: favs }, neg, yes).weights;
  const kept = (ids: number[], feats: string[]) => Object.fromEntries(ids.map((id) => [id, { at: 1, feats }]));
  it("teach what a favorite does", () => {
    const w = new Map(fit(kept(Array.from({ length: 12 }, (_, i) => 2000 + i), ["hat", E])));
    expect(w.get("hat")!).toBeGreaterThan(new Map(fit()).get("hat") ?? 0);
  });
  it("count once when they're favorites too, and not at all when they can't be learned from", () => {
    expect(fit(kept([1, 2], ["hat", E]))).toEqual(fit());
    expect(fit(kept([2001, 2002], ["hat", "young", E]))).toEqual(fit());
  });
});

describe("what looks teach", () => {
  it("likes what gets long looks, and passes on what doesn't", () => {
    const say = looksSay(fitLooks(viewer(120, ["fox"], ["bird"])))!;
    expect(say.long(post(1, ["fox"]))).toBeGreaterThan(say.long(post(2, ["bird"])));
    expect(say.pass(post(2, ["bird"]))).toBeGreaterThan(say.pass(post(1, ["fox"])));
  });
  it("trusts them little by little", () => {
    const trust = (n: number) => looksSay(fitLooks(viewer(n, ["fox"], ["bird"])))!.trust.long;
    expect(trust(30)).toBeCloseTo(30 / FULL_AT);
    expect(trust(900)).toBe(1);
  });
  it("doesn't trust looks that foretell nothing, but a Not interested still counts", () => {
    const k = viewer(400, ["fox"], ["bird"]);
    // what it was has nothing to do with how long it was looked at
    let seed = 3;
    for (const id of Object.keys(k.feats)) k.feats[id] = [(seed = (seed * 48271) % 2147483647) % 2 ? "fox" : "bird", `noise${seed % 5}`, E];
    const fit = fitLooks(k);
    expect(Math.max(fit.sure.long, fit.sure.pass)).toBeLessThan(0.4);
    const nos = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [2000 + i, { at: 1, feats: ["cat", E] }]));
    expect(looksSay(fitLooks({ ...k, no: nos }))!.trust.pass).toBeGreaterThanOrEqual(0.5);
  });
  it("isn't fooled early on by looks at anything: with a few dozen or a few hundred, almost never any weight", () => {
    let fooled = 0;
    for (let t = 0; t < 60; t++) {
      const roll = seeded(t + 1);
      const k = emptyKept("e");
      const n = [50, 100, 200][t % 3];
      for (let i = 1; i <= n; i++) {
        k.looks.push({ id: i * 37 + t, at: i, s: "feed", m: "image", ms: roll() < 0.15 ? 12_000 : 600 + roll() * 3000 } as Look);
        k.feats[i * 37 + t] = [...new Set(Array.from({ length: 25 }, () => `t${Math.floor(400 * roll() ** 2)}`)), E];
      }
      if ((looksSay(fitLooks(k))?.trust.long ?? 0) > 0.1) fooled++;
    }
    expect(fooled).toBeLessThanOrEqual(6);
  });
  it("judges them whatever rhythm they came in", () => {
    const k = emptyKept("e");
    for (let i = 1; i <= 400; i++) {
      const good = i % 4 === 0;
      k.looks.push({ id: i, at: i, s: "feed", m: "image", ms: good ? 10_000 : 500 } as Look);
      k.feats[i] = [good ? "fox" : "bird", `noise${i % 7}`, E];
    }
    expect(fitLooks(k).sure.long).toBe(1);
  });
  it("auc: 1 when every yes is above, 0.5 when they're alike, and ties count half", () => {
    expect(auc([3, 4], [1, 2])).toBe(1);
    expect(auc([1, 2], [3, 4])).toBe(0);
    expect(auc([1, 1], [1, 1])).toBe(0.5);
    expect(auc([2], [1, 2, 3])).toBe(0.5);
    expect(auc([], [1])).toBe(0.5);
  });
  it("still tells the videos someone replays from the rest, when most are replayed to the cap", () => {
    const k = viewer(90, ["fox"], ["bird"]);
    k.looks = k.looks.map((l, i) => ({ ...l, m: "video", ms: 9000, part: (i + 1) % 3 ? 0.1 : 2 }));
    expect(new Map(fitLooks(k).long).get("fox")).toBeGreaterThan(0);
  });
  it("says nothing from no looks, or from looks all alike", () => {
    expect(looksSay(fitLooks(emptyKept("e")))).toBeNull();
    const idle = viewer(60, ["fox"], ["bird"]);
    idle.looks.forEach((l) => (l.ms = 3000));
    expect(looksSay(fitLooks(idle))).toBeNull();
  });
  it("one Not interested outweighs passes, and never comes from a young post", () => {
    const k = viewer(90, ["fox"], ["bird"]);
    const with_ = (feats: string[]) => fitLooks({ ...k, no: Object.fromEntries([1001, 1002, 1003].map((id) => [id, { at: 1, feats }])) });
    const w = (f: ReturnType<typeof fitLooks>, t: string) => new Map(f.pass).get(t) ?? 0;
    expect(w(with_(["cat", E]), "cat")).toBeGreaterThan(0.1);
    expect(w(with_(["cat", "young", E]), "cat")).toBe(0);
  });
  it("skips looks at young posts", () => {
    const k = viewer(90, ["fox"], ["bird"]);
    for (const id of Object.keys(k.feats)) k.feats[id] = [...k.feats[id], "child"];
    expect(fitLooks(k).n).toBe(0);
  });
  it("an open they stayed on teaches less than a long look, and one they left at once teaches nothing", () => {
    const k = (ms: number) => {
      const v = viewer(120, ["fox"], ["bird"]);
      // every good post: a glance in the feed, opened from there
      v.looks = v.looks.flatMap((l) => (l.ms! > 1000 ? [{ ...l, ms: 500, did: ["open"] }, { ...l, at: l.at + 0.5, s: "viewer", ms, did: ["open"] }] : [l])) as Look[];
      // (and some that were looked at long, in both places: what long is there)
      for (let i = 1; i <= 40; i++) {
        for (const s of ["feed", "viewer"] as const) v.looks.push({ id: 5000 + i, at: 5000 + i, s, m: "image", ms: 20_000 });
        v.feats[5000 + i] = ["rain", `noise${i % 7}`, E];
      }
      return fitLooks(v);
    };
    const w = (f: ReturnType<typeof fitLooks>) => new Map(f.long).get("fox") ?? 0;
    expect(w(k(900))).toBeLessThanOrEqual(0);
    expect(w(k(4000))).toBeGreaterThan(0);
    expect(w(k(20_000))).toBeGreaterThan(w(k(4000)));
    // …nor is it a pass
    expect(new Map(k(900).pass).get("fox") ?? 0).toBeLessThanOrEqual(0);
  });
});
