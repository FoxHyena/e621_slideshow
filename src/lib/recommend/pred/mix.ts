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
  /** family keys of posts already shown before this list */
  families?: ReadonlySet<number>;
  /** the posts just before this list: an artist's cap goes on across the join */
  before?: readonly Post[];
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

/** The post a family goes by: its parent, or itself when it is one. e621 sends `relationships`; without it, the post alone. */
export function familyOf(p: Post): number {
  return p.relationships?.parent_id ?? e6Number(p.id);
}

/**
 * The ranked list as it's shown: the same posts, best first, but no artist takes over a stretch and a picture's alternate versions
 * don't follow each other. A held-back post comes as soon as it fits; the rest of a family is left out (its best is in).
 */
export function mix(ranked: readonly Post[], { pinned, tries = [], every = TRY_EVERY, families, before = [] }: MixOptions = {}): { posts: Post[]; tried: Set<number> } {
  const out: Post[] = [];
  const tried = new Set<number>();
  const family = new Set(families);
  const used = new Set<number>();
  /** posts passed over for now, best first */
  let held: Post[] = [];
  const recent: string[][] = [];
  const count = new Map<string, number>();
  const fits = (p: Post) => artistsOf(p).every((a) => pinned?.has(a) || (count.get(a) ?? 0) < ARTIST_MAX);
  const note = (p: Post) => {
    const names = artistsOf(p);
    recent.push(names);
    for (const a of names) count.set(a, (count.get(a) ?? 0) + 1);
    // the window the next post is judged in: the STRETCH - 1 before it
    if (recent.length >= STRETCH) for (const a of recent[recent.length - STRETCH]) count.set(a, count.get(a)! - 1);
  };
  before.slice(-STRETCH + 1).forEach(note);
  const put = (p: Post) => {
    out.push(p);
    used.add(e6Number(p.id));
    family.add(familyOf(p));
    note(p);
  };
  const fresh = (p: Post) => !used.has(e6Number(p.id)) && !family.has(familyOf(p));
  let i = 0;
  let t = 0;
  for (;;) {
    if (every > 0 && recent.length >= STRETCH && (out.length + 1) % every === 0) {
      while (t < tries.length && !(fresh(tries[t]) && fits(tries[t]))) t++;
      if (t < tries.length) {
        tried.add(e6Number(tries[t].id));
        put(tries[t++]);
        continue;
      }
    }
    held = held.filter(fresh);
    const k = held.findIndex(fits);
    if (k >= 0) {
      put(held.splice(k, 1)[0]);
      continue;
    }
    while (i < ranked.length && !(fresh(ranked[i]) && fits(ranked[i]))) {
      if (fresh(ranked[i])) held.push(ranked[i]);
      i++;
    }
    if (i < ranked.length) put(ranked[i++]);
    // only one artist's posts are left: the cap would end the feed early, so the best of them goes in
    else if (held.length) put(held.shift()!);
    else return { posts: out, tried };
  }
}
