import type { Post } from "@/lib/e621/types";
import type { BlacklistRule } from "@/lib/query/blacklist";
import { REFILL_THRESHOLD, type QueueCause, type QueueStats, type SlideQueue } from "@/lib/slideshow/queue";
import { e621User } from "./bridgeFeed";
import { cleanMd5, submissionHashes } from "./hashes";
import { ibKey, siteOf, type E6Id, type PostId, type Site } from "./ids";
import { citedSubmissions, e621Copies, isCopyOf, isTwin, ShownMd5s } from "./twins";

/**
 * `MergedQueue`: Both's feed (docs/inkbunny/PLAN.md P8, UX §10, ENGINEERING §10). Two children, each yielding
 * posts sorted by a key, newest first; the merge emits the largest head, and only when every live child has a
 * loaded head (the lemma: nothing emitted can be out-ranked by a post that comes later). Cross-posted twins are
 * dropped by P9's rule at the moment they would be emitted. One child failing is not the feed failing: the other's
 * posts go on, and `failures` says what happened to the first (the screen's one row). Nothing is ever slotted into
 * what was emitted: a restart (`retry`) is a new feed.
 */

/** One side of the merge. `key` orders its posts (larger comes first); each child's own order must not rise. */
export interface MergeChild {
  site: Site;
  queue: SlideQueue;
  key(post: Post): string;
  /**
   * How long the feed's first paint waits for this child (ms). Past it the child is **late**: left out of this
   * merge (its posts would belong above ones already shown), and offered behind the new-posts pill when it arrives (UX §10).
   */
  firstWaitMs?: number;
  /**
   * The part of the order a copy must share to stand in for its twin (Following's New or not): a cross-post is dropped for a copy
   * the merge will reach only when both fall in the same part, so a New post is never dropped for a copy among the seen ones. One part when left out.
   */
  bucket?(post: Post): string;
}

/** Why a site stopped giving posts (UX §10's row): its own cause and words. */
export interface SiteFailure {
  site: Site;
  cause: QueueCause;
  message: string;
  /** the hour's limit ("cap") or Inkbunny's back-off ("busy"): when it is over */
  resumeAt?: number | null;
}

/** A child left out of this merge for being slow: `ready` once its first page has come in. */
export interface LateSite {
  site: Site;
  ready: boolean;
}

/** Larger sorts first. A post with no usable time sorts last. */
export const NO_KEY = "";

/** A side with nothing to give from the start (e621 when you follow no one): done, no error. */
export function emptyQueue(): SlideQueue {
  return { ...failedQueue("", "unreachable"), exhausted: true, error: null, cause: null, query: "empty" };
}

/** A side that could not even start (e621's marker never came): a child that is failed from the first moment. */
export function failedQueue(message: string, cause: QueueCause = "unreachable"): SlideQueue {
  return {
    posts: [],
    exhausted: false,
    loading: false,
    error: message,
    cause,
    stats: { hidden: 0, blacklisted: 0 },
    query: "failed",
    ensure: () => Promise.resolve(),
    remove() {},
    patch() {},
    retry() {},
    setRules() {},
  };
}

interface Lane {
  child: MergeChild;
  /** posts this lane has taken from its queue, emitted or dropped as a twin (a prefix of the queue's list, whatever is removed from it) */
  taken: Set<PostId>;
  /** the first index in the child's list that may be untaken: realigned on every read */
  at: number;
  dead: SiteFailure | null;
  late: boolean;
}

export interface MergedOpts {
  /** the screen's change callback (the registry's version bump) */
  onChange?: () => void;
  /** Retry: start the Both feed over (the registry drops this feed so the screen asks again) */
  restart?: () => void;
}

/** Waits for `p`, or `ms`, whichever is first; the timer never outlives it. */
async function within(p: Promise<void>, ms: number | undefined): Promise<void> {
  if (ms === undefined) return p;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([p, new Promise<void>((r) => (timer = setTimeout(r, ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

export class MergedQueue implements SlideQueue {
  posts: Post[] = [];
  loading = false;
  readonly seeded = false;
  /** Twin posts dropped (P9), for tests and the footnote */
  dropped = 0;

  private lanes: Lane[] = [];
  private inflight: Promise<void> | null = null;
  /** bumps on cancel/dispose: a fill that started before it leaves the queue alone */
  private run = 0;
  private first = true;
  /** where `emit` puts a post when a snooze's posts come back among the emitted ones */
  private insertAt: number | null = null;
  private shown = new ShownMd5s();
  /**
   * File hashes (every page's) and submission numbers of the Inkbunny posts emitted → the post: an e621 post that arrives later with
   * the same bytes, or a source linking to it, is its copy (turn-taking orders can bring it pages after). Single- and multi-page alike.
   */
  private readonly ibShown = new Map<string, PostId>();
  private readonly ibShownSubs = new Map<number, PostId>();
  /** an emitted single-page Inkbunny post → the e621 copy dropped for it, when the bridge didn't name one: its heart is shared */
  private readonly e6Dropped = new Map<PostId, Post>();
  /** the e621 post that holds a dropped Inkbunny post's file → that Inkbunny post (the survivor's "Also on Inkbunny") */
  private readonly twinsOf = new Map<E6Id, PostId>();
  /** each emitted post's id → the child's own post it was made from (a child's change is seen by comparing with it) */
  private readonly origin = new Map<PostId, Post>();
  private readonly onChange: () => void;
  private readonly restart: () => void;

  constructor(
    readonly query: string,
    children: (onChildChange: () => void) => MergeChild[],
    opts: MergedOpts = {},
  ) {
    this.onChange = opts.onChange ?? (() => {});
    this.restart = opts.restart ?? (() => {});
    this.lanes = children(() => {
      // a child may announce itself (a seeded first page) while the children are still being made
      if (this.lanes.length === 0) return;
      this.sync();
      this.onChange();
    }).map((child) => ({ child, taken: new Set(), at: 0, dead: null, late: false }));
  }

  /** The children, for the screens that read one side (the e621 child's `rawMax` and mark query, Following) */
  child(site: Site): SlideQueue | undefined {
    return this.lanes.find((l) => l.child.site === site)?.child.queue;
  }

  get exhausted(): boolean {
    this.note();
    return this.lanes.every((l) => l.late || (this.head(l) === null && (l.dead !== null || l.child.queue.exhausted)));
  }

  /** the whole feed failed: every child did (one failing is a `failure`, shown as a row, not an error) */
  get error(): string | null {
    return this.deadWithNothing()?.message ?? null;
  }
  get cause(): QueueCause | null {
    return this.deadWithNothing()?.cause ?? null;
  }
  /**
   * A failed side with nothing to show from the other either (it is done too, or failed too): the feed is an error, never an empty
   * feed that reads "no favorites" (a failed side hides what it holds). While the other side is still loading it is not an error yet.
   */
  private deadWithNothing(): SiteFailure | null {
    this.note();
    if (this.posts.length > 0) return null;
    const dead = this.lanes.find((l) => l.dead !== null);
    if (!dead) return null;
    const rest = this.lanes.every((l) => l.dead !== null || (!l.late && this.head(l) === null && l.child.queue.exhausted));
    return rest ? dead.dead : null;
  }

  /** What stopped giving posts, in child order: a failed child, or Inkbunny's per-visit cap */
  get failures(): SiteFailure[] {
    this.note();
    const out: SiteFailure[] = [];
    for (const l of this.lanes) {
      const q = l.child.queue;
      if (l.dead) out.push(l.dead);
      else if (q.exhausted && q.cause === "cap") out.push({ site: l.child.site, cause: "cap", message: "", resumeAt: q.resumeAt ?? null });
    }
    return out;
  }

  /** Children left out for being slow on the first paint; `ready` when theirs came in (the screen offers them behind the pill) */
  get late(): LateSite[] {
    this.note();
    // a late child that came in empty has nothing to offer: it is not listed (no pill for nothing)
    return this.lanes
      .filter((l) => l.late && l.dead === null && !(l.child.queue.exhausted && l.child.queue.posts.length === 0))
      .map((l) => ({ site: l.child.site, ready: l.child.queue.posts.length > 0 }));
  }

  /** the e621 child's highest id before filtering: Following's "everything is loaded" and its mark query (P8) */
  get rawMax(): number {
    return this.child("e6")?.rawMax ?? 0;
  }

  /** Posts newer than the feed's top, on either side (the new-posts pill): the children's own counts, added. A side that can't be asked counts none. */
  async countNewer(limit?: number): Promise<{ count: number; more: boolean }> {
    const asked = await Promise.all(
      this.lanes.map((l) => (l.dead === null && l.child.queue.countNewer ? l.child.queue.countNewer(limit).catch(() => null) : null)),
    );
    const got = asked.filter((r) => r !== null);
    return { count: got.reduce((n, r) => n + r.count, 0), more: got.some((r) => r.more) };
  }

  get stats(): QueueStats {
    const s: QueueStats = { hidden: 0, blacklisted: 0, rated: 0, snoozed: 0 };
    for (const l of this.lanes) {
      s.hidden += l.child.queue.stats.hidden;
      s.blacklisted += l.child.queue.stats.blacklisted;
      s.rated = (s.rated ?? 0) + (l.child.queue.stats.rated ?? 0);
      s.snoozed = (s.snoozed ?? 0) + (l.child.queue.stats.snoozed ?? 0);
    }
    return s;
  }

  ensure(index: number): Promise<void> {
    if (this.exhausted || this.error !== null) return Promise.resolve();
    if (this.posts.length - 1 - index > REFILL_THRESHOLD) return Promise.resolve();
    if (!this.inflight) {
      const p: Promise<void> = this.fill(index).finally(() => {
        if (this.inflight === p) this.inflight = null;
      });
      this.inflight = p;
    }
    return this.inflight;
  }

  /** The reader's place, told to each child as its own: the child's last post shown at or above `index` (P3's late match). */
  reached(index: number) {
    for (const l of this.lanes) {
      const q = l.child.queue;
      if (!q.reached) continue;
      for (let i = Math.min(index, this.posts.length - 1); i >= 0; i--) {
        const id = this.posts[i].id;
        if (this.lane(id) !== l) continue;
        const at = q.posts.findIndex((p) => p.id === id);
        if (at < 0) continue;
        q.reached(at);
        break;
      }
    }
  }

  remove(id: PostId) {
    this.lane(id)?.child.queue.remove(id);
  }

  patch(id: PostId, patch: Partial<Post>) {
    this.lane(id)?.child.queue.patch(id, patch);
  }

  /** Retry is a restart: a child coming back late would slot posts into what is being read (principle 2). */
  retry() {
    this.restart();
  }

  /**
   * The hour's limit has lifted on `site`: that child goes on in place (its own retry), and the posts already emitted stay exactly
   * where they are (principle 2: nothing moves under what is read); its new posts continue after them.
   */
  lift(site: Site) {
    const l = this.lanes.find((x) => x.child.site === site);
    if (!l || l.dead || l.child.queue.cause !== "cap") return;
    l.child.queue.retry?.();
    this.onChange();
    void this.ensure(this.posts.length - 1);
  }

  cancel() {
    this.run++;
    this.inflight = null;
    // the first paint's patience belongs to the first fill that shows something
    if (this.posts.length === 0) this.first = true;
    for (const l of this.lanes) l.child.queue.cancel?.();
    if (this.loading) {
      this.loading = false;
      this.onChange();
    }
  }

  dispose() {
    this.run++;
    this.inflight = null;
    for (const l of this.lanes) l.child.queue.dispose?.();
  }

  setRules(rules: BlacklistRule[]) {
    for (const l of this.lanes) l.child.queue.setRules(rules);
    this.sync();
    this.onChange();
  }

  /** An artist was snoozed: each side drops their loaded posts in place, as for a blacklist line. */
  rehide() {
    for (const l of this.lanes) l.child.queue.rehide?.();
    this.sync();
    this.onChange();
  }

  /**
   * A snooze ended: each side puts its posts back, and those that belong among what was emitted already go in there, by the merge's
   * own order (a post below the last one emitted is left to the merge, which reaches it in turn). Nothing is asked of either site.
   */
  restore(): Post[] {
    const back: { lane: Lane; post: Post }[] = [];
    for (const l of this.lanes) {
      const ps = l.child.queue.restore?.() ?? [];
      for (const post of ps) back.push({ lane: l, post });
      // the lane looks again from the lowest post that came back: a head the merge had passed (below a twin it dropped) is reached again
      const list = l.child.queue.posts;
      const at = list.findIndex((p) => ps.some((r) => r.id === p.id));
      if (at >= 0) l.at = Math.min(l.at, at);
    }
    const keyOf = (p: Post) => this.lane(p.id)?.child.key(p) ?? NO_KEY;
    back.sort((a, b) => (a.lane.child.key(a.post) < b.lane.child.key(b.post) ? 1 : -1));
    for (const { lane, post } of back) {
      const k = lane.child.key(post);
      const at = this.posts.findIndex((q) => keyOf(q) < k);
      // below everything emitted: the pump reaches it in its turn
      if (at < 0) continue;
      this.insertAt = at;
      lane.taken.add(post.id);
      this.take(lane, post);
      this.insertAt = null;
    }
    this.sync();
    this.onChange();
    return this.posts;
  }

  /** The Inkbunny post that was dropped for this e621 post (P9), if any: its twin, for "Also on Inkbunny" */
  twinOf(id: E6Id): Post | undefined {
    const t = this.twinsOf.get(id);
    return t === undefined ? undefined : this.child("ib")?.posts.find((p) => p.id === t);
  }

  // ---- the merge -----------------------------------------------------------------------------------------

  private lane(id: PostId): Lane | undefined {
    const site = siteOf(id);
    return this.lanes.find((l) => l.child.site === site);
  }

  /** The child's next post this lane hasn't taken (the list can change under it: a removal, a new rule, a late match). */
  private head(l: Lane): Post | null {
    const ps = l.child.queue.posts;
    let c = Math.min(l.at, ps.length);
    while (c > 0 && !l.taken.has(ps[c - 1].id)) c--;
    while (c < ps.length && l.taken.has(ps[c].id)) c++;
    l.at = c;
    return c < ps.length ? ps[c] : null;
  }

  /** A child that errored is dead for this feed (what it already loaded still goes out). */
  private note() {
    for (const l of this.lanes) {
      const q = l.child.queue;
      if (l.dead || q.error === null) continue;
      l.dead = { site: l.child.site, cause: q.cause ?? "unreachable", message: q.error, ...(q.cause === "busy" ? { resumeAt: q.resumeAt ?? null } : {}) };
    }
  }

  /** A slow child is left out only when something else can fill the feed meanwhile: posts are shown, or another child holds a head. Otherwise we wait for it. */
  private othersCanFill(l: Lane): boolean {
    return this.posts.length > 0 || this.lanes.some((o) => o !== l && !o.late && this.head(o) !== null);
  }

  private live(l: Lane): boolean {
    return l.dead === null && !l.late && !l.child.queue.exhausted;
  }

  /** Emit while every live child has a head. Returns the lanes that must load before the next post can go. */
  private pump(): Lane[] {
    this.note();
    for (;;) {
      let best: { lane: Lane; post: Post; key: string } | null = null;
      const need: Lane[] = [];
      for (const l of this.lanes) {
        // a late child is not part of this merge: its posts would sort above ones already shown
        if (l.late) continue;
        const h = this.head(l);
        if (h === null) {
          if (this.live(l)) need.push(l);
          continue;
        }
        const key = l.child.key(h);
        if (best === null || key > best.key) best = { lane: l, post: h, key };
      }
      // a live child with no head holds the merge: a post it has yet to load might rank first
      if (need.length > 0) return need;
      if (best === null) return [];
      this.take(best.lane, best.post);
    }
  }

  private take(l: Lane, post: Post) {
    l.taken.add(post.id);
    l.at++;
    if (l.child.site === "e6") {
      const md5 = cleanMd5(post.files?.meta?.md5);
      const by = (md5 ? this.ibShown.get(md5) : undefined) ?? citedSubmissions(post).map((s) => this.ibShownSubs.get(s)).find((x) => x !== undefined);
      if (by !== undefined) {
        this.dropped++;
        this.shareHeart(by, post);
        return;
      }
      // a multi-page Inkbunny copy waiting in its child's buffer keeps its pages: this copy goes (owner 2026-12-01, "Pages + source links")
      if (this.multiAhead(post, l)) {
        this.dropped++;
        return;
      }
      // only what is emitted counts as shown: a post the blacklist hid must not make its Inkbunny copy vanish too
      this.shown.add(post);
      this.emit(post);
      return;
    }
    const seen = this.seenWith(this.bucketOf(l, post));
    if (isTwin(post, seen)) {
      this.dropped++;
      for (const e of e621Copies(post, seen)) {
        this.twinsOf.set(e, post.id);
        // the e621 post may have been shown already: it learns of its twin now
        const i = this.posts.findIndex((p) => p.id === e);
        if (i >= 0) this.posts[i] = this.decorate(this.origin.get(e) ?? this.posts[i]);
      }
      return;
    }
    this.emit(post);
  }

  /** An e621 copy was dropped for an emitted single-page Inkbunny post the bridge didn't match: the survivor carries its heart. */
  private shareHeart(ibId: PostId, e6: Post) {
    const i = this.posts.findIndex((p) => p.id === ibId);
    const ib = i >= 0 ? this.origin.get(ibId) : undefined;
    if (!ib || ib.ib?.pageCount !== 1 || ib.ib.e6Id || this.e6Dropped.has(ibId)) return;
    this.e6Dropped.set(ibId, e6);
    this.posts[i] = this.decorate(ib);
  }

  /** A multi-page Inkbunny submission the merge will reach (loaded, not yet taken) that this e621 post is a copy of. */
  private multiAhead(e6: Post, e6Lane: Lane): boolean {
    const l = this.lanes.find((x) => x.child.site === "ib");
    // a late child's posts don't join this feed: nothing of it stands in for a copy
    if (!l || l.late) return false;
    const list = l.child.queue.posts;
    const bucket = this.bucketOf(e6Lane, e6);
    const cited = citedSubmissions(e6);
    this.head(l);
    for (let i = l.at; i < list.length; i++) {
      const p = list[i];
      if ((p.ib?.pageCount ?? 1) > 1 && !l.taken.has(p.id) && this.bucketOf(l, p) === bucket && isCopyOf(e6, p, cited)) return true;
    }
    return false;
  }

  private bucketOf(l: Lane, post: Post): string {
    return l.child.bucket?.(post) ?? "";
  }

  private noteIb(post: Post) {
    if (siteOf(post.id) !== "ib" || !post.ib) return;
    for (const h of submissionHashes(post)) if (!this.ibShown.has(h.toLowerCase())) this.ibShown.set(h.toLowerCase(), post.id);
    if (!this.ibShownSubs.has(post.ib.sub)) this.ibShownSubs.set(post.ib.sub, post.id);
  }

  private emit(post: Post) {
    this.noteIb(post);
    this.origin.set(post.id, post);
    if (this.insertAt === null) this.posts.push(this.decorate(post));
    else this.posts.splice(this.insertAt, 0, this.decorate(post));
  }

  /**
   * A post in Both that is on both sites carries its other site's heart (`both`): one heart favorites both
   * (owner, 2026-11-30). An Inkbunny post whose file e621 holds (S3's bridge), or an e621 post whose Inkbunny copy was dropped here.
   */
  private decorate(post: Post): Post {
    if (siteOf(post.id) === "ib") {
      const e = post.ib?.e6Id;
      const st = post.ib?.e6Stats;
      // a multi-page submission matches e621 per page, and a heart is per submission: only a single page carries the other site's heart
      if (post.ib?.pageCount !== 1) return post;
      if (!e) {
        // its e621 copy (other bytes, by source link) was dropped here: that post's heart
        const was = this.e6Dropped.get(post.id);
        // the dropped post as e621's child holds it now (a heart elsewhere patches it there)
        const d = was && (this.child("e6")?.posts.find((p) => p.id === was.id) ?? was);
        return d ? { ...post, both: { id: d.id, faved: d.stats.is_favorited, favs: d.stats.fav_count } } : post;
      }
      return { ...post, both: { id: e, faved: !!st && st.faved && st.reader === e621User(), favs: st?.favs ?? 0 } };
    }
    const twin = this.twinOf(post.id as E6Id);
    if (!twin?.ib) return post;
    return { ...post, both: { id: ibKey(twin.ib.sub, 0), faved: twin.stats.is_favorited, favs: twin.stats.fav_count } };
  }

  /**
   * The e621 posts this feed has shown, and those it has loaded and will show next (older ones, in the e621
   * child's buffer): an Inkbunny post arriving before its e621 twin is the twin's duplicate too. Both are posts that passed
   * the child's blacklist and media filters.
   */
  private seenWith(bucket: string): { has(md5: string): boolean; get(md5: string): E6Id | undefined; citing(sub: number): E6Id | undefined } {
    const l = this.lanes.find((x) => x.child.site === "e6");
    const by = new Map<string, E6Id>();
    const bySub = new Map<number, E6Id>();
    if (l) {
      // read afresh each time: the child's list is changed in place (a removal, a page), and a stale map would drop a post for a twin that is gone
      const list = l.child.queue.posts;
      this.head(l);
      for (let i = l.at; i < list.length; i++) {
        // a copy the merge reaches in another part of the order (Following's seen ones, for a New post) doesn't stand in for it
        if (this.bucketOf(l, list[i]) !== bucket) continue;
        const md5 = cleanMd5(list[i].files?.meta?.md5);
        if (md5 && !by.has(md5)) by.set(md5, list[i].id as E6Id);
        for (const sub of citedSubmissions(list[i])) if (!bySub.has(sub)) bySub.set(sub, list[i].id as E6Id);
      }
    }
    return {
      has: (md5) => this.shown.has(md5) || by.has(md5.toLowerCase()),
      get: (md5) => this.shown.get(md5) ?? by.get(md5.toLowerCase()),
      citing: (sub) => this.shown.citing(sub) ?? bySub.get(sub),
    };
  }

  private async fill(want: number) {
    const run = this.run;
    this.loading = true;
    this.onChange();
    try {
      for (;;) {
        const need = this.pump();
        if (run !== this.run) return;
        // enough ahead of the reader, or nothing left to wait for
        if (need.length === 0 || this.posts.length - 1 - want > REFILL_THRESHOLD) break;
        const before = need.map((l) => ({ n: l.child.queue.posts.length, done: l.child.queue.exhausted, err: l.child.queue.error }));
        // the first paint waits only so long for a child that has a patience (Inkbunny's, 1.5 s)
        const patience = this.first;
        this.first = false;
        await Promise.all(
          need.map(async (l) => {
            try {
              const asked = l.child.queue.ensure(l.child.queue.posts.length);
              await within(asked, patience ? l.child.firstWaitMs : undefined);
              // patience ran out but nothing else can fill the feed: wait as long as it takes (never an empty, idle feed)
              if (run === this.run && patience && l.child.firstWaitMs !== undefined && this.head(l) === null && this.live(l) && l.child.queue.error === null && !this.othersCanFill(l)) await asked;
            } catch {
              // cancelled or disposed meanwhile (an abort that surfaced as a throw): not this run's failure
              if (run !== this.run) return;
              // a child that throws outside its own error handling is a failed child, not a failed feed
              l.dead ??= { site: l.child.site, cause: "bug", message: "Something went wrong" };
              return;
            }
            if (run === this.run && patience && l.child.firstWaitMs !== undefined && this.head(l) === null && this.live(l) && l.child.queue.error === null && this.othersCanFill(l)) l.late = true;
          }),
        );
        if (run !== this.run) return;
        // no progress (a child cancelled, or its account changed): the next `ensure` asks again
        const moved = need.some((l, i) => l.late || l.dead !== null || l.child.queue.posts.length !== before[i].n || l.child.queue.exhausted !== before[i].done || l.child.queue.error !== before[i].err);
        if (!moved) break;
      }
      // read ahead: a child close to running out asks for its next page now, so the merge doesn't wait for it later
      for (const l of this.lanes) {
        const q = l.child.queue;
        if (this.live(l) && q.posts.length - l.at <= REFILL_THRESHOLD) void Promise.resolve()
          .then(() => q.ensure(q.posts.length))
          .catch(() => {});
      }
    } finally {
      if (run === this.run) {
        this.loading = false;
        this.sync();
        this.onChange();
      }
    }
  }

  /** What was emitted is read again from its child: a heart-less patch, a late e621 match, a removal. */
  private sync() {
    const latest = new Map<PostId, Post>();
    for (const l of this.lanes) for (const p of l.child.queue.posts) latest.set(p.id, p);
    let changed = false;
    let lostE6 = false;
    let lostIb = false;
    const next: Post[] = [];
    for (const p of this.posts) {
      const q = latest.get(p.id);
      if (!q) {
        changed = true;
        if (siteOf(p.id) === "e6") lostE6 = true;
        else lostIb = true;
        this.origin.delete(p.id);
      } else if (q !== this.origin.get(p.id)) {
        changed = true;
        this.origin.set(p.id, q);
        next.push(this.decorate(q));
      } else if (this.twinsOf.has(p.id as E6Id) || this.e6Dropped.has(p.id)) {
        // the survivor's Inkbunny twin may have changed (a heart): its `both` is read again
        const d = this.decorate(q);
        if (d.both?.faved !== p.both?.faved || d.both?.favs !== p.both?.favs) changed = true;
        next.push(d);
      } else next.push(p);
    }
    // an e621 post that left (a media failure, a new rule) no longer stands for its file: its copy isn't dropped for it from now on
    if (lostE6) {
      this.shown = new ShownMd5s();
      for (const p of next) if (siteOf(p.id) === "e6") this.shown.add(this.origin.get(p.id) ?? p);
    }
    // the same for an Inkbunny post that left: its bytes no longer stand for an e621 copy that comes later
    if (lostIb) {
      this.ibShown.clear();
      this.ibShownSubs.clear();
      for (const p of next) this.noteIb(this.origin.get(p.id) ?? p);
      for (const id of [...this.e6Dropped.keys()]) if (!this.origin.has(id)) this.e6Dropped.delete(id);
    }
    if (changed) this.posts = next;
  }
}
