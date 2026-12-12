import type { Post, Rating } from "@/lib/e621/types";
import { blacklistedBy, type BlacklistRule, type MatchContext } from "@/lib/query/blacklist";
import type { SearchSettings } from "@/lib/settings";
import { getIbFlags } from "@/state/ibFlags";
import { acceptPost, PAGE_SIZE, placeBack, REFILL_THRESHOLD, type Hide, type QueueCause, type QueueStats, type SlideQueue } from "@/lib/slideshow/queue";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { bridgePosts } from "./bridge";
import { BRIDGE_WAIT_MS, e621User, within } from "./bridgeFeed";
import { ibCall, ibEpoch, IbError, ibPausedUntil, isIbAbort, skipIbBackOff, type IbCallOpts, type IbLane } from "./client";
import { isUpdated, LONG_AGO, laterTime, normTime } from "./following";
import { ibKey, submissionOf, type PostId } from "./ids";
import { forget as forgetRemembered, list as remembered, remember } from "./inboxMemory";
import { freshSubmission, rememberSubmission, staleSubmission } from "./submission";
import { admit, ibResumeAt } from "./visit";
import { noteArtistId } from "./artistIds";

// the hour's limit lives in ./visit (O12.4, UX §12); re-exported for the tests and the barrel
export { IB_CAP, resetIbCap } from "./visit";

/** Pages pulled in one refill when the filters eat whole pages. */
const MAX_PAGES_PER_REFILL = 5;
/** Asks again after a lane abort nobody asked for, as `ibSubmission` does (submission.ts), before it is a failure. */
const REASKS = 3;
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
  /**
   * The inbox only: the account whose remembered posts mix back in (`inboxMemory.ts`: Following keeps what the inbox once held,
   * after Inkbunny drops a post that was read on the website). Left out, the feed is the unread inbox alone.
   */
  memory?: string | null;
  /** Whether you watch this artist (`getIbWatches().watching`): false, null while the list isn't known */
  watching?: (artist: string) => boolean | null;
  /** The inbox only: a snoozed artist's post is left out (`state/snoozes.ts`), as it fills and, by `rehide`, once loaded */
  hide?: Hide;
  /** Hide favorited (S2c): a post the account has favorited on Inkbunny (`favorite`) is passed over, as e621's `-fav:you` does */
  hideFaved?: boolean;
  /** Ids a search page lists (100 when left out): a few for a small preview (an "Inkbunny suggests" card) */
  pageSize?: number;
  /** Every call in this lane (else `user` for the first page, `page` after): a preview reads in `bg`, behind what you opened */
  lane?: IbLane;
  /** The first details call's size (`FIRST_BATCH` for the app's feeds, `ibQueue`); left out, a whole page */
  firstBatch?: number;
  /** Pages one refill may pull while the filters eat them (5 when left out): a preview takes one */
  maxPages?: number;
}

/**
 * The first details call of a feed: this many posts, not the search page's 100 (DECISIONS 2026-12-07). The first screen
 * shows sooner (a smaller reply), and the hour's limit (which counts what a feed loads) isn't spent on a whole page the
 * reader may never scroll to: the rest of the page waits (`carry`) and is asked for as the reader nears it.
 */
export const FIRST_BATCH = 30;
/** A slow call (Inkbunny late or empty, not "slow down") is asked once more, quietly, before the feed says it couldn't reach. */
const SLOW_TRIES = 1;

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
  /** posts only friends can see: not something signing in changes (UX §11) */
  unavailable = 0;
  /**
   * The inbox only: the newest inbox time Inkbunny sent for this feed, before our filters took any (e621's
   * `rawMax`): where the marker moves to, and what "anything newer?" compares with. Null until known.
   */
  inboxTop: string | null = null;
  /** after a re-search: the inbox's newest time before it; later arrivals aren't part of this feed */
  private cutoff: string | null = null;
  /** the inbox with memory: the oldest unread time of the page before (the next window's upper bound, exclusive) */
  private upper: string | null = null;
  /** posts shown only because they are remembered (no longer unread) */
  private fromMemory = new Set<PostId>();
  /** the window's ids that didn't fit one details call, newest first, and their inbox times */
  private carry: string[] = [];
  private carryTimes: Map<string, string | null> | null = null;
  /** every id any unread page of this feed has listed: never a "remembered only" post */
  private unreadIds = new Set<string>();
  /** the ids the window took from the memory (not from the unread search) */
  private memPicked = new Set<string>();
  /** ids a details reply (a non-empty one) didn't have: gone from Inkbunny, as far as that reply says */
  private absent = new Set<string>();
  readonly site = "ib" as const;

  private seen = new Set<PostId>();
  /** accepted posts the hour's limit kept back: the first ones shown when it lifts */
  private held: Post[] = [];
  /** posts a snoozed artist's kept out, and whether each was waiting in `held`: for `restore` */
  private snoozedOut: { post: Post; held: boolean }[] = [];
  /** submissions taken from memory: not kept again (a bridged copy would renew their age) */
  private reused = new Set<number>();
  /** the search has no more pages (`exhausted` is also the limit's); with the inbox's memory the feed is over once `carry` is taken too */
  private pagesDone = false;
  private rid: string | null = null;
  private page = 1;
  private inflight: Promise<void> | null = null;
  /** lane aborts nobody asked for, in a row (a refill that gets through starts it over) */
  private reasks = 0;
  /** slow calls asked again, in a row */
  private slowTries = 0;
  /**
   * The furthest post a screen has had in view (`reached`: FeedView's furthest card or tile on screen, the player's slide). A late
   * match leaves it and those before it. Not `ensure`'s index: that reaches ahead (FeedView asks from the last post once the end
   * is in reach, at once for a first batch in the grid), and would have spared posts nobody had seen.
   */
  private mark = -1;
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

  /** Ids a search page lists. */
  private get pageSize(): number {
    return this.opts.pageSize ?? PAGE_SIZE;
  }

  /** One details call's worth: a feed's first is smaller (`FIRST_BATCH`), so its first screen comes sooner and costs less. */
  private batchSize(): number {
    return this.posts.length === 0 && this.held.length === 0 ? Math.min(this.opts.firstBatch ?? this.pageSize, this.pageSize) : this.pageSize;
  }

  reached(index: number) {
    this.mark = Math.max(this.mark, index);
  }

  ensure(index: number): Promise<void> {
    if (this.exhausted || this.error) return Promise.resolve();
    if (this.posts.length - 1 - index > REFILL_THRESHOLD) return Promise.resolve();
    // Silent on purpose: a queue of an account that has left is replaced, not mended. The registry drops it on every account
    // change (`dropWhere` always bumps `generation`), so the screen asks a new queue. An error here would have a Retry that
    // fails the same way again.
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
    if (this.cause === "cap") this.exhausted = this.pagesDone && this.held.length === 0 && this.carry.length === 0;
    this.error = null;
    this.cause = null;
    this.resumeAt = null;
    this.slowTries = 0;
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
    this.landing = null;
    this.late = [];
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
    // hidden is Inkbunny's own filter for the viewer: a member's settings (counted with the ratings, "left out by your
    // ratings"), a guest's defaults (counted as needing a sign-in). Not unavailable: that count says "only friends can see".
    if (post.ib?.blocked === "hidden") {
      this.seen.add(post.id);
      if (getIbFlags().store.get().user === null) this.stats.hidden++;
      else this.stats.rated = (this.stats.rated ?? 0) + 1;
      return false;
    }
    // friends-only posts aren't "need you signed in": signing in wouldn't show them
    if (!post.files.original.url && post.ib?.blocked && post.ib.blocked !== "guest") {
      this.seen.add(post.id);
      this.unavailable++;
      return false;
    }
    return acceptPost(post, { seen: this.seen, media: this.opts.media, rules: this.rules, ctx: this.opts.ctx ?? {}, stats: this.stats, skip: this.opts.hide, onSkipped: (p) => this.snoozedOut.push({ post: p, held: false }) });
  }

  /** An artist was snoozed since these loaded: their posts go in place, with what the hour's limit holds back (as `setRules` does). */
  rehide() {
    const hide = this.opts.hide;
    if (!hide) return;
    const gone = this.posts.filter((p) => hide(p));
    const goneHeld = this.held.filter((p) => hide(p));
    if (gone.length + goneHeld.length === 0) return;
    this.snoozedOut.push(...gone.map((post) => ({ post, held: false })), ...goneHeld.map((post) => ({ post, held: true })));
    this.stats.snoozed = (this.stats.snoozed ?? 0) + gone.length + goneHeld.length;
    const reached = this.posts[this.mark];
    this.posts = this.posts.filter((p) => !gone.includes(p));
    this.held = this.held.filter((p) => !goneHeld.includes(p));
    this.followMark(reached);
    this.onChange();
  }

  /**
   * `mark` is an index, so it follows the post the reader reached when posts leave or join above it: a late e621 match must not take
   * out a card in view (`adopt`). A reached post that left is stood for by the last one before it that is still here.
   */
  private followMark(reached: Post | undefined) {
    if (reached === undefined) return;
    const at = this.posts.findIndex((p) => p.id === reached.id);
    const time = reached.ib?.inbox ?? "";
    this.mark = at >= 0 ? at : this.posts.filter((p) => (p.ib?.inbox ?? "") >= time).length - 1;
  }

  /** A snooze ended: what it kept out goes back by its inbox time (newest first), with what was waiting on the hour's limit. */
  restore(): Post[] {
    const hide = this.opts.hide;
    if (this.snoozedOut.length === 0) return [];
    const still: typeof this.snoozedOut = [];
    const back: Post[] = [];
    const backHeld: Post[] = [];
    for (const o of this.snoozedOut) {
      if (hide?.(o.post)) still.push(o);
      else if (blacklistedBy(this.rules, o.post, this.opts.ctx)) this.stats.blacklisted++;
      else (o.held ? backHeld : back).push(o.post);
    }
    if (still.length === this.snoozedOut.length) return [];
    this.stats.snoozed = Math.max(0, (this.stats.snoozed ?? 0) - (this.snoozedOut.length - still.length));
    this.snoozedOut = still;
    const rank = (p: Post) => p.ib?.inbox ?? "";
    const reached = this.posts[this.mark];
    this.posts = placeBack(this.posts, back, rank);
    this.held = placeBack(this.held, backHeld, rank);
    this.followMark(reached);
    this.onChange();
    return back;
  }

  private async refill(): Promise<void> {
    const signal = this.abort.signal;
    this.loading = true;
    this.onChange();
    let researched = false;
    let again = false;
    // pages after a re-search that were all shown already: they cost a search each, not a details call
    let skipped = 0;
    try {
      for (let i = 0; i < (this.opts.maxPages ?? MAX_PAGES_PER_REFILL) && !this.exhausted; ) {
        if (this.held.length > 0) {
          // what the limit held back comes first
          const take = this.budget(this.held);
          this.posts.push(...take);
          if (this.held.length === 0 && this.pagesDone && this.carry.length === 0) this.exhausted = true;
          if (this.held.length > 0 || take.length > 0) break;
          continue;
        }
        const lane: IbLane = this.opts.lane ?? (this.posts.length === 0 ? "user" : "page");
        const call: IbCallOpts = { lane, signal, epoch: this.epoch };
        // the rest of a window that was too big for one go (the inbox with memory) is taken before another search
        const carrying = this.carry.length > 0;
        let ids: string[] = [];
        let times: Map<string, string | null> | null = carrying ? this.carryTimes : null;
        let order: string[] = this.carry;
        let last = false;
        let win: ReturnType<IbQueue["window"]> = null;
        if (!carrying) {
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
              this.upper = null;
              this.pagesDone = false;
              continue;
            }
            throw e;
          }
          if (signal.aborted) return;
          ids = (found.submissions ?? []).map((s) => String(s.submission_id)).filter((s) => /^[1-9]\d{0,9}$/.test(s));
          const pages = Number(found.pages_count ?? 0);
          times = this.opts.inbox ? this.noteTimes(found) : null;
          const unseen = ids
            .filter((id) => !this.seen.has(ibKey(Number(id), 0)) && !(this.cutoff !== null && (times?.get(id) ?? "") > this.cutoff))
            .slice(0, PAGE_SIZE);
          last = ids.length === 0 || !Number.isFinite(pages) || this.page + 1 > pages;
          win = times ? this.window(ids, times, last) : null;
          order = win ? this.mix(unseen, win.ids, times!, win.hi) : unseen;
        }
        // one details call's worth at a time; what is left waits for the next turn
        const size = this.batchSize();
        const batch = order.slice(0, size);
        const rest = order.slice(size);
        const got = batch.length ? await this.detailsAll(batch, call, times) : [];
        const back = this.keepRemembered(got, batch, times);
        const fresh = await this.bridged(back, signal);
        // the page counts as read only once its posts are in hand: a failed or cancelled details call
        // asks for the same page again (S1d round 1, #1)
        if (signal.aborted) return;
        if (!carrying) {
          if (win) this.upper = win.next ?? this.upper;
          this.page++;
          if (last) this.pagesDone = true;
          for (const id of ids) {
            this.unreadIds.add(id);
            // unread after all: no longer only a remembered post
            this.fromMemory.delete(ibKey(Number(id), 0));
          }
        }
        this.carry = rest;
        this.carryTimes = rest.length && times ? times : null;
        this.exhausted = this.pagesDone && rest.length === 0;
        // the hour's limit (never the inbox's): what doesn't fit waits in `held`, and stops the feed
        const take = this.budget(fresh.filter((p) => this.accept(p)));
        this.posts.push(...take);
        this.land(signal);
        // the limit stopped the feed: no more pages until it lifts
        if (this.held.length > 0) break;
        if (take.length > 0) break;
        if (researched && !carrying && ids.length > 0 && order.length === 0 && skipped < MAX_SKIPPED) skipped++;
        else i++;
      }
      this.reasks = 0;
      this.slowTries = 0;
    } catch (e) {
      if (!signal.aborted) {
        if (isIbAbort(e)) {
          // an abort nobody here asked for. The account changed: this queue is being replaced (the registry drops it), say nothing.
          // Otherwise the lane dropped the call: ask again, as `ibSubmission` does, and only a third in a row is a failure
          if (this.epoch === ibEpoch()) {
            if (this.reasks < REASKS) {
              this.reasks++;
              again = true;
            } else this.fail(new IbError("Couldn't reach Inkbunny", "unreachable"));
          }
        } else if (e instanceof IbError && e.slow && this.slowTries < SLOW_TRIES) {
          // Inkbunny was slow or answered empty: once more, quietly, before the screen says so
          this.slowTries++;
          again = true;
        } else this.fail(e);
      }
    } finally {
      this.land(signal);
      if (!signal.aborted) {
        this.loading = false;
        this.onChange();
      }
    }
    if (again && !signal.aborted) return this.refill();
  }

  /** Stop the feed on this failure, in the lane's own words (anything else is "Something went wrong"). */
  private fail(e: unknown) {
    // only the lane's own words reach a screen
    this.error = e instanceof IbError && e.kind !== "rid" ? e.message : "Something went wrong";
    this.cause = e instanceof IbError && e.kind !== "rid" ? e.kind : "bug";
    this.resumeAt = this.cause === "busy" ? ibPausedUntil() : null;
    this.onChange();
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
    // a match that comes after the cap waits until the page's posts are pushed (`land`): adopted sooner it would be
    // applied to posts that are not there yet, and lost
    this.landing = signal;
    const r = await within(bridge(fresh, signal), BRIDGE_WAIT_MS, (m) => {
      if (signal.aborted) return;
      if (this.landing === signal) this.late.push(m);
      else this.adopt(m);
    });
    if (r.late || !r.value || signal.aborted) return fresh;
    return this.keepBridged(bridgePosts(fresh, r.value, e621User()));
  }

  /** The page being bridged is not pushed yet: late matches wait in `late`. */
  private landing: AbortSignal | null = null;
  private late: ReadonlyMap<PostId, Post>[] = [];

  /**
   * The page is pushed (or given up): the matches that came late are applied to the posts as they are now. Only the refill
   * that is bridging (its signal owns `landing`) may do this, and not once it was cancelled: a refill left over from before
   * `cancel()` must not touch the next one's wait.
   */
  private land(signal: AbortSignal) {
    if (this.landing !== signal) return;
    this.landing = null;
    const late = this.late.splice(0);
    if (!signal.aborted) for (const m of late) this.adopt(m);
  }

  /** Bridged posts are what the comic page and the viewer find when they open the submission. */
  private keepBridged(posts: Post[]): Post[] {
    for (const p of posts) if (p.ib?.e6Id && !this.reused.has(p.ib.sub)) rememberSubmission(p, this.epoch);
    return posts;
  }

  /**
   * Matches that came after the posts were shown: they join the posts, and a blacklisted one goes (as `setRules` does), but only
   * past where the reader is (`mark`, the furthest post they have had on screen): a card in view never vanishes, and the player's
   * place never shifts (P3). Those the reader has reached stay, with e621's tags and "Also on e621".
   */
  private adopt(matches: ReadonlyMap<PostId, Post>) {
    if (matches.size === 0) return;
    const joined = this.keepBridged(bridgePosts(this.posts, matches, e621User()));
    const reached = this.mark;
    // e621 may rate it stricter than Inkbunny did: your ratings apply again
    const hidden = joined.filter((p, i) => i > reached && blacklistedBy(this.rules, p, this.opts.ctx));
    const rated = joined.filter((p, i) => i > reached && !hidden.includes(p) && !this.opts.ratings[p.rating]);
    const kept = joined.filter((p) => !hidden.includes(p) && !rated.includes(p));
    this.stats.blacklisted += hidden.length;
    this.stats.rated = (this.stats.rated ?? 0) + rated.length;
    this.posts = kept;
    this.onChange();
  }

  private async search(call: IbCallOpts): Promise<SearchReply> {
    if (this.rid) return this.call<SearchReply & Record<string, unknown>>("search", { rid: this.rid, page: String(this.page), submissions_per_page: String(this.pageSize) }, call);
    const fields = await this.fields(call);
    if (!fields) return { submissions: [] };
    const r = await this.call<SearchReply & Record<string, unknown>>("search", { ...fields, get_rid: "yes", page: String(this.page), submissions_per_page: String(this.pageSize) }, call);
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
   * The remembered posts that belong to this unread page (the inbox with memory, `inboxMemory.ts`): those whose inbox time falls in
   * the page's window. Page 1 has no upper bound; a later page's is the page before's oldest unread time (exclusive); the lower
   * bound is this page's oldest unread time (inclusive), and none once the search is over, so what is left comes in. Posts already
   * unread on this page, shown, or newer than the cutoff stay out. `next` is the upper bound for the page after.
   */
  private window(ids: string[], times: Map<string, string | null>, last: boolean): { ids: string[]; hi: string | null; next: string | null } | null {
    const user = this.opts.memory;
    if (!user) return null;
    let oldest: string | null = null;
    for (const id of ids) {
      const at = times.get(id) ?? null;
      if (at !== null && (oldest === null || at < oldest)) oldest = at;
    }
    // a page with no time we can read gives the window no floor: it opens when the search is over
    if (!last && oldest === null) return { ids: [], hi: this.upper, next: null };
    const hi = this.upper;
    const here = new Set(ids);
    const mine = remembered(user).filter(
      ([id, at]) =>
        (hi === null || at < hi) &&
        (last || at >= oldest!) &&
        !here.has(id) &&
        !this.unreadIds.has(id) &&
        !this.seen.has(ibKey(Number(id), 0)) &&
        !(this.cutoff !== null && at > this.cutoff),
    );
    for (const [id, at] of mine) {
      times.set(id, at);
      this.memPicked.add(id);
    }
    return { ids: mine.map(([id]) => id), hi, next: last ? null : oldest };
  }

  /** The page's unread ids and its remembered ones, newest inbox time first (ties: higher id first); the unread keep the search's order. */
  private mix(unread: string[], memory: string[], times: Map<string, string | null>, hi: string | null): string[] {
    if (memory.length === 0) return unread;
    // an unread post whose time can't be read sits where the search put it: after the one before
    let carry = hi ?? "9999-12-31 23:59:59.999999";
    const rows = unread.map((id) => ({ id, at: (carry = times.get(id) ?? carry) }));
    const out: string[] = [];
    let u = 0;
    for (const id of memory) {
      const at = times.get(id)!;
      while (u < rows.length && (rows[u].at > at || (rows[u].at === at && Number(rows[u].id) > Number(id)))) out.push(rows[u++].id);
      out.push(id);
    }
    while (u < rows.length) out.push(rows[u++].id);
    return out;
  }

  /**
   * What came back for a batch: the unread posts are remembered (their id and inbox time); a remembered id that a non-empty
   * `api_submissions` reply lacks (deleted, or friends-only now) is forgotten; one by an artist you don't watch (the list is
   * known and not empty) is hidden, never forgotten. Remembered posts that stay also move `inboxTop`, so marking seen covers them.
   */
  private keepRemembered(got: Post[], batch: string[], times: Map<string, string | null> | null): Post[] {
    const user = this.opts.memory;
    if (!user || !times) return got;
    const mem = new Set(batch.filter((id) => this.memPicked.has(id)));
    const out: Post[] = [];
    const add: [string, string | null][] = [];
    for (const p of got) {
      const sub = String(submissionOf(p.id));
      if (!mem.has(sub)) {
        out.push(p);
        add.push([sub, times.get(sub) ?? null]);
        continue;
      }
      if (this.opts.watching?.(p.uploader_name ?? "") === false) continue;
      this.fromMemory.add(p.id);
      this.inboxTop = laterTime(this.inboxTop, p.ib?.inbox ?? null);
      out.push(p);
    }
    remember(user, add);
    const gone = [...mem].filter((id) => this.absent.has(id));
    if (gone.length) forgetRemembered(user, gone);
    for (const id of mem) this.memPicked.delete(id);
    return out;
  }

  /** how many shown posts are only here because they are remembered (the screens ask for the watch list when there are some) */
  get memoryCount(): number {
    return this.fromMemory.size;
  }

  /** The watch list came in after the posts did: remembered posts of an artist you don't watch leave the list (the memory keeps them). */
  pruneUnwatched() {
    const watching = this.opts.watching;
    if (!this.opts.memory || !watching || this.fromMemory.size === 0) return;
    const gone = this.posts.filter((p) => this.fromMemory.has(p.id) && watching(p.uploader_name ?? "") === false);
    if (gone.length === 0) return;
    this.posts = this.posts.filter((p) => !gone.includes(p));
    for (const p of gone) this.fromMemory.delete(p.id);
    this.onChange();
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

  /** `details` in calls of at most 100 ids (a window with remembered posts can hold more), in order. */
  private async detailsAll(ids: string[], call: IbCallOpts, times: Map<string, string | null> | null): Promise<Post[]> {
    const out: Post[] = [];
    this.absent = new Set();
    for (let i = 0; i < ids.length; i += PAGE_SIZE) out.push(...(await this.details(ids.slice(i, i + PAGE_SIZE), call, times)));
    return out;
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
    for (const s of r.submissions ?? []) noteArtistId(s.username, s.user_id);
    // only a reply that has something says an id is gone; an empty one (or a parse failure below) says nothing
    if (byId.size > 0) for (const id of ids) if (!byId.has(id)) this.absent.add(id);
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
