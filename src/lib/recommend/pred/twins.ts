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

/** How strongly your twins back each post: the sum of the likeness of those who favorited it. */
export function twinVotes(twins: readonly Twin[], favs: ReadonlyMap<number, readonly Pick<Post, "id">[]>): Map<number, number> {
  const votes = new Map<number, number>();
  for (const t of twins) {
    for (const id of new Set((favs.get(t.id) ?? []).map((p) => e6Number(p.id)))) votes.set(id, (votes.get(id) ?? 0) + t.sim);
  }
  return votes;
}
