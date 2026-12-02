/**
 * The pages mark on a grid tile (DESIGN.md "A mark for sets and comics on a grid tile", owner: "B. On the
 * picture"): a glass capsule in the picture's bottom left corner. An Inkbunny post with more than one page
 * says the number; an e621 post in a pool has the glyph alone (e621 says only which pools a post is in, and
 * the count is one more request, which a tile does not make). A sign, not a button. Pure `tilePages`, so a
 * test reads it.
 */
import type { Post } from "@/lib/e621/types";

/** The pages glyph (the mock's "frames": a page with one behind it), at 2.2 stroke like the player's glass. */
export function PagesGlyph(props: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      <rect x="3" y="7" width="14" height="14" rx="3" />
      <path d="M7 3h11a3 3 0 0 1 3 3v11" />
    </svg>
  );
}

export interface TilePages {
  /** the page count when the site sent it (Inkbunny), null for the glyph alone */
  count: number | null;
  /** what the tile's spoken name gains (e621: "in a pool", since a series can't be told from a collection without a request) */
  say: string;
}

/** What a tile's mark says, or null when the post has no pages to mark. */
export function tilePages(post: Pick<Post, "pools" | "ib">): TilePages | null {
  const n = post.ib?.pageCount ?? 1;
  if (post.ib) return n > 1 ? { count: n, say: `${n} pages` } : null;
  return post.pools?.length ? { count: null, say: "in a pool" } : null;
}
