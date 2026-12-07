import type { Post } from "@/lib/e621/types";
import { setOwner } from "@/lib/slideshow/pages";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { noteArtistId } from "./artistIds";
import { bridgeSubmission, within } from "./bridgeFeed";
import { ibCall, ibEpoch, IbError, isIbAbort, type IbLane } from "./client";

/**
 * One submission by its number (docs/inkbunny/ENGINEERING.md §5): what the comic page and the picture
 * viewer need when they open on a submission no feed on screen holds (a link, a reload). Feeds hand the
 * submissions they fetch to `rememberSubmission`, so a card that opens its own comic doesn't ask again.
 * Kept for the visit and for the account that asked (`ibEpoch`: a sign-in or sign-out asks anew, and
 * the lane drops what was kept for the old account: `setIbAccount` clears the owners).
 */

interface Entry {
  post: Post | null;
  /** asked with the description (feeds don't, `show_description=no`) */
  described: boolean;
  /** when it was kept (`freshSubmission` reuses only recent ones) */
  at: number;
}

const kept = new Map<string, Entry>();
const asking = new Map<string, Promise<Post | null>>();
const keyOf = (sub: number, epoch = ibEpoch()) => `${epoch}:${sub}`;
/** Submissions kept at most (a feed of 600 hands over 600). */
export const KEPT_MAX = 800;
/** Times an ask is made again after the account changed under it. */
const REASKS = 3;

/** Keep an answer for the account that asked: other accounts' entries go, then the oldest past the cap. The one place that writes `kept`. */
function keep(k: string, entry: Entry, epoch: number) {
  for (const key of kept.keys()) if (!key.startsWith(`${epoch}:`)) kept.delete(key);
  kept.delete(k);
  kept.set(k, entry);
  while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value!);
}

/** What was seen as another account isn't kept: a fetch that finished after a sign-in changes nothing. */
function owned(post: Post, epoch: number) {
  if (epoch === ibEpoch()) setOwner(post);
}

/** A feed's post, for the comic page and the viewer to find (the first page: it carries the rest). */
export function rememberSubmission(post: Post, epoch = ibEpoch()) {
  const sub = post.ib?.sub;
  // a feed of an account that has gone isn't remembered
  if (!sub || epoch !== ibEpoch()) return;
  const k = keyOf(sub, epoch);
  // a described answer is better than a feed's: neither kept nor the owner (a screen showing the description keeps it)
  if (kept.get(k)?.described) return;
  owned(post, epoch);
  keep(k, { post, described: !!post.ib?.description, at: Date.now() }, epoch);
}

/** What is kept for this submission: a post (null when Inkbunny has none), or undefined when not asked. */
export function cachedSubmission(sub: number): Entry | undefined {
  return kept.get(keyOf(sub));
}

/** A feed reuses a kept post only this young: a heart or a count changed on Inkbunny meanwhile shows within minutes. */
export const FRESH_MS = 3 * 60_000;

/** The kept post of this submission when it was kept at most `FRESH_MS` ago, else null (the feed asks). */
export function freshSubmission(sub: number, epoch = ibEpoch(), now = Date.now()): Post | null {
  const e = kept.get(keyOf(sub, epoch));
  return e?.post && now - e.at <= FRESH_MS ? e.post : null;
}

/** A heart or a count changed this submission: what is kept of it is no longer reused by feeds (the comic page and the viewer still find it). */
export function staleSubmission(sub: number, epoch = ibEpoch()) {
  const e = kept.get(keyOf(sub, epoch));
  if (e) e.at = 0;
}

/**
 * A heart landed on Inkbunny (P6, 2026-12-07): what is kept of the submission says so at once (its flag and its count, every
 * page), so a feed opened within `FRESH_MS` that reuses it, the comic page and the viewer show the new heart, not the old
 * one. Its age is kept: only Inkbunny's own answer renews it.
 */
export function heartLanded(sub: number, faved: boolean, epoch = ibEpoch()) {
  const e = kept.get(keyOf(sub, epoch));
  const p = e?.post;
  if (!e || !p || p.stats.is_favorited === faved) return;
  const stats = { ...p.stats, is_favorited: faved, fav_count: Math.max(0, p.stats.fav_count + (faved ? 1 : -1)) };
  const pages = p.ib?.pages?.map((q) => ({ ...q, stats: { ...q.stats, is_favorited: faved, fav_count: stats.fav_count } }));
  e.post = { ...p, stats, ...(p.ib ? { ib: pages ? { ...p.ib, pages } : p.ib } : {}) };
}

export interface AskOpts {
  /** ask for the description too (the comic page shows it) */
  describe?: boolean;
  /** ask Inkbunny again, whatever is kept (Refresh) */
  fresh?: boolean;
  /** the lane's priority; a second ask for the same submission shares the first's, and with it its lane */
  lane?: IbLane;
  /** stops this caller's wait: the shared ask itself is never cancelled (an aborted call would take a guest sign-in with it) */
  signal?: AbortSignal;
}

const aborted = () => new DOMException("The request was cancelled", "AbortError");

/** `p`, or an AbortError as soon as `signal` aborts (the ask under it carries on). */
function waitFor<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(aborted());
    signal.addEventListener("abort", stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** How long a submission waits on e621 for its twin; a slower one joins the kept post when it comes (S3a). */
export const TWIN_WAIT_MS = 2500;

/**
 * The submission with its e621 post found, every page asked at once (one `md5:` request): the post page
 * and the viewer then have e621's tags and the "Also on e621" row. e621 failing or being
 * slow never fails the ask: the post goes on without, and a twin that comes late replaces what is kept.
 */
async function joinTwin(post: Post, k: string, describe: boolean, epoch: number): Promise<Post> {
  const r = await within(bridgeSubmission(post, { lane: "user" }), TWIN_WAIT_MS, (joined) =>
    // after this ask has kept its own answer (a macrotask later), so it can't be written over by it
    setTimeout(() => {
      // only if this ask's own answer is still what is kept: a newer one (a described ask, a refresh) isn't written over
      if (epoch !== ibEpoch() || joined === post || kept.get(k)?.post !== post) return;
      owned(joined, epoch);
      keep(k, { post: joined, described: kept.get(k)?.described || describe, at: Date.now() }, epoch);
    }, 0),
  );
  return !r.late && r.value ? r.value : post;
}

/** One ask, in the account as it is now. */
function ask(sub: number, { describe = false, fresh = false, lane = "user" }: AskOpts): Promise<Post | null> {
  const epoch = ibEpoch();
  const k = keyOf(sub, epoch);
  const have = kept.get(k);
  if (!fresh && have && (have.described || !describe || have.post === null)) return Promise.resolve(have.post);
  const flight = `${k}:${describe}`;
  let p = asking.get(flight);
  if (!p) {
    p = ibCall<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
      "submissions",
      { submission_ids: String(sub), show_description: describe ? "yes" : "no", show_writing: "no", show_pools: "no" },
      { lane, epoch },
    )
      .then((r) => {
        const raw = (r.submissions ?? []).find((s) => String(s.submission_id) === String(sub));
        if (raw) noteArtistId(raw.username, raw.user_id);
        // a reply that can't be adapted is an error to show (and not kept), not a submission that isn't there
        let post: Post | null = null;
        try {
          post = raw ? adaptSubmission(raw) : null;
        } catch {
          throw new IbError("Something went wrong", "bug");
        }
        return post ? joinTwin(post, k, describe, epoch) : post;
      })
      .then((post) => {
        if (epoch === ibEpoch()) {
          if (post) owned(post, epoch);
          keep(k, { post, described: describe, at: Date.now() }, epoch);
        }
        return post;
      })
      .finally(() => asking.delete(flight));
    asking.set(flight, p);
  }
  return p;
}

/**
 * The submission as one post (its first page, with every page in `ib.pages`), or null when Inkbunny
 * sends none. Rejects with the lane's `IbError`, so a screen picks its words by cause. One ask at a time
 * per submission: a second shares the first. A sign-in or sign-out meanwhile makes the lane drop the call
 * (an AbortError no caller asked for): it is asked again in the new account, up to three times, so a screen
 * is never left waiting on an answer that can't come. An AbortError from `signal` is the caller's own.
 */
export async function ibSubmission(sub: number, opts: AskOpts = {}): Promise<Post | null> {
  if (opts.signal?.aborted) throw aborted();
  for (let tries = 0; ; tries++) {
    try {
      return await waitFor(ask(sub, opts), opts.signal);
    } catch (e) {
      if (opts.signal?.aborted || !isIbAbort(e)) throw e;
      // the account kept changing: an answer that can't come is "unreachable" (an abort is swallowed by the screens)
      if (tries >= REASKS) throw new IbError("Couldn't reach Inkbunny", "unreachable");
    }
  }
}

/** Tests: a new visit. */
export function resetSubmissions() {
  kept.clear();
  asking.clear();
}
