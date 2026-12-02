import type { Post, Rating } from "@/lib/e621/types";
import { blacklistedBy, type BlacklistRule, type MatchContext } from "@/lib/query/blacklist";
import type { SearchSettings } from "@/lib/settings";
import { acceptPost, PAGE_SIZE, REFILL_THRESHOLD, type QueueCause, type QueueStats, type SlideQueue } from "@/lib/slideshow/queue";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { bridgePosts } from "./bridge";
import { BRIDGE_WAIT_MS, e621User, within } from "./bridgeFeed";
import { ibCall, ibEpoch, IbError, ibPausedUntil, isIbAbort, skipIbBackOff, type IbCallOpts, type IbLane } from "./client";
import { isUpdated, LONG_AGO, laterTime, normTime } from "./following";
import { ibKey, submissionOf, type PostId } from "./ids";
import { freshSubmission, rememberSubmission, staleSubmission } from "./submission";
import { admit, ibResumeAt } from "./visit";

// the hour's limit lives in ./visit (O12.4, UX §12); re-exported for the tests and the barrel
export { IB_CAP, resetIbCap } from "./visit";

/** Pages pulled in one refill when the filters eat whole pages. */
const MAX_PAGES_PER_REFILL = 5;
/** Pages already shown, passed over after an expired search, on top of those (a search call each). */
const MAX_SKIPPED = 50;

/** What the queue asks Inkbunny for: `api_search`'s fields for this feed, or null for nothing to show. */
export type IbSearchFields = (opts: IbCallOpts) => Promise<Record<string, string> | null>;

export type IbCall = typeof ibCall;

export interface IbQueueOpts {
  ratings: Record<Rating, boolean>;
  media: SearchSettings["media"];
  rules: BlacklistRule[];
  /** Rules of this feed alone, kept when the blacklist changes (Search on Both: a `-word` hides Inkbunny posts by keyword, S6) */
  extraRules?: BlacklistRule[];
  ctx?: MatchContext;
  onChange?: () => void;
  /** the lane call (tests pass a fake) */
  call?: IbCall;
  /**
   * Finds the e621 post of each Inkbunny post (S3a): matched posts gain e621's tags, so the blacklist
   * sees them, and "Also on e621". Left out, nothing is looked up. It may throw; the feed goes on without.
   */
  bridge?: (posts: Post[], signal: AbortSignal) => Promise<ReadonlyMap<PostId, Post>>;
  /** the signed-in inbox: each post is stamped with its inbox time (`unread_datetime`, from the search page), PLAN P7 */
  inbox?: boolean;
  /** Hide favorited (S2c): a post the account has favorited on Inkbunny (`favorite`) is passed over, as e621's `-fav:you` does */
  hideFaved?: boolean;
}

interface SearchReply {
  rid?: string;
  pages_count?: string | number;
  /** how many submissions the whole search matches (the artist page's "1.2k submissions") */
  results_count_all?: string | number;
  submissions?: { submission_id: string; unread_datetime?: string | null }[];
}

/**
 * An Inkbunny feed (ENGINEERING §2, §4): `api_search` pages of 100 ids, each followed by one
 * `api_submissions` call for them, adapted (P5) and filtered like e621's (blacklist, media), plus the
 * feed's ratings, which Inkbunny's own filter doesn't follow (the guest has Adult on). One post per
 * submission; its pages ride in `ib.pages`. An expired search (error 4) is searched again and what was
 * shown is skipped (O7.4). Made in one account epoch: after a sign-in or sign-out it fetches nothing.
 */
export class IbQueue implements SlideQueue {
  posts: Post[] = [];
  exhausted = false;
  loading = false;
  error: string | null = null;
  cause: QueueCause | null = null;
  /** `results_count_all` of the first search: what the whole feed holds before our filters, or null until known */
  total: number | null = null;
  /** busy: when Inkbunny's back-off ends, for the screen's countdown */
  resumeAt: number | null = null;
  stats: QueueStats = { hidden: 0, blacklisted: 0, rated: 0 };
  /** posts only friends can see, or that are hidden: not something signing in changes (UX §11) */
  unavailable = 0;
  /**
   * The inbox only: the newest inbox time Inkbunny sent for this feed, before our filters took any (e621's
   * `rawMax`): where the marker moves to, and what "anything newer?" compares with. Null until known.
   */
  inboxTop: string | null = null;
  /** after a re-search: the inbox's newest time before it; later arrivals aren't part of this feed */
  private cutoff: string | null = null;
  readonly site = "ib" as const;

  private seen = new Set<PostId>();
  /** accepted posts the hour's limit kept back: the first ones shown when it lifts */
  private held: Post[] = [];
  /** submissions taken from memory: not kept again (a bridged copy would renew their age) */
  private reused = new Set<number>();
  /** the search has no more pages (`exhausted` is also the limit's) */
  private pagesDone = false;
  private rid: string | null = null;
  private page = 1;
  private inflight: Promise<void> | null = null;
  private abort = new AbortController();
  private rules: BlacklistRule[];
  private readonly epoch = ibEpoch();
  private readonly call: IbCall;
  private readonly onChange: () => void;

  constructor(
    readonly query: string,
    private fields: IbSearchFields,
    private opts: IbQueueOpts,
  ) {
    this.rules = opts.extraRules?.length ? [...opts.rules, ...opts.extraRules] : opts.rules;
    this.call = opts.call ?? ibCall;
    this.onChange = opts.onChange ?? (() => {});
  }

  ensure(index: number): Promise<void> {
    if (this.exhausted || this.error) return Promise.resolve();
    if (this.posts.length - 1 - index > REFILL_THRESHOLD) return Promise.resolve();
    if (this.epoch !== ibEpoch()) return Promise.resolve();
    if (!this.inflight) {
      const p: Promise<void> = this.refill().finally(() => {
        if (this.inflight === p) this.inflight = null;
      });
      this.inflight = p;
    }
    return this.inflight;
  }

  /** Drop a submission (any of its pages failed): pages map to their submission. */
  remove(id: PostId) {
    const sub = submissionOf(id);
    const i = this.posts.findIndex((p) => submissionOf(p.id) === sub);
    if (i >= 0) {
      this.posts.splice(i, 1);
      this.onChange();
    }
  }

  /** Update a submission in place (a heart is per submission, P6 "Hearts"): its pages too. */
  patch(id: PostId, patch: Partial<Post>) {
    const sub = submissionOf(id);
    // what is kept of it may have the old heart or count: no feed reuses it now (a later fetch renews it)
    staleSubmission(sub);
    const i = this.posts.findIndex((p) => submissionOf(p.id) === sub);
    if (i < 0) return;
    const p = this.posts[i];
    const pages = p.ib?.pages?.map((q) => ({ ...q, ...patch, id: q.id, ib: q.ib }));
    this.posts[i] = { ...p, ...patch, id: p.id, ib: p.ib && (pages ? { ...p.ib, pages } : p.ib) };
    this.onChange();
  }

  retry() {
    // the hour's limit has lifted: the feed goes on past what it held back
    if (this.cause === "cap") this.exhausted = this.pagesDone && this.held.length === 0;
    this.error = null;
    this.cause = null;
    this.resumeAt = null;
    this.onChange();
  }

  /** "Try now" (UX §12): lift Inkbunny's back-off, then try again. */
  retryNow() {
    skipIbBackOff();
    this.retry();
  }

  cancel() {
    this.abort.abort();
    this.abort = new AbortController();
    this.inflight = null;
    if (this.loading) {
      this.loading = false;
      this.onChange();
    }
  }

  dispose() {
    this.cancel();
  }

  setRules(rules: BlacklistRule[]) {
    this.rules = this.opts.extraRules?.length ? [...rules, ...this.opts.extraRules] : rules;
    const kept = this.posts.filter((p) => !blacklistedBy(this.rules, p, this.opts.ctx));
    this.stats.blacklisted += this.posts.length - kept.length;
    this.posts = kept;
    // what the hour's limit holds back meets the new rule too, before it is shown
    const heldKept = this.held.filter((p) => !blacklistedBy(this.rules, p, this.opts.ctx));
    this.stats.blacklisted += this.held.length - heldKept.length;
    this.held = heldKept;
    this.onChange();
  }

  private accept(post: Post): boolean {
    if (!this.opts.ratings[post.rating]) {
      // seen, so an expired search passes over it like the rest (S1d round 2, #2)
      this.seen.add(post.id);
      this.stats.rated = (this.stats.rated ?? 0) + 1;
      return false;
    }
    if (this.opts.hideFaved && post.stats.is_favorited) {
      this.seen.add(post.id);
      return false;
    }
    // friends-only and hidden posts aren't "need you signed in": signing in wouldn't show them
    if (!post.files.original.url && post.ib?.blocked && post.ib.blocked !== "guest") {
      this.seen.add(post.id);
      this.unavailable++;
      return false;
    }
    return acceptPost(post, { seen: this.seen, media: this.opts.media, rules: this.rules, ctx: this.opts.ctx ?? {}, stats: this.stats });
  }

  private async refill() {
    const signal = this.abort.signal;
    this.loading = true;
    this.onChange();
    let researched = false;
    // pages after a re-search that were all shown already: they cost a search each, not a details call
    let skipped = 0;
    try {
      for (let i = 0; i < MAX_PAGES_PER_REFILL && !this.exhausted; ) {
        if (this.held.length > 0) {
          // what the limit held back comes first
          const take = this.budget(this.held);
          this.posts.push(...take);
          if (this.held.length === 0 && this.pagesDone) this.exhausted = true;
          if (this.held.length > 0 || take.length > 0) break;
          continue;
        }
        const lane: IbLane = this.posts.length === 0 ? "user" : "page";
        const call: IbCallOpts = { lane, signal, epoch: this.epoch };
        let found: SearchReply;
        try {
          found = await this.search(call);
        } catch (e) {
          // a cancelled refill leaves the paging to the one after it (S1d round 2, #3)
          if (signal.aborted) return;
          // the search expired: once per refill, search again from the top; `seen` skips what was shown
          if (e instanceof IbError && e.kind === "rid" && !researched) {
            researched = true;
            // posts that entered the inbox since the first search are above what's loaded: a refresh brings them in (the pill), never
            // appended below the older ones
            if (this.opts.inbox) this.cutoff = this.inboxTop;
            this.rid = null;
            this.page = 1;
            continue;
          }
          throw e;
        }
        if (signal.aborted) return;
        const ids = (found.submissions ?? []).map((s) => String(s.submission_id)).filter((s) => /^[1-9]\d{0,9}$/.test(s));
        const pages = Number(found.pages_count ?? 0);
        const times = this.opts.inbox ? this.noteTimes(found) : null;
        const unseen = ids
          .filter((id) => !this.seen.has(ibKey(Number(id), 0)) && !(this.cutoff !== null && (times?.get(id) ?? "") > this.cutoff))
          .slice(0, PAGE_SIZE);
        const fresh = await this.bridged(unseen.length ? await this.details(unseen, call, times) : [], signal);
        // the page counts as read only once its posts are in hand: a failed or cancelled details call
        // asks for the same page again (S1d round 1, #1)
        if (signal.aborted) return;
        this.page++;
        if (ids.length === 0 || !Number.isFinite(pages) || this.page > pages) this.exhausted = this.pagesDone = true;
        const take = this.budget(fresh.filter((p) => this.accept(p)));
        this.posts.push(...take);
        // the limit stopped the feed: no more pages until it lifts
        if (this.held.length > 0) break;
        if (take.length > 0) break;
        if (researched && ids.length > 0 && unseen.length === 0 && skipped < MAX_SKIPPED) skipped++;
        else i++;
      }
    } catch (e) {
      if (!isIbAbort(e) && !signal.aborted) {
        // only the lane's own words reach a screen
        this.error = e instanceof IbError && e.kind !== "rid" ? e.message : "Something went wrong";
        this.cause = e instanceof IbError && e.kind !== "rid" ? e.kind : "bug";
        this.resumeAt = this.cause === "busy" ? ibPausedUntil() : null;
      }
    } finally {
      if (!signal.aborted) {
        this.loading = false;
        this.onChange();
      }
    }
  }

  /**
   * The posts the hour's limit lets through, in order: each new submission counts once (`admit`), one counted
   * already is free. The first that doesn't fit stops the feed ("cap", with when to come back) and it and what
   * follows wait in `held`. The inbox never counts and is never stopped.
   */
  private budget(list: Post[]): Post[] {
    if (this.opts.inbox) {
      this.held = [];
      return list;
    }
    const at = list.findIndex((p) => !admit(p.ib?.sub ?? submissionOf(p.id)));
    if (at < 0) {
      this.held = [];
      return list;
    }
    this.held = list.slice(at);
    this.exhausted = true;
    this.cause = "cap";
    this.resumeAt = ibResumeAt();
    return list.slice(0, at);
  }

  /**
   * The page's posts joined with their e621 twins before they are filtered, so the blacklist sees e621's
   * tags. e621 is asked in its own lane and waited for only `BRIDGE_WAIT_MS`: a slow or failing e621 never
   * holds an Inkbunny feed back; a match that comes late joins the posts already shown (`adopt`).
   */
  private async bridged(fresh: Post[], signal: AbortSignal): Promise<Post[]> {
    const bridge = this.opts.bridge;
    if (!bridge || fresh.length === 0 || signal.aborted) return fresh;
    const r = await within(bridge(fresh, signal), BRIDGE_WAIT_MS, (m) => !signal.aborted && this.adopt(m));
    if (r.late || !r.value || signal.aborted) return fresh;
    return this.keepBridged(bridgePosts(fresh, r.value, e621User()));
  }

  /** Bridged posts are what the comic page and the viewer find when they open the submission. */
  private keepBridged(posts: Post[]): Post[] {
    for (const p of posts) if (p.ib?.e6Id && !this.reused.has(p.ib.sub)) rememberSubmission(p, this.epoch);
    return posts;
  }

  /** Matches that came after the posts were shown: they join the posts, and a blacklisted one goes (as `setRules` does). */
  private adopt(matches: ReadonlyMap<PostId, Post>) {
    if (matches.size === 0) return;
    const joined = this.keepBridged(bridgePosts(this.posts, matches, e621User()));
    // e621 may rate it stricter than Inkbunny did: your ratings apply again
    const hidden = joined.filter((p) => blacklistedBy(this.rules, p, this.opts.ctx));
    const rated = joined.filter((p) => !hidden.includes(p) && !this.opts.ratings[p.rating]);
    const kept = joined.filter((p) => !hidden.includes(p) && !rated.includes(p));
    this.stats.blacklisted += hidden.length;
    this.stats.rated = (this.stats.rated ?? 0) + rated.length;
    this.posts = kept;
    this.onChange();
  }

  private async search(call: IbCallOpts): Promise<SearchReply> {
    if (this.rid) return this.call<SearchReply & Record<string, unknown>>("search", { rid: this.rid, page: String(this.page), submissions_per_page: String(PAGE_SIZE) }, call);
    const fields = await this.fields(call);
    if (!fields) return { submissions: [] };
    const r = await this.call<SearchReply & Record<string, unknown>>("search", { ...fields, get_rid: "yes", page: String(this.page), submissions_per_page: String(PAGE_SIZE) }, call);
    this.rid = typeof r.rid === "string" && /^\w{1,64}$/.test(r.rid) ? r.rid : null;
    const all = Number(r.results_count_all);
    if (r.results_count_all !== undefined && Number.isInteger(all) && all >= 0) this.total = all;
    return r;
  }

  /**
   * The inbox: each id's time from the search page (`api_submissions` carries none), and the feed's newest.
   * A submission whose time is missing or isn't one is measured by when it was posted (PLAN P7's fallback).
   */
  private noteTimes(found: SearchReply): Map<string, string | null> {
    const times = new Map<string, string | null>();
    for (const s of found.submissions ?? []) {
      const at = normTime(s.unread_datetime);
      times.set(String(s.submission_id), at);
      if (this.cutoff === null || at === null || at <= this.cutoff) this.inboxTop = laterTime(this.inboxTop, at);
    }
    return times;
  }

  /**
   * "Anything newer in the inbox than what's loaded?" (the new-posts pill, and the check before marking
   * seen): one search for the first page, counting the posts above `inboxTop`. `more`: all of them were newer,
   * so there may be more past the page.
   */
  async countNewer(limit = PAGE_SIZE): Promise<{ count: number; more: boolean }> {
    const top = this.inboxTop;
    if (!this.opts.inbox || top === null) return { count: 0, more: false };
    const fields = await this.fields({ lane: "bg", signal: this.abort.signal, epoch: this.epoch });
    if (!fields) return { count: 0, more: false };
    const r = await this.call<SearchReply & Record<string, unknown>>(
      "search",
      { ...fields, page: "1", submissions_per_page: String(limit) },
      { lane: "bg", signal: this.abort.signal, epoch: this.epoch },
    );
    const rows = r.submissions ?? [];
    const count = rows.filter((s) => {
      const at = normTime(s.unread_datetime);
      return at !== null && at > top;
    }).length;
    return { count, more: rows.length >= limit && count === rows.length };
  }

  /** One `api_submissions` call for up to 100 ids, in the search's order. */
  private async details(ids: string[], call: IbCallOpts, times: Map<string, string | null> | null = null): Promise<Post[]> {
    // Submissions kept a moment ago aren't asked for again. Not for the inbox (it stamps its own times on the post) and not
    // when favorited posts are hidden (a kept `favorite` may be minutes old): those ask, as before.
    const have = new Map<string, Post>();
    if (!times && !this.opts.hideFaved) {
      for (const id of ids) {
        const p = freshSubmission(Number(id), this.epoch);
        if (p) {
          have.set(id, p);
          this.reused.add(p.ib?.sub ?? 0);
        }
      }
    }
    const ask = ids.filter((id) => !have.has(id));
    if (ask.length === 0) return ids.map((id) => have.get(id)!);
    const got = new Map((await this.askDetails(ask, call, times)).map((p) => [String(p.ib?.sub), p]));
    return ids.flatMap((id) => {
      const p = have.get(id) ?? got.get(id);
      return p ? [p] : [];
    });
  }

  private async askDetails(ids: string[], call: IbCallOpts, times: Map<string, string | null> | null): Promise<Post[]> {
    const r = await this.call<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
      "submissions",
      { submission_ids: ids.join(","), show_description: "no", show_writing: "no", show_pools: "no" },
      call,
    );
    const byId = new Map((r.submissions ?? []).map((s) => [String(s.submission_id), s]));
    // one odd submission is dropped on its own, never the page of 100 with it; it counts as seen, so a
    // search again after an expiry doesn't ask for it again (S1d round 3, #4)
    return ids.flatMap((id) => {
      const s = byId.get(id);
      let post: Post | null = null;
      try {
        post = s ? adaptSubmission(s) : null;
      } catch {
        post = null;
      }
      if (!post) this.seen.add(ibKey(Number(id), 0));
      else {
        if (times) {
          const created = post.ib?.created ?? null;
          post.ib = { ...post.ib!, inbox: times.get(id) ?? normTime(created) ?? LONG_AGO, ...(isUpdated(created, post.ib?.updated) ? { again: true } : {}) };
        }
        // the comic page and the viewer open it without asking again
        rememberSubmission(post, this.epoch);
      }
      return post ? [post] : [];
    });
  }
}
