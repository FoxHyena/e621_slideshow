// One account's window with everything an arm may use, from .lab-cache/. Fits are kept there too.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Post } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import { notTaste } from "../../src/lib/recommend/weights";
import { features, learnWeights, type LearnOptions } from "../../src/lib/recommend/learn";
import { pickSeeds, pickTwins, type Favoriter, type Twin } from "../../src/lib/recommend/pred/twins";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { isUpload } from "../../src/lib/recommend/model";
import { nearness } from "./near";
import { candidates, NEG_POPULAR, NEG_RANDOM, prepare, seedsBefore, type Account, type Days, type Pool, type Prepared } from "./data";
import { CACHE, favoriters, getFavorites, searchPosts } from "./net";

export const SAMPLES = 6;

/**
 * What favorites are set against beside the sample. "found": the posts the search found too, none of them known to be a favorite (the hidden
 * ones are among them, as the app would have it). "rated": the sample as it is, weighed to have the ratings of the posts found.
 */
export type Against = "sample" | "found" | "rated";

/** A way to weigh tags, and tags to leave out before the fit. */
export type LabFit = LearnOptions & { drop?: (tag: string) => boolean };

export interface Loaded {
  pool: Pool;
  at: number;
  /** For You's learned weights (as before U) against comparison sample `s` */
  learned: (s: number) => Map<string, number>;
  /** the same, weighed another way (`name` keeps its fits apart) */
  weighed: (s: number, name: string, how: LabFit, against?: Against) => Map<string, number>;
  /** what an arm ranks taste by in place of the learned weights */
  taste?: (s: number) => (p: Post) => number;
  /** how like its `k` nearest favorites a post is, less `against` times how like the nearest of the sample */
  near: (s: number, k: number, against: number) => (p: Post) => number;
  /** the same from only the favorites made before every hidden one, a favorite counting half after `half` newer ones (0: all alike) */
  before: (s: number, half: number) => Map<string, number>;
  twins: Twin[];
  /** the favorites they were found by */
  seeds: Set<number>;
  /** each twin's newest favorites, §3's rule applied and the account's own favorite taken off each count */
  twinFavs: Map<number, Post[]>;
  /** the same account with its last 30 days hidden */
  month: () => Promise<Loaded>;
  placebo: () => Promise<{ twins: Twin[]; seeds: Set<number>; twinFavs: Map<number, Post[]> }>;
  idOf: (p: Post) => number;
  isArtist: (tag: string) => boolean;
}

export async function load(account: Account, at: number, days: Days): Promise<Loaded> {
  const x = await prepare(account, at);
  const pool = await candidates(x, days);
  const mine = new Set(pool.train.map((p) => e6Number(p.id)));
  const popular: Post[] = [];
  for (let p = 1; p <= 5; p++) popular.push(...(await searchPosts(NEG_POPULAR, p, 320)));
  const random: Post[][] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const r: Post[] = [];
    for (let p = 1; p <= 5; p++) r.push(...(await searchPosts(NEG_RANDOM, s * 5 + p, 320)));
    random.push(r);
  }
  const positives = pool.train.map(features);
  const fits = new Map<number, Map<string, number>>();
  const dir = join(CACHE, "fits");
  mkdirSync(dir, { recursive: true });
  // (a hidden favorite is of a post from the window, so it was made in it, and so was every favorite newer than the oldest of them)
  const oldest = x.favs.reduce((at, p, i) => (pool.hidden.has(e6Number(p.id)) ? i : at), -1);
  const pastFavs = x.favs.slice(oldest + 1);
  const past = new Map<string, Map<string, number>>();
  const before = (s: number, half: number) => {
    let w = past.get(`${s} ${half}`);
    if (w) return w;
    const all = new Set(x.favs.map((p) => e6Number(p.id)));
    const negs = [...random[s], ...popular].filter((p, i, a) => !isExcluded(p) && !all.has(e6Number(p.id)) && a.findIndex((q) => q.id === p.id) === i);
    const file = join(dir, `${createHash("sha1").update(JSON.stringify(["before", half, account.id, days, pastFavs.map((p) => p.id), negs.map((p) => p.id)])).digest("hex")}.json`);
    if (existsSync(file)) w = new Map(JSON.parse(readFileSync(file, "utf8")) as [string, number][]);
    else {
      w = learnWeights(pastFavs.map(features), negs.map(features), half ? { weights: [...pastFavs.map((_, i) => 0.5 ** (i / half)), ...negs.map(() => 1)] } : {});
      for (const t of [...w.keys()]) if (notTaste(t)) w.delete(t);
      writeFileSync(file, JSON.stringify([...w]));
    }
    past.set(`${s} ${half}`, w);
    return w;
  };
  const others = new Map<string, Map<string, number>>();
  const sampleOf = (s: number) => {
    const seen = new Set<number>();
    return [...random[s], ...popular].filter((p) => !isExcluded(p) && !mine.has(e6Number(p.id)) && !seen.has(e6Number(p.id)) && seen.add(e6Number(p.id)));
  };
  const nears = new Map<number, ReturnType<typeof nearness>>();
  const near = (s: number, k: number, against: number) => {
    let n = nears.get(s);
    if (!n) nears.set(s, (n = nearness(pool.train, sampleOf(s), isUpload)));
    return (p: Post) => n(p, k, against);
  };
  const weighed = (s: number, name: string, { drop, ...how }: LabFit, against: Against = "sample") => {
    let w = others.get(`${s} ${name}`);
    if (w) return w;
    const sample = sampleOf(s);
    const have = new Set(sample.map((p) => p.id));
    const found = pool.ranked.map((r) => r.post).filter((p) => !mine.has(e6Number(p.id)));
    const negs = against === "found" ? [...sample, ...found.filter((p) => !have.has(p.id))] : sample;
    const file = join(dir, `${createHash("sha1").update(JSON.stringify(["weighed", name, account.id, days, [...mine], negs.map((p) => p.id)])).digest("hex")}.json`);
    if (existsSync(file)) w = new Map(JSON.parse(readFileSync(file, "utf8")) as [string, number][]);
    else {
      const share = (posts: Post[], r: string) => posts.filter((p) => p.rating === r).length / posts.length;
      const like = new Map(["s", "q", "e"].map((r) => [r, share(found, r) / Math.max(share(sample, r), 1e-3)]));
      const weights = against === "rated" ? [...positives.map(() => 1), ...negs.map((p) => like.get(p.rating) ?? 1)] : undefined;
      const kept = (rows: string[][]) => (drop ? rows.map((r) => r.filter((t) => !drop(t))) : rows);
      w = learnWeights(kept(positives), kept(negs.map(features)), { ...how, weights });
      for (const t of [...w.keys()]) if (notTaste(t)) w.delete(t);
      writeFileSync(file, JSON.stringify([...w]));
    }
    others.set(`${s} ${name}`, w);
    return w;
  };
  const learned = (s: number) => {
    let w = fits.get(s);
    if (w) return w;
    const seen = new Set<number>();
    const negs = [...random[s], ...popular].filter((p) => !isExcluded(p) && !mine.has(e6Number(p.id)) && !seen.has(e6Number(p.id)) && seen.add(e6Number(p.id)));
    const key = createHash("sha1").update(JSON.stringify([account.id, days, [...mine], negs.map((p) => p.id)])).digest("hex");
    const file = join(dir, `${key}.json`);
    if (existsSync(file)) w = new Map(JSON.parse(readFileSync(file, "utf8")) as [string, number][]);
    else {
      w = learnWeights(positives, negs.map(features));
      // as model.ts withOverrides does with no pins or mutes
      for (const t of [...w.keys()]) if (notTaste(t)) w.delete(t);
      writeFileSync(file, JSON.stringify([...w]));
    }
    fits.set(s, w);
    return w;
  };

  const { twins, seeds, twinFavs } = await twinsOf(x, pool);
  return { month: () => load(account, at, 30), placebo: () => placebo(account, at, pool), pool, at, learned, weighed, near, before, twins, seeds, twinFavs, idOf: (p) => e6Number(p.id), isArtist: (t) => !notTaste(t) };
}

async function twinsOf(x: Prepared, pool: Pool): Promise<{ twins: Twin[]; seeds: Set<number>; twinFavs: Map<number, Post[]> }> {
  const seeds = pickSeeds(x.favs.filter((p) => Date.parse(p.created_at) < seedsBefore(x.at, pool.days)));
  const by: { favCount: number; by: Favoriter[] }[] = [];
  for (const s of seeds) by.push({ favCount: s.stats.fav_count, by: await favoriters(e6Number(s.id)) });
  const twins = pickTwins(by, x.account.id);
  const twinFavs = new Map<number, Post[]>();
  for (const t of twins) {
    // (a list its owner hides answers with an error, which is kept too)
    const posts = await getFavorites(t.id, 1).catch((e: Error) => {
      if (/Not collected/.test(e.message)) throw e;
      return [];
    });
    for (const p of posts) if (pool.hidden.has(e6Number(p.id))) p.stats.fav_count -= 1;
    twinFavs.set(t.id, posts.filter((p) => !isExcluded(p)));
  }
  return { twins, seeds: new Set(seeds.map((p) => e6Number(p.id))), twinFavs };
}

/**
 * The control: the twins of the next tuning account that is in, as if they were this one's. What they gain is only what any
 * active people's favorites say about a post; what real twins gain beyond that is taste. Held-out accounts are never opened for it.
 */
async function placebo(account: Account, at: number, pool: Pool): Promise<{ twins: Twin[]; seeds: Set<number>; twinFavs: Map<number, Post[]> }> {
  const { accounts } = JSON.parse(readFileSync("docs/pred-mode/private/accounts.json", "utf8")) as { accounts: Account[] };
  const others = accounts.filter((a) => a.set === "tune" && a.n !== account.n);
  // (the next one; each held-out account another, too)
  const from = account.set === "tune" ? Math.max(0, others.findIndex((a) => a.n > account.n)) : account.n % others.length;
  for (const a of [...others.slice(from), ...others.slice(0, from)]) {
    try {
      const o = await twinsOf(await prepare(a, at), pool);
      // someone who is this account, or whom both are like, would blur it
      const twins = o.twins.filter((t) => t.id !== account.id);
      if (twins.length >= 5) return { ...o, twins };
    } catch {
      // not collected yet: the next one
    }
  }
  throw new Error("Not collected yet: no other account to take twins from");
}
