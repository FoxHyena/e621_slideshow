import { type Credentials, type Lane, isAbort, searchPosts } from "@/lib/e621/client";
import type { Post, Rating, TagCategoryName } from "@/lib/e621/types";
import { type E6Id, type PostId, e6Number, isIb } from "./ids";
import { HASH_KINDS, type HashKind, hashesOfKinds } from "./hashes";

/**
 * The bridge from Inkbunny posts to the same art on e621 (PLAN P10, S3). Nothing here is wired to a
 * screen: S4 and the screens call it. Every e621 request goes through the e621 client's lane.
 */

/** Hashes per request (PLAN P10: 100 tested, 200 not). */
export const MD5_BATCH = 100;
/** Posts asked for per request: e621's most, so a duplicate md5 or a full/initial pair isn't cut off. */
const RESULT_LIMIT = 320;

export interface LookupOptions {
  creds: Credentials | null;
  signal?: AbortSignal;
  /** the e621 lane; a page of results ahead of the reader is "page" */
  lane?: Lane;
  /**
   * Also ask for the `large` and `small` hashes. Off: PLAN P10 says to measure on real e621 whether
   * they ever add a match before paying requests for them.
   */
  withLargeSmall?: boolean;
}

export interface LookupResult {
  /** an Inkbunny post's id → its e621 post */
  matches: Map<PostId, Post>;
  /**
   * Inkbunny posts with no match **because a request failed**, not because e621 has none. A caller
   * must not remember these as "not on e621".
   */
  failed: Set<PostId>;
}

/** Which hash of the Inkbunny file matched, best first: full is the same bytes as what e621 shows. */
const RANK: Record<HashKind, number> = { full: 0, initial: 1, large: 2, small: 3 };

const kindsFor = (withLargeSmall: boolean): HashKind[] => (withLargeSmall ? [...HASH_KINDS] : ["full", "initial"]);

/**
 * The hashes to ask for, in request order: each post's `full`, plus `initial` only where it differs
 * (and `large`/`small` when asked, only where they differ from what's already asked). Each hash is
 * sent once however many posts share it.
 */
export function lookupHashes(posts: Post[], withLargeSmall = false): string[] {
  const kinds = kindsFor(withLargeSmall);
  return [...new Set(posts.flatMap((p) => hashesOfKinds(p.ib?.md5, kinds)))];
}

const chunks = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
const abortError = () => new DOMException("The request was cancelled", "AbortError");
/** an e621 post id as e621 sends it: a positive whole number */
const wholeId = (p: Post) => typeof p?.id === "number" && Number.isSafeInteger(p.id) && (p.id as number) > 0;

/**
 * Finds the e621 post of each Inkbunny post, by file hash: `posts.json?tags=md5:a,b,…`, at most
 * `MD5_BATCH` hashes a request. An Inkbunny post with no match is not in `matches`; one whose request
 * failed is in `failed` too, and an e621 error never throws into the feed. An abort does throw (an
 * AbortError, even for an empty list), so a caller leaving the screen isn't told "no matches".
 * When two e621 posts match one Inkbunny post, the one matching its `full` hash wins, then `initial`,
 * then the lower (older) e621 id. A malformed e621 post is skipped.
 */
export async function lookupOnE621(posts: Post[], opts: LookupOptions): Promise<LookupResult> {
  if (opts.signal?.aborted) throw abortError();
  const mine = posts.filter((p) => p?.ib && isIb(p.id));
  const kinds = kindsFor(!!opts.withLargeSmall);
  const byHash = new Map<string, Post[]>();
  const failedHashes = new Set<string>();
  for (const batch of chunks(lookupHashes(mine, opts.withLargeSmall), MD5_BATCH)) {
    if (opts.signal?.aborted) throw abortError();
    let found: Post[];
    try {
      found = await searchPosts(`md5:${batch.join(",")}`, 1, RESULT_LIMIT, opts.creds, opts.signal, opts.lane ?? "page");
    } catch (e) {
      if (isAbort(e)) throw e;
      for (const h of batch) failedHashes.add(h);
      continue; // this batch's posts stay unmatched
    }
    // a full reply may have cut matches off: those hashes aren't known to be "not on e621"
    if (found.length >= RESULT_LIMIT) for (const h of batch) failedHashes.add(h);
    for (const e6 of found) {
      const md5 = typeof e6?.files?.meta?.md5 === "string" ? e6.files.meta.md5.toLowerCase() : "";
      if (md5 && wholeId(e6)) byHash.set(md5, [...(byHash.get(md5) ?? []), e6]);
    }
  }

  const matches = new Map<PostId, Post>();
  const failed = new Set<PostId>();
  for (const p of mine) {
    let best: { post: Post; rank: number } | null = null;
    for (const kind of kinds) {
      const [h] = hashesOfKinds(p.ib?.md5, [kind]);
      for (const e6 of (h && byHash.get(h)) || []) {
        if (!best || RANK[kind] < best.rank || (RANK[kind] === best.rank && e6Number(e6.id) < e6Number(best.post.id))) best = { post: e6, rank: RANK[kind] };
      }
    }
    if (best) matches.set(p.id, best.post);
    else if (hashesOfKinds(p.ib?.md5, kinds).some((h) => failedHashes.has(h))) failed.add(p.id);
  }
  return { matches, failed };
}

/**
 * An Inkbunny post that knows its e621 twin (PLAN P9/P10, S3): the post keeps its own id and shape, and
 * gains the e621 post's tags (so the blacklist hides it by them), the stricter rating, and `ib.e6Id`, the
 * e621 post (kept on the post, so it survives caching and a restore; S4's mixed heart favorites it too).
 */
export interface BridgedPost {
  post: Post;
  e6Id: E6Id;
}

const SEVERITY: Record<Rating, number> = { s: 0, q: 1, e: 2 };
const stricter = (a: Rating, b: Rating): Rating => (SEVERITY[b] > SEVERITY[a] ? b : a);

/** One post joined with its e621 post: tags unioned per category, the stricter rating, `ib.e6Id`. Inputs aren't changed. */
function merge(ibPost: Post, e621Post: Post, reader: string | null): Post {
  const tags: Post["tags"] = {};
  for (const cat of new Set([...Object.keys(ibPost.tags), ...Object.keys(e621Post.tags ?? {})]) as Set<TagCategoryName>) {
    const merged = [...new Set([...(ibPost.tags[cat] ?? []), ...(e621Post.tags?.[cat] ?? [])])];
    if (merged.length) tags[cat] = merged;
  }
  const favs = e621Post.stats?.fav_count;
  const e6Stats = { faved: e621Post.stats?.is_favorited === true, reader, favs: typeof favs === "number" && Number.isFinite(favs) && favs >= 0 ? Math.floor(favs) : 0 };
  return { ...ibPost, tags, rating: stricter(ibPost.rating, e621Post.rating), ib: { ...ibPost.ib!, e6Id: e621Post.id as E6Id, e6Stats } };
}

/**
 * Pure. Joins an Inkbunny post with its e621 post (see `BridgedPost`). A submission's other pages are
 * joined too where `pageMatches` has theirs (page 0 always with `e621Post`), so page k in the player
 * carries e621's tags. A pairing that isn't an Inkbunny post with an e621 one returns null.
 */
export function bridgePost(ibPost: Post, e621Post: Post, pageMatches?: ReadonlyMap<PostId, Post>, reader: string | null = null): BridgedPost | null {
  if (!ibPost.ib || !isIb(ibPost.id) || !wholeId(e621Post)) return null;
  const post = merge(ibPost, e621Post, reader);
  const pages = ibPost.ib.pages;
  if (pages) {
    const joined = pages.map((pg) => {
      const m = pg.id === ibPost.id ? e621Post : pageMatches?.get(pg.id);
      return m && wholeId(m) ? merge(pg, m, reader) : pg;
    });
    post.ib = { ...post.ib!, pages: joined };
  }
  return { post, e6Id: e621Post.id as E6Id };
}

/** Bridges each Inkbunny post that has a match; the rest come back untouched, in order. */
export function bridgePosts(posts: Post[], matches: ReadonlyMap<PostId, Post>, reader: string | null = null): Post[] {
  return posts.map((p) => {
    const m = matches.get(p.id);
    return (m && bridgePost(p, m, matches, reader)?.post) || p;
  });
}

/**
 * Inkbunny favorites into For You, through matched e621 posts only (PLAN §7, GOAL §2): the e621 post
 * ids For You may use, each once, in the favorites' order. A favorite with no match contributes
 * nothing, and an Inkbunny id never comes out. For You itself is not touched here.
 */
export function forYouIdsFromIbFavorites(favorites: Post[], matches: ReadonlyMap<PostId, Post>): E6Id[] {
  const out = new Set<E6Id>();
  for (const f of favorites) {
    const m = isIb(f.id) ? matches.get(f.id) : undefined;
    if (m && wholeId(m)) out.add(m.id as E6Id);
  }
  return [...out];
}
