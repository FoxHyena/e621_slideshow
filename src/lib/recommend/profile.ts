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

export function countTags(counts: Record<string, TagStat>, postTags: Post["tags"]) {
  for (const [cat, names] of Object.entries(postTags) as [TagCategoryName, string[] | undefined][]) {
    for (const name of names ?? []) {
      const prev = counts[name];
      counts[name] = { n: (prev?.n ?? 0) + 1, cat };
    }
  }
}
