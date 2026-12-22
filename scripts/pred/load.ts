// One account's window with everything an arm may use, from .lab-cache/. Fits are kept there too.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Post } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import { notTaste } from "../../src/lib/recommend/weights";
import { features, learnWeights } from "../../src/lib/recommend/learn";
import { pickSeeds, pickTwins, type Favoriter, type Twin } from "../../src/lib/recommend/pred/twins";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { candidates, DAY, NEG_POPULAR, NEG_RANDOM, prepare, type Account, type Days, type Pool } from "./data";
import { CACHE, favoriters, getFavorites, searchPosts } from "./net";

export const SAMPLES = 6;

export interface Loaded {
  pool: Pool;
  at: number;
  /** For You's learned weights against comparison sample `s` */
  learned: (s: number) => Map<string, number>;
  twins: Twin[];
  /** each twin's newest favorites, §3's rule applied and the account's own favorite taken off each count */
  twinFavs: Map<number, Post[]>;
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

  const seeds = pickSeeds(x.favs.filter((p) => Date.parse(p.created_at) < at - 30 * DAY));
  const by: { favCount: number; by: Favoriter[] }[] = [];
  for (const s of seeds) by.push({ favCount: s.stats.fav_count, by: await favoriters(e6Number(s.id)) });
  const twins = pickTwins(by, account.id);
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
  return { pool, at, learned, twins, twinFavs, idOf: (p) => e6Number(p.id), isArtist: (t) => !notTaste(t) };
}
