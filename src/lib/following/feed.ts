/**
 * Following's feed rows (UX §5 Following, ENGINEERING.md §4). Pure, so every rule is unit-tested:
 * which posts are new, where the "You're caught up" divider goes, how runs of one artist's new
 * posts fold into a "+N more" row, and the subtitle.
 */
import type { Post } from "../e621/types";
import { artists } from "../feed/format";
import type { FeedRow } from "../feed/layout";
import { e6Number, type PostId } from "@/lib/ib/ids";

export type { FeedRow };

/** A run of new posts by one artist folds from this many posts. */
export const BURST_MIN = 5;
/** A folded run shows its first few posts above the "+N more" row. */
export const BURST_SHOWN = 3;

type Slim = Pick<Post, "id" | "tags">;

/**
 * What New is measured by: e621's marker as a number (a post is new above it), or, for Inkbunny's inbox, the
 * site's own test (`isNewIb`, which reads the inbox time): `isNew`, `dividerIndex` and `feedRows` take either
 * (ENGINEERING §10). Null: no threshold yet, nothing is new.
 */
export type Threshold<P> = number | null | ((post: P) => boolean);

/** New means above the marker as read at the start of the session (the threshold). */
export function isNew<P extends Pick<Post, "id">>(post: P, threshold: Threshold<P>): boolean {
  if (threshold === null) return false;
  if (typeof threshold === "function") return threshold(post);
  return e6Number(post.id) > threshold; // P6: an e621 number is compared with an e621 post
}

/**
 * Where the divider goes: before the first post at or below the threshold. Null while there's
 * no threshold, when nothing loaded is new (the subtitle says "All caught up"), or while every
 * post so far is new and more are coming (the divider isn't reached yet). When every post is
 * new and there are no more, it goes after the last one.
 */
export function dividerIndex<P extends Pick<Post, "id">>(posts: P[], threshold: Threshold<P>, exhausted: boolean): number | null {
  if (threshold === null || posts.length === 0) return null;
  const i = posts.findIndex((p) => !isNew(p, threshold));
  if (i === 0) return null;
  if (i > 0) return i;
  return exhausted ? posts.length : null;
}

/**
 * The rows the feed shows. Among new posts, a run is consecutive posts that share their first
 * artist; a run of 5+ shows its first 3, then "+N more from <artist>". Runs never cross the
 * divider, posts without an artist never form one, and a run in `expanded` (by its first post's
 * id) shows whole.
 */
export function feedRows<P extends Slim>(posts: P[], threshold: Threshold<P>, divider: number | null, expanded: ReadonlySet<PostId>): FeedRow[] {
  const rows: FeedRow[] = [];
  const newEnd = divider ?? (threshold === null ? 0 : posts.length);
  let i = 0;
  while (i < posts.length) {
    if (i === divider) rows.push({ kind: "divider" });
    const artist = i < newEnd && isNew(posts[i], threshold) ? artists(posts[i])[0] : undefined;
    let j = i + 1;
    if (artist) while (j < newEnd && isNew(posts[j], threshold) && artists(posts[j])[0] === artist) j++;
    const len = j - i;
    // Open if any of its posts was a run's first when opened: newer posts may have joined its head.
    let open = false;
    for (let k = i; k < j && !open; k++) open = expanded.has(posts[k].id);
    if (artist && len >= BURST_MIN && !open) {
      for (let k = i; k < i + BURST_SHOWN; k++) rows.push({ kind: "post", index: k });
      rows.push({ kind: "more", run: posts[i].id, artist, count: len - BURST_SHOWN });
    } else {
      for (let k = i; k < j; k++) rows.push({ kind: "post", index: k });
    }
    i = j;
  }
  if (divider !== null && divider === posts.length) rows.push({ kind: "divider" });
  return rows;
}

/** Where nothing is new, the suggestions come after this many posts (UX.md). */
export const SUGGEST_AFTER = 10;

/**
 * "Artists you might like" goes in once (UX.md, Following): right after the divider, else after
 * the 10th post, else (a short list that's all there is) at the end. Nowhere while neither is
 * reached yet. `dividerAhead`: everything loaded is new and more is coming, so the divider is on a
 * later page and the row waits for it (placed after the 10th post now, it would move there later).
 */
export function withSuggestions(rows: FeedRow[], exhausted: boolean, dividerAhead = false): FeedRow[] {
  if (dividerAhead) return rows;
  let at = rows.findIndex((r) => r.kind === "divider") + 1;
  if (at === 0) at = rows.findIndex((r) => r.kind === "post" && r.index >= SUGGEST_AFTER);
  if (at < 0 && exhausted && rows.length) at = rows.length;
  if (at <= 0) return rows;
  return [...rows.slice(0, at), { kind: "suggest" }, ...rows.slice(at)];
}

/**
 * The subtitle: "12 new", "40+ new" while more new posts may still be on the next pages,
 * "All caught up" when nothing is new. Empty while the first new posts are still loading.
 */
export function newCountLabel(count: number, more: boolean): string {
  if (more) return count > 0 ? `${count}+ new` : "";
  return count > 0 ? `${count} new` : "All caught up";
}

/** e621's metatag for the tags you follow (one tag toward the search limit): Following's search. */
export const SUBSCRIPTIONS = "search:subscriptions";
