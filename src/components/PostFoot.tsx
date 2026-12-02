"use client";

/**
 * The two parts of a post's footnote line that name it (docs/inkbunny/UX.md §0.3, DESIGN.md "The Two Voices Rule"):
 * which site it's from, and its number. First load: every post panel, bar and sheet shares them.
 */
import type { Post } from "@/lib/e621/types";
import { siteOf } from "@/lib/ib/ids";
import { postLabelParts, siteName } from "@/nav/postLinks";
import { getIbFlags } from "@/state/ibFlags";
import { useStore } from "@/state/store";

/**
 * "**Inkbunny** · ": the site, bold and quiet, first on the line (after any New or Updated badge). An Inkbunny post always
 * says so; an e621 post only while Inkbunny is on, so with it off the footnote is exactly as it was.
 */
export function SiteWord({ post, after = " · " }: { post: Pick<Post, "id">; after?: string }) {
  const ibOn = useStore(getIbFlags().store, (f) => f.on);
  const site = siteOf(post.id);
  if (site === "e6" && !ibOn) return null;
  return (
    <>
      <b className="post-site" data-testid="post-site">
        {siteName(site)}
      </b>
      {after}
    </>
  );
}

/**
 * The post's number, and the words about its page after it in the footnote's own face. `mono` sets the number in mono
 * (the card and the post page); the bars and Post info already are one face or the other as a whole. `pageWords` off leaves
 * them to the pill that already says it (the card's "3 pages", the viewer's counter).
 */
export function PostIdWords({ post, mono = false, pageWords = true, also = true }: { post: Pick<Post, "id" | "ib" | "both">; mono?: boolean; pageWords?: boolean; also?: boolean }) {
  const { id, page } = postLabelParts(post);
  return (
    <>
      {mono ? <span className="post-id">{id}</span> : id}
      {/* where a line wraps (the bars), "page 2 of 3" stays together */}
      {pageWords && page && (mono ? <span className="post-when-page"> · {page}</span> : <> · <span className="nowrap">{page}</span></>)}
      {/* the card puts these in its lead instead (`also` off): the lead gives way, so the age and the number stay whole (S4 round 1) */}
      {also && hasAlso(post) && (
        <>
          {" · "}
          <AlsoWords post={post} />
        </>
      )}
    </>
  );
}

/** An Inkbunny post whose file e621 has too (S3a, UX §0.3), or a post in Both whose other site's copy was dropped (S4b, UX §10; an e621 copy by source link, 2026-12-01) */
export const hasAlso = (post: Pick<Post, "ib" | "both">): boolean => !!post.ib?.e6Id || !!post.both;
export function AlsoWords({ post }: { post: Pick<Post, "ib" | "both"> }) {
  if (post.ib?.e6Id || (post.ib && post.both)) return <span className="nowrap" data-testid="post-also">Also on e621</span>;
  if (!post.ib && post.both) return <span className="nowrap" data-testid="post-also-ib">Also on Inkbunny</span>;
  return null;
}
