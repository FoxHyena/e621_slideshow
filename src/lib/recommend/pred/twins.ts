import { agreed } from "./blend";
import type { Post } from "../../e621/types";
import { e6Number } from "@/lib/ib/ids";

/**
 * Taste twins (docs/pred-mode/GOAL.md §2 D): people who favorited the same less-popular posts as you. Two people
 * sharing a post with 30 favorites says far more than sharing one with 3,000, so seeds are posts with few.
 */
export interface Favoriter {
  id: number;
  favorites: number;
}
export interface Twin {
  id: number;
  /** how alike, above 0; the strongest twin is 1 */
  sim: number;
  shared: number;
}

/** A post's favoriters come 100 to a page, by name: at 100 or fewer one request has them all. */
export const SEED_FAVS = { min: 20, max: 100 } as const;
export const SEEDS = 40;
export const TWINS = 25;
/** sharing one post is chance; two is a start */
export const MIN_SHARED = 2;

/**
 * The favorites to ask about, newest-favorited first in `favs`: up to `n` with few favorites each, spread evenly
 * over the newest `n * 5` that qualify so one evening's binge doesn't choose everyone.
 */
export function pickSeeds<P extends Pick<Post, "id" | "stats">>(favs: readonly P[], n = SEEDS): P[] {
  const fit = favs.filter((p) => p.stats.fav_count >= SEED_FAVS.min && p.stats.fav_count <= SEED_FAVS.max).slice(0, n * 5);
  if (fit.length <= n) return fit;
  return Array.from({ length: n }, (_, i) => fit[Math.floor((i * fit.length) / n)]);
}

/**
 * The people most like you, from who favorited each seed. A shared post counts by how few favorited it, and a
 * person's sum is divided by the root of how much they favorite: someone with 80,000 favorites shares posts with everyone.
 */
export function pickTwins(seeds: readonly { favCount: number; by: readonly Favoriter[] }[], self: number, n = TWINS): Twin[] {
  const people = new Map<number, { s: number; shared: number; favorites: number }>();
  for (const { favCount, by } of seeds) {
    const w = 1 / Math.log2(2 + favCount);
    for (const p of by) {
      if (p.id === self) continue;
      const x = people.get(p.id) ?? { s: 0, shared: 0, favorites: p.favorites };
      x.s += w;
      x.shared++;
      people.set(p.id, x);
    }
  }
  const all = [...people]
    .filter(([, x]) => x.shared >= MIN_SHARED)
    .map(([id, x]) => ({ id, shared: x.shared, sim: x.s / Math.sqrt(Math.max(200, x.favorites)) }))
    .sort((a, b) => b.sim - a.sim || a.id - b.id)
    .slice(0, n);
  const top = all[0]?.sim ?? 1;
  return all.map((t) => ({ ...t, sim: t.sim / top }));
}

/** How many of your twins have each post. */
export function twinCounts(twins: readonly { id: number }[], favs: ReadonlyMap<number, readonly Pick<Post, "id">[]>): Map<number, number> {
  const n = new Map<number, number>();
  for (const t of twins) for (const id of new Set((favs.get(t.id) ?? []).map((p) => e6Number(p.id)))) n.set(id, (n.get(id) ?? 0) + 1);
  return n;
}

/** Twins who must have a post before it's worth asking for: one alone says nothing (blend.ts). */
export const MIN_AGREE = 2;
/** Nothing below the first, everything from the second: the share of what your twins agreed on that is a favorite of yours. */
const WORTH = [0.05, 0.25];
/** Misses it starts with, so a hit or two prove nothing. */
const WORTH_PRIOR = 3;

/**
 * How far your twins have earned a say in your feed, 0 to 1: how often what several of them have turned out to be a favorite of yours,
 * the more of them the more it counts. The favorites they were found by must not be among `votes`. In the lab (LAB.md, D) a stranger's
 * twins get 0, and so did most people whose feed real ones made worse.
 */
export function twinTrust(votes: Iterable<readonly [id: number, twins: number, ...unknown[]]>, mine: ReadonlySet<number>): number {
  let [yes, all] = [0, WORTH_PRIOR];
  for (const [id, n] of votes) {
    if (n < MIN_AGREE) continue;
    all += agreed(n);
    if (mine.has(id)) yes += agreed(n);
  }
  return Math.min(1, Math.max(0, (yes / all - WORTH[0]) / (WORTH[1] - WORTH[0])));
}

/** The most of them asked for, 100 to a search. */
export const ASK_MAX = 300;
const UNIT: Record<string, number> = { day: 1, week: 7, month: 31, year: 366 };

/** The first day (since 1970) a search's date term lets in, or 0 for one this can't tell. */
export function firstDay(window: string, now: number): number {
  const today = Math.floor(now / 86_400_000);
  const ago = /(?:^| )date:>=(\d+)_(day|week|month|year)s?_ago/.exec(window);
  if (ago) return today - Number(ago[1]) * UNIT[ago[2]] - 1;
  const named = /(?:^| )date:(day|week|month|year)(?: |$)/.exec(window);
  if (named) return today - UNIT[named[1]] - 1;
  const from = /(?:^| )date:(?:>=)?(\d{4}-\d{2}-\d{2})/.exec(window);
  return from ? Math.floor(Date.parse(from[1]) / 86_400_000) - 1 : 0;
}

/**
 * The searches for the posts your twins back most inside `window` (the feed's own rating, score and date terms): the lists have only
 * numbers and days, and what comes back goes through the feed's own filters like everything else. `votes` come most agreed on first.
 */
export function askFor(votes: readonly (readonly [id: number, twins: number, day: number])[], window: string, now: number): string[] {
  const from = firstDay(window, now);
  const ids = votes.filter(([, , day]) => day >= from).slice(0, ASK_MAX).map(([id]) => id);
  const terms = window.replace(/(?:^| )order:\S+/g, "").trim();
  return Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => `${terms} id:${ids.slice(i * 100, i * 100 + 100).join(",")}`.trim());
}
