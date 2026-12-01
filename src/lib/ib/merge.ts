import type { Post } from "@/lib/e621/types";
import type { BlacklistRule } from "@/lib/query/blacklist";
import { REFILL_THRESHOLD, type QueueCause, type QueueStats, type SlideQueue } from "@/lib/slideshow/queue";
import { cleanMd5 } from "./hashes";
import { siteOf, type E6Id, type PostId, type Site } from "./ids";
import { e621Copies, isTwin, ShownMd5s } from "./twins";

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
}

/** Why a site stopped giving posts (UX §10's row): its own cause and words. */
export interface SiteFailure {
  site: Site;
  cause: QueueCause;
  message: string;
}

/** Larger sorts first. A post with no usable time sorts last. */
export const NO_KEY = "";

interface Lane {
  child: MergeChild;
  /** posts this lane has taken from its queue, emitted or dropped as a twin (a prefix of the queue's list, whatever is removed from it) */
  taken: Set<PostId>;
  /** the first index in the child's list that may be untaken: realigned on every read */
  at: number;
  dead: SiteFailure | null;
}

export interface MergedOpts {
  /** the screen's change callback (the registry's version bump) */
  onChange?: () => void;
  /** Retry: start the Both feed over (the registry drops this feed so the screen asks again) */
  restart?: () => void;
}

export class MergedQueue implements SlideQueue {
  posts: Post[] = [];
  loading = false;
  readonly seeded = false;
  /** Twin posts dropped (P9), for tests and the footnote */
  dropped = 0;

  private lanes: Lane[];
  private inflight: Promise<void> | null = null;
  /** bumps on cancel/dispose: a fill that started before it leaves the queue alone */
  private run = 0;
  private readonly shown = new ShownMd5s();
  /** the e621 post that holds a dropped Inkbunny post's file → that Inkbunny post (the survivor's "Also on Inkbunny") */
  private readonly twinsOf = new Map<E6Id, Post>();
  private pending: { list: Post[]; length: number; at: number; byMd5: Map<string, E6Id> } | null = null;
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
      this.sync();
      this.onChange();
    }).map((child) => ({ child, taken: new Set(), at: 0, dead: null }));
  }

  /** The children, for the screens that read one side (the e621 child's `rawMax` and mark query, Following) */
  child(site: Site): SlideQueue | undefined {
    return this.lanes.find((l) => l.child.site === site)?.child.queue;
  }

  get exhausted(): boolean {
    this.note();
    return this.lanes.every((l) => this.head(l) === null && (l.dead !== null || l.child.queue.exhausted));
  }

  /** the whole feed failed: every child did (one failing is a `failure`, shown as a row, not an error) */
  get error(): string | null {
    this.note();
    return this.lanes.length > 0 && this.lanes.every((l) => l.dead !== null) && this.posts.length === 0 ? this.lanes[0].dead!.message : null;
  }
  get cause(): QueueCause | null {
    return this.error === null ? null : (this.lanes[0].dead?.cause ?? null);
  }

  /** What stopped giving posts, in child order: a failed child, or Inkbunny's per-visit cap */
  get failures(): SiteFailure[] {
    this.note();
    const out: SiteFailure[] = [];
    for (const l of this.lanes) {
      const q = l.child.queue;
      if (l.dead) out.push(l.dead);
      else if (q.exhausted && q.cause === "cap") out.push({ site: l.child.site, cause: "cap", message: "" });
    }
    return out;
  }

  get stats(): QueueStats {
    const s: QueueStats = { hidden: 0, blacklisted: 0, rated: 0 };
    for (const l of this.lanes) {
      s.hidden += l.child.queue.stats.hidden;
      s.blacklisted += l.child.queue.stats.blacklisted;
      s.rated = (s.rated ?? 0) + (l.child.queue.stats.rated ?? 0);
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

  cancel() {
    this.run++;
    this.inflight = null;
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

  /** The Inkbunny post that was dropped for this e621 post (P9), if any: its twin, for "Also on Inkbunny" */
  twinOf(id: E6Id): Post | undefined {
    return this.twinsOf.get(id);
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
      l.dead = { site: l.child.site, cause: q.cause ?? "unreachable", message: q.error };
    }
  }

  private live(l: Lane): boolean {
    return l.dead === null && !l.child.queue.exhausted;
  }

  /** Emit while every live child has a head. Returns the lanes that must load before the next post can go. */
  private pump(): Lane[] {
    this.note();
    for (;;) {
      let best: { lane: Lane; post: Post; key: string } | null = null;
      const need: Lane[] = [];
      for (const l of this.lanes) {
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
      // only what is emitted counts as shown: a post the blacklist hid must not make its Inkbunny copy vanish too
      this.shown.add(post);
      this.posts.push(post);
      return;
    }
    const seen = this.seenWith();
    if (isTwin(post, seen)) {
      this.dropped++;
      for (const e of e621Copies(post, seen)) this.twinsOf.set(e, post);
      return;
    }
    this.posts.push(post);
  }

  /**
   * The e621 posts this feed has shown, and those it has loaded and will show next (older ones, in the e621
   * child's buffer): an Inkbunny post arriving before its e621 twin is the twin's duplicate too. Both are posts that passed
   * the child's blacklist and media filters.
   */
  private seenWith(): { has(md5: string): boolean; get(md5: string): E6Id | undefined } {
    const l = this.lanes.find((x) => x.child.site === "e6");
    let by = new Map<string, E6Id>();
    if (l) {
      const list = l.child.queue.posts;
      const p = this.pending;
      if (p && p.list === list && p.length === list.length && p.at === l.at) by = p.byMd5;
      else {
        for (let i = l.at; i < list.length; i++) {
          const md5 = cleanMd5(list[i].files?.meta?.md5);
          if (md5 && !by.has(md5)) by.set(md5, list[i].id as E6Id);
        }
        this.pending = { list, length: list.length, at: l.at, byMd5: by };
      }
    }
    return {
      has: (md5) => this.shown.has(md5) || by.has(md5.toLowerCase()),
      get: (md5) => this.shown.get(md5) ?? by.get(md5.toLowerCase()),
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
        await Promise.all(need.map((l) => l.child.queue.ensure(l.child.queue.posts.length)));
        if (run !== this.run) return;
        // no progress (a child cancelled, or its account changed): the next `ensure` asks again
        const moved = need.some((l, i) => l.child.queue.posts.length !== before[i].n || l.child.queue.exhausted !== before[i].done || l.child.queue.error !== before[i].err);
        if (!moved) break;
      }
      // read ahead: a child close to running out asks for its next page now, so the merge doesn't wait for it later
      for (const l of this.lanes) {
        const q = l.child.queue;
        if (this.live(l) && q.posts.length - l.at <= REFILL_THRESHOLD) void q.ensure(q.posts.length);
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
    const next: Post[] = [];
    for (const p of this.posts) {
      const q = latest.get(p.id);
      if (q !== p) changed = true;
      if (q) next.push(q);
    }
    if (changed) this.posts = next;
  }
}
