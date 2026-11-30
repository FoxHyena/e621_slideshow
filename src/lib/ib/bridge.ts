import { type Credentials, type Lane, isAbort, searchPosts } from "@/lib/e621/client";
import type { Post, TagCategoryName } from "@/lib/e621/types";
import { type E6Id, type PostId, e6Number, isIb } from "./ids";
import { HASH_KINDS, type HashKind, hashesOfKinds } from "./hashes";

/**
 * The bridge from Inkbunny posts to the same art on e621 (PLAN P10, S3). Nothing here is wired to a
 * screen: S4 and the screens call it. Every e621 request goes through the e621 client's lane.
 */

/** Hashes per request (PLAN P10: 100 tested, 200 not). */
export const MD5_BATCH = 100;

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

/** Which hash of the Inkbunny file matched, best first: full is the same bytes as what e621 shows. */
const RANK: Record<HashKind, number> = { full: 0, initial: 1, large: 2, small: 3 };

/**
 * The hashes to ask for, in request order: each post's `full`, plus `initial` only where it differs
 * (and `large`/`small` when asked, only where they differ from what's already asked). Each hash is
 * sent once however many posts share it.
 */
export function lookupHashes(posts: Post[], withLargeSmall = false): string[] {
  const kinds: HashKind[] = withLargeSmall ? [...HASH_KINDS] : ["full", "initial"];
  return [...new Set(posts.flatMap((p) => hashesOfKinds(p.ib?.md5, kinds)))];
}

const chunks = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/**
 * Finds the e621 post of each Inkbunny post, by file hash: `posts.json?tags=md5:a,b,…`, at most
 * `MD5_BATCH` hashes a request. The result maps an Inkbunny post's id to its e621 post. An Inkbunny
 * post with no match, or whose request failed, is simply not in it: an e621 error never throws into the
 * feed. An abort does throw (an AbortError), so a caller leaving the screen isn't told "no matches".
 * When two e621 posts match one Inkbunny post, the one matching its `full` hash wins, then `initial`,
 * then the lower (older) e621 id.
 */
export async function lookupOnE621(posts: Post[], opts: LookupOptions): Promise<Map<PostId, Post>> {
  const mine = posts.filter((p) => p.ib && isIb(p.id));
  const hashes = lookupHashes(mine, opts.withLargeSmall);
  const byHash = new Map<string, Post[]>();
  for (const batch of chunks(hashes, MD5_BATCH)) {
    if (opts.signal?.aborted) throw new DOMException("The request was cancelled", "AbortError");
    let found: Post[];
    try {
      found = await searchPosts(`md5:${batch.join(",")}`, 1, MD5_BATCH, opts.creds, opts.signal, opts.lane ?? "page");
    } catch (e) {
      if (isAbort(e)) throw e;
      continue; // this batch's posts stay unmatched
    }
    for (const e6 of found) {
      const md5 = typeof e6.files?.meta?.md5 === "string" ? e6.files.meta.md5.toLowerCase() : "";
      if (md5) byHash.set(md5, [...(byHash.get(md5) ?? []), e6]);
    }
  }

  const out = new Map<PostId, Post>();
  const kinds: HashKind[] = opts.withLargeSmall ? [...HASH_KINDS] : ["full", "initial"];
  for (const p of mine) {
    let best: { post: Post; rank: number } | null = null;
    for (const kind of kinds) {
      const [h] = hashesOfKinds(p.ib?.md5, [kind]);
      for (const e6 of (h && byHash.get(h)) || []) {
        if (isIb(e6.id)) continue;
        if (!best || RANK[kind] < best.rank || (RANK[kind] === best.rank && e6Number(e6.id) < e6Number(best.post.id)))
          best = { post: e6, rank: RANK[kind] };
      }
    }
    if (best) out.set(p.id, best.post);
  }
  return out;
}

/**
 * An Inkbunny post that knows its e621 twin (PLAN P9/P10, S3): the post keeps its own id and shape, and
 * gains the e621 post's tags (so the blacklist hides it by them) and the e621 id the heart acts on.
 */
export interface BridgedPost {
  /** the Inkbunny post: same id, same fields; `tags` gains e621's */
  post: Post;
  /** the e621 post the e621 heart favorites */
  e6Id: E6Id;
}

/**
 * Pure. e621's tags are added to each category of the Inkbunny post's own (its artist and keywords stay,
 * so `ib:artist` and Inkbunny's keywords still match); nothing else of either post is read or changed,
 * and neither input is modified. Not an e621 post given as the match returns null.
 */
export function bridgePost(ibPost: Post, e621Post: Post): BridgedPost | null {
  if (!isIb(ibPost.id) || isIb(e621Post.id)) return null;
  const tags: Post["tags"] = {};
  for (const cat of new Set([...Object.keys(ibPost.tags), ...Object.keys(e621Post.tags)]) as Set<TagCategoryName>) {
    const merged = [...new Set([...(ibPost.tags[cat] ?? []), ...(e621Post.tags[cat] ?? [])])];
    if (merged.length) tags[cat] = merged;
  }
  return { post: { ...ibPost, tags }, e6Id: e621Post.id as E6Id };
}

/** Bridges each Inkbunny post that has a match; the rest come back untouched, in order. */
export function bridgePosts(posts: Post[], matches: ReadonlyMap<PostId, Post>): Post[] {
  return posts.map((p) => {
    const m = matches.get(p.id);
    return (m && bridgePost(p, m)?.post) || p;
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
    if (m && !isIb(m.id)) out.add(m.id);
  }
  return [...out];
}
