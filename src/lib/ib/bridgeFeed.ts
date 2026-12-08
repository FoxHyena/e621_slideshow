import type { Lane } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { getSession } from "@/state/session";
import { bridgePost, bridgePosts, lookupHashes, lookupOnE621 } from "./bridge";
import { isIb, type PostId } from "./ids";

/**
 * The bridge as feeds and the post page use it (S3a, PLAN P10): which e621 post holds the same file as
 * an Inkbunny post, found by hash in the e621 lane and **kept for the visit**, so a feed and the page
 * opened from it ask once. A match and a clean "e621 doesn't have it" are kept; a lookup that failed
 * is not (it is asked again next time). What is kept was read as one e621 account (its favorite flag is
 * that account's): another sign-in starts afresh. The week-long cache is the artist bridge's
 * (`artistBridge.ts`); a post's twin is cheap to find again and its favorite state goes stale in a week.
 */

/** Posts kept at most (a feed holds at most 600; the oldest go first). */
export const MEMO_MAX = 1500;
/**
 * How long a feed waits on e621 before it shows its page without the match (it joins late, `IbQueue.adopt`, once the page is pushed). Was 4 s: every
 * Inkbunny page then waited on a slow e621 (DECISIONS 2026-12-07). A match e621 answers within this still hides a blacklisted
 * post before it is shown; a later one hides it only past where the reader is.
 */
export const BRIDGE_WAIT_MS = 1000;

/** An Inkbunny post's id → its e621 post, or null: e621 was asked and has none. */
const memo = new Map<PostId, Post | null>();
let memoUser: string | null | undefined;

/** The e621 account the favorite flags are read as. */
export const e621User = () => getSession().store.get().creds?.username ?? null;

/** What was learned as another account isn't kept (the favorite flag is the account's). */
function sameAccount() {
  const now = e621User();
  if (memoUser !== now) {
    memo.clear();
    memoUser = now;
  }
}

function keep(id: PostId, match: Post | null) {
  memo.delete(id);
  memo.set(id, match);
  while (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value!);
}

/** Tests: a new visit. */
export function resetBridgeMemo() {
  memo.clear();
  memoUser = undefined;
}

export interface MatchOpts {
  signal?: AbortSignal;
  lane?: Lane;
  /** Filled with the posts e621 could not be asked about (a failed or cut-off request): they are not "e621 has none" (S3b) */
  failed?: Set<PostId>;
}

/**
 * The e621 post of each given Inkbunny post that has one (an id → its e621 post; one with no twin, or that
 * couldn't be asked, is absent). Posts already known cost nothing; the rest go in `md5:` batches of 100
 * in the e621 lane. An abort throws (an AbortError); an e621 error never does.
 */
export async function lookupMatches(posts: Post[], opts: MatchOpts = {}): Promise<Map<PostId, Post>> {
  sameAccount();
  const out = new Map<PostId, Post>();
  const unknown: Post[] = [];
  for (const p of posts) {
    if (!p?.ib || !isIb(p.id)) continue;
    if (!memo.has(p.id)) unknown.push(p);
    else {
      const m = memo.get(p.id);
      if (m) out.set(p.id, m);
    }
  }
  if (unknown.length === 0) {
    if (opts.signal?.aborted) throw new DOMException("The request was cancelled", "AbortError");
    return out;
  }
  const asked = e621User();
  const found = await lookupOnE621(unknown, { creds: getSession().store.get().creds, signal: opts.signal, lane: opts.lane ?? "page" });
  // another account signed in while it was out: this answer is for the old one
  if (asked !== e621User()) {
    for (const p of unknown) opts.failed?.add(p.id);
    return new Map();
  }
  for (const p of unknown) {
    const m = found.matches.get(p.id);
    if (m) {
      keep(p.id, m);
      out.set(p.id, m);
    } else if (found.failed.has(p.id)) opts.failed?.add(p.id);
    else if (lookupHashes([p]).length > 0) keep(p.id, null);
    // a post with no hash (blocked for guests) wasn't asked: not "e621 has none", so a sign-in that
    // brings its file asks then (S3a merge review, #1)
  }
  return out;
}

/**
 * One whole submission joined with its e621 posts, every page looked up (a single submission costs one
 * request, a feed's pages would not): page k carries its own `ib.e6Id`. Returns the post itself when
 * nothing matched.
 */
export async function bridgeSubmission(post: Post, opts: MatchOpts = {}): Promise<Post> {
  const pages = post.ib?.pages;
  const matches = await lookupMatches(pages?.length ? pages : [post], opts);
  if (matches.size === 0) return post;
  const first = matches.get(post.id);
  if (first) return bridgePost(post, first, matches, e621User())?.post ?? post;
  // page 1 has no twin but a later page does
  return pages ? { ...post, ib: { ...post.ib!, pages: bridgePosts(pages, matches, e621User()) } } : post;
}

/** The answer, or `late` when it didn't come in `ms` (it carries on; `then` runs with it when it does). A failure is no answer. */
export async function within<T>(p: Promise<T>, ms: number, then?: (v: T) => void): Promise<{ late: false; value: T | null } | { late: true }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = p.then(
    (value) => ({ late: false as const, value }),
    () => ({ late: false as const, value: null }),
  );
  const timeout = new Promise<{ late: true }>((resolve) => {
    timer = setTimeout(() => resolve({ late: true }), ms);
  });
  const r = await Promise.race([settled, timeout]);
  clearTimeout(timer);
  if (r.late && then) void settled.then((s) => s.value !== null && then(s.value));
  return r;
}
