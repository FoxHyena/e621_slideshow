import { NOBODY, NOT_ARTISTS } from "../../feed/format";
import type { Post } from "../../e621/types";
import { e6Number } from "@/lib/ib/ids";

/** At most this many posts by one artist in any STRETCH in a row. A pinned artist is asked for, so not held back. */
export const ARTIST_MAX = 2;
export const STRETCH = 20;
/** One slot in this many tries something the ranking isn't sure of, out of its first TRY_NEAR; none in the first STRETCH. 0: none. (docs/pred-mode/LAB.md, F) */
export const TRY_EVERY = 20;
export const TRY_NEAR = 500;

export interface MixOptions {
  pinned?: ReadonlySet<string>;
  /** posts to try, best first: they take every TRY_EVERY-th slot */
  tries?: readonly Post[];
  every?: number;
  /** the posts just before this list: an artist's cap goes on across the join */
  before?: readonly Post[];
}

/** How much of Pred mode's list is from before the window (docs/pred-mode/LAB.md, Y). */
export const OLD_SHARE = 0.3;
/** …when this many were found. Of fewer the best isn't much, so they get less of it. */
export const OLD_MANY = 60;
export const oldShare = (found: number) => OLD_SHARE * Math.min(1, found / OLD_MANY);

/**
 * Two ranked lists as one, each in its own order: `share` of any stretch from `old`, spread evenly, the first of them after one of `fresh`'s.
 * When one runs out the other goes on.
 */
export function weave<T>(fresh: readonly T[], old: readonly T[], share: number): T[] {
  const out: T[] = [];
  let [i, j] = [0, 0];
  while (i < fresh.length || j < old.length) {
    // (how many of the first n + 1 are old ones, by now)
    const due = Math.floor((out.length + 1) * share + 1e-9) > j;
    if (j < old.length && (due || i >= fresh.length)) out.push(old[j++]);
    else out.push(fresh[i++]);
  }
  return out;
}

/** Tags a post must have before "the fit doesn't know them" says anything. */
const KNOWN_MIN = 5;
/**
 * Posts worth trying, best first: they do well for their age (`quality`, 0 to 1), but most of what they are is nothing the fit has a
 * weight for, so it can't tell. What you do with them is how it learns.
 */
export function unsure(posts: readonly Post[], fit: ReadonlyMap<string, number>, quality: readonly number[], n = 50): Post[] {
  return posts
    .map((p, i) => {
      const tags = [...(p.tags.general ?? []), ...(p.tags.species ?? []), ...(p.tags.character ?? [])];
      const unknown = tags.length < KNOWN_MIN ? 0 : tags.filter((t) => !fit.has(t)).length / tags.length;
      return { p, v: quality[i] >= 0.8 ? unknown : 0 };
    })
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v || e6Number(b.p.id) - e6Number(a.p.id))
    .slice(0, n)
    .map((x) => x.p);
}

const artistsOf = (p: Post) => (p.tags.artist ?? []).filter((a) => !NOBODY.has(a) && !NOT_ARTISTS.has(a));

/**
 * The ranked list as it's shown: the same posts, best first, but no artist takes over a stretch. A held-back post comes as soon as it fits.
 * (A picture's other versions are its artist's too. A rule of their own only cost favorites: people favorite several. LAB.md, F.)
 */
export function mix(ranked: readonly Post[], { pinned, tries = [], every = TRY_EVERY, before = [] }: MixOptions = {}): { posts: Post[]; tried: Set<number> } {
  const out: Post[] = [];
  const tried = new Set<number>();
  const used = new Set<number>();
  const names = new Map<Post, string[]>();
  /** who can hold it back */
  const by = (p: Post): string[] => {
    let a = names.get(p);
    if (!a) names.set(p, (a = artistsOf(p).filter((x) => !pinned?.has(x))));
    return a;
  };
  const count = new Map<string, number>();
  const full = (a: string) => (count.get(a) ?? 0) >= ARTIST_MAX;
  const blocks = (p: Post) => by(p).find(full);
  /**
   * Posts passed over for now, by the artist who holds them back, each lot by rank; and the artists of those who have room again. Every
   * step looks only at these few, so a list one artist fills costs no more than another.
   */
  const held = new Map<string, number[]>();
  const open = new Set<string>();
  const hold = (i: number, a: string) => {
    const lot = held.get(a) ?? [];
    if (!lot.length) held.set(a, lot);
    let at = lot.length;
    while (at > 0 && lot[at - 1] < i) at--;
    // (best last, so taking it is a pop)
    lot.splice(at, 0, i);
  };
  const recent: string[][] = [];
  const note = (p: Post) => {
    const a = by(p);
    recent.push(a);
    for (const x of a) {
      count.set(x, (count.get(x) ?? 0) + 1);
      if (full(x)) open.delete(x);
    }
    // the window the next post is judged in: the STRETCH - 1 before it
    if (recent.length >= STRETCH)
      for (const x of recent[recent.length - STRETCH]) {
        count.set(x, count.get(x)! - 1);
        if (!full(x) && held.get(x)?.length) open.add(x);
      }
  };
  before.slice(-STRETCH + 1).forEach(note);
  const put = (p: Post) => {
    out.push(p);
    used.add(e6Number(p.id));
    note(p);
  };
  const fresh = (p: Post) => !used.has(e6Number(p.id));
  /** The best held post of `from`'s lots that can go in; `any`: that is there at all. */
  const best = (from: Iterable<string>, any = false): Post | null => {
    let top: { a: string; i: number } | null = null;
    for (const a of [...from]) {
      const lot = held.get(a)!;
      for (;;) {
        const i = lot.at(-1);
        if (i === undefined) {
          open.delete(a);
          break;
        }
        const other = fresh(ranked[i]) ? (any ? undefined : blocks(ranked[i])) : null;
        if (other === undefined) {
          if (!top || i < top.i) top = { a, i };
          break;
        }
        // gone in as another, or held back by its second artist now
        lot.pop();
        if (other !== null) hold(i, other);
      }
    }
    if (!top) return null;
    held.get(top.a)!.pop();
    return ranked[top.i];
  };
  let i = 0;
  let t = 0;
  for (;;) {
    if (every > 0 && recent.length >= STRETCH && (out.length + 1) % every === 0) {
      while (t < tries.length && !(fresh(tries[t]) && !blocks(tries[t]))) t++;
      if (t < tries.length) {
        tried.add(e6Number(tries[t].id));
        put(tries[t++]);
        continue;
      }
    }
    const back = open.size ? best(open) : null;
    if (back) {
      put(back);
      continue;
    }
    for (; i < ranked.length; i++) {
      if (!fresh(ranked[i])) continue;
      const a = blocks(ranked[i]);
      if (a === undefined) break;
      hold(i, a);
    }
    if (i < ranked.length) {
      put(ranked[i++]);
      continue;
    }
    // only one artist's posts are left: the cap would end the feed early, so the best of them goes in
    const last = best(held.keys(), true);
    if (!last) return { posts: out, tried };
    put(last);
  }
}
