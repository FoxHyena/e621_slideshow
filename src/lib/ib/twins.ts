import type { Post } from "@/lib/e621/types";
import { type E6Id, type PostId, isIb } from "./ids";
import { cleanMd5, submissionHashes } from "./hashes";

/**
 * Cross-posted art shows once, and nothing is wrongly dropped (PLAN P9, O9.1–O9.3; widened by the owner 2026-12-01,
 * "Pages + source links").
 *
 * Same art: an e621 post and an Inkbunny submission are the same art when the e621 post's MD5 equals any of the
 * four hashes of **any page** of the submission, or when one of the e621 post's sources links to that submission
 * (`inkbunny.net/s/123`, a page as `-p2`, or `submissionview.php?id=123`): other bytes, as when e621 holds the
 * Twitter JPG. A **single-page** Inkbunny copy is dropped for its shown e621 twin (`isTwin`); a **multi-page**
 * submission is never dropped (it keeps its pages): its e621 copies are, in the merged feed (merge.ts). S4 wires
 * this into the merged feed; nothing here touches a feed.
 */

/** About this many e621 posts per feed: enough to catch an Inkbunny copy that arrives after its e621 twin, small in memory. */
export const SHOWN_CAP = 3000;

/** An Inkbunny submission link in an e621 source: `inkbunny.net/s/123` (a page as `-p2`), or `submissionview.php?id=123`. */
const IB_SOURCE = /^(?:https?:\/\/)?(?:www\.)?inkbunny\.net\/(?:s\/([1-9]\d{0,9})(?:-p\d+)?(?:[-/#?].*)?|submissionview\.php\?(?:[^#]*&)?id=([1-9]\d{0,9})(?:[&#].*)?)$/i;

/** The Inkbunny submissions an e621 post's sources link to, each once. An Inkbunny post cites nothing. */
export function citedSubmissions(post: Post): number[] {
  if (isIb(post.id) || !Array.isArray(post.sources)) return [];
  const out: number[] = [];
  for (const src of post.sources) {
    const m = typeof src === "string" ? IB_SOURCE.exec(src.trim()) : null;
    const sub = m ? Number(m[1] ?? m[2]) : NaN;
    if (Number.isSafeInteger(sub) && !out.includes(sub)) out.push(sub);
  }
  return out;
}

/** The e621 MD5s a feed has shown, the newest `cap` posts. Maps an MD5 to the e621 post that had it, and a cited submission to the post citing it. */
export class ShownMd5s {
  private byMd5 = new Map<string, E6Id>();
  private bySub = new Map<number, E6Id>();
  /** post id → its md5 (or null) and the submissions it cites, oldest first (a Map keeps insertion order) */
  private posts = new Map<PostId, { md5: string | null; subs: number[] }>();

  constructor(readonly cap = SHOWN_CAP) {}

  /**
   * Remembers an e621 post's MD5. S4 must add only posts that are actually emitted into the feed, after
   * the blacklist: a hidden e621 post that was never shown must not make its Inkbunny copy vanish too.
   * Inkbunny posts and posts without a clean hash are ignored; a post seen twice counts once.
   */
  add(post: Post): void {
    if (isIb(post.id) || this.posts.has(post.id)) return;
    const md5 = cleanMd5(post.files?.meta?.md5);
    const subs = citedSubmissions(post);
    if (!md5 && subs.length === 0) return;
    this.posts.set(post.id, { md5, subs });
    if (md5) this.byMd5.set(md5, post.id as E6Id);
    for (const s of subs) this.bySub.set(s, post.id as E6Id);
    while (this.posts.size > this.cap) {
      const [oldId, old] = this.posts.entries().next().value as [PostId, { md5: string | null; subs: number[] }];
      this.posts.delete(oldId);
      // another shown post with the same bytes (or source) may hold it now: drop it only when it was this one's
      if (old.md5 && this.byMd5.get(old.md5) === oldId) this.byMd5.delete(old.md5);
      for (const s of old.subs) if (this.bySub.get(s) === oldId) this.bySub.delete(s);
    }
  }

  addAll(posts: Iterable<Post>): void {
    for (const p of posts) this.add(p);
  }

  /** e621 posts remembered (not hashes) */
  get size() {
    return this.posts.size;
  }
  has(md5: string) {
    return this.byMd5.has(md5.toLowerCase());
  }
  get(md5: string) {
    return this.byMd5.get(md5.toLowerCase());
  }
  /** the shown e621 post whose sources link to this submission */
  citing(sub: number) {
    return this.bySub.get(sub);
  }
}

type Shown = Pick<ShownMd5s, "has" | "citing">;

/** A single-page Inkbunny submission whose file has the same bytes as a shown e621 post, or that a shown e621 post's source links to (O9.1, O9.3). */
export function isTwin(ibPost: Post, shownMd5s: Shown): boolean {
  const ib = ibPost.ib;
  if (!ib || ib.pageCount !== 1) return false; // multi-page: never dropped (O9.2)
  return submissionHashes(ibPost).some((h) => shownMd5s.has(h)) || shownMd5s.citing(ib.sub) !== undefined;
}

/**
 * The shown e621 posts that hold a file of this submission, by any page and any of the four hashes, then
 * the one whose source links to it, each once, in page order. For a multi-page submission this is the link
 * ("also on e621": O9.2); for a single-page twin it names the copy that was kept.
 */
export function e621Copies(ibPost: Post, shown: Pick<ShownMd5s, "get" | "citing">): E6Id[] {
  const out: E6Id[] = [];
  for (const h of submissionHashes(ibPost)) {
    const id = shown.get(h);
    if (id !== undefined && !out.includes(id)) out.push(id);
  }
  const cited = ibPost.ib ? shown.citing(ibPost.ib.sub) : undefined;
  if (cited !== undefined && !out.includes(cited)) out.push(cited);
  return out;
}

/** An e621 post that is a copy of this Inkbunny submission: its MD5 is one of any page's hashes, or a source links to it. */
export function isCopyOf(e6: Post, ibPost: Post, cited: readonly number[] = citedSubmissions(e6)): boolean {
  if (!ibPost.ib || isIb(e6.id)) return false;
  const md5 = cleanMd5(e6.files?.meta?.md5);
  return (md5 !== null && submissionHashes(ibPost).includes(md5)) || cited.includes(ibPost.ib.sub);
}

export interface TwinVerdict {
  /** drop it from the feed */
  drop: boolean;
  /** shown e621 posts to link from it, whether or not it is dropped */
  links: E6Id[];
}

export const twinVerdict = (ibPost: Post, shown: ShownMd5s): TwinVerdict => ({ drop: isTwin(ibPost, shown), links: e621Copies(ibPost, shown) });
