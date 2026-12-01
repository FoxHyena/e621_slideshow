import type { Post, TagCategoryName } from "../e621/types";
import { e6Number } from "@/lib/ib/ids";

export interface TagStat {
  /** number of favorites carrying this tag */
  n: number;
  cat: TagCategoryName;
}

/**
 * Tag counts over a user's favorites. Plain JSON so it round-trips through localStorage.
 * `favIds` is newest-favorited first; `favIds[0]` is where an incremental sync stops.
 */
export interface Profile {
  username: string;
  tags: Record<string, TagStat>;
  favIds: number[];
  /**
   * The account's favorite_count at the last sync. Can differ from favIds.length
   * (deleted posts aren't listed), so sync compares deltas, not totals.
   */
  reported: number;
  /** ms epoch of the last sync */
  syncedAt: number;
  /**
   * Only on a profile that `withSeeds` made: the e621 ids of the Inkbunny favorites it added (at the end of
   * `favIds`). Never stored: the stored profile is e621's alone.
   */
  ib?: number[];
}

/** A short key of the seeds' ids, "" for none: what tells two seed sets of one size apart (the fit's key, the ranking's inputs). */
export function seedKey(ib: readonly number[] | undefined): string {
  if (!ib?.length) return "";
  let h = 0;
  for (const id of ib) h = (Math.imul(h, 31) + id) | 0;
  return `${ib.length}:${(h >>> 0).toString(36)}`;
}

/** An e621 post that an Inkbunny favorite matched (S3b): what such a favorite adds to the profile. Plain JSON. */
export interface Seed {
  id: number;
  rating: Post["rating"];
  tags: Post["tags"];
}

export function emptyProfile(username: string): Profile {
  return { username, tags: {}, favIds: [], reported: 0, syncedAt: 0 };
}

/**
 * Fold newly seen favorites (newest first) into the profile. Posts already
 * counted are skipped, so an overlapping page can't double-count.
 */
export function addFavorites(profile: Profile, posts: Post[], now: number): Profile {
  const known = new Set(profile.favIds);
  const tags = { ...profile.tags };
  const fresh: number[] = [];
  for (const post of posts) {
    if (known.has(e6Number(post.id))) continue;
    known.add(e6Number(post.id));
    fresh.push(e6Number(post.id));
    countTags(tags, post.tags);
  }
  return { ...profile, tags, favIds: [...fresh, ...profile.favIds], syncedAt: now };
}

function countTags(counts: Record<string, TagStat>, postTags: Post["tags"]) {
  for (const [cat, names] of Object.entries(postTags) as [TagCategoryName, string[] | undefined][]) {
    for (const name of names ?? []) {
      const prev = counts[name];
      counts[name] = { n: (prev?.n ?? 0) + 1, cat };
    }
  }
}

/**
 * The profile as if the matched Inkbunny favorites were e621 favorites (S3b, PLAN P10): each counts once,
 * after the real ones (so `favIds[0]`, where an incremental sync stops, stays e621's newest), and a seed
 * the account has favorited on e621 already counts once. With none to add it returns `profile` itself.
 */
export function withSeeds(profile: Profile, seeds: readonly Seed[]): Profile {
  if (seeds.length === 0) return profile;
  const known = new Set(profile.favIds);
  const tags = { ...profile.tags };
  const fresh: number[] = [];
  for (const seed of seeds) {
    if (known.has(seed.id)) continue;
    known.add(seed.id);
    fresh.push(seed.id);
    countTags(tags, seed.tags);
  }
  return fresh.length === 0 ? profile : { ...profile, tags, favIds: [...profile.favIds, ...fresh], ib: fresh };
}
