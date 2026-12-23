import type { Team } from "../recommend/pred/interleave";
import type { Kind, Why } from "@/lib/recommend/pred/why";
import type { Shares } from "../recommend/weights";
import { isAbort, type Lane } from "../e621/client";
import { mediaKind, type Post } from "../e621/types";
import { blacklistedBy, type BlacklistRule, type MatchContext } from "../query/blacklist";
import { MAX_PAGE, type BuiltQuery } from "../query/build";
import type { SearchSettings } from "../settings";
import { e6Number, siteOf, type PostId, type Site } from "@/lib/ib/ids";

export type PageFetcher = (tags: string, page: string | number, limit: number, opts?: { signal?: AbortSignal; lane?: Lane }) => Promise<Post[]>;

export const PAGE_SIZE = 100;
/** Fetch the next page when this many or fewer posts remain ahead. */
export const REFILL_THRESHOLD = 10;
/** The new-posts pill counts up to this many ("30+ new posts"). */
export const NEWER_MAX = 30;
/** Max pages to pull in one refill when the blacklist eats whole pages. */
const MAX_PAGES_PER_REFILL = 5;

export interface QueueStats {
  /** posts with no file URL (anonymous users can't see some posts) */
  hidden: number;
  blacklisted: number;
  /** Inkbunny: posts the ratings in Settings leave out */
  rated?: number;
  /** Following: posts of a snoozed artist (counted only when nothing else would have hidden them) */
  snoozed?: number;
}

/** Whether Following leaves a post out: an artist snoozed (src/state/snoozes.ts) */
export type Hide = (post: Post) => boolean;

export interface SearchProgress {
  /** pages fetched so far; how many remain isn't known until a short page arrives */
  done: number;
  /** distinct posts that matched the profile so far */
  found: number;
  /** most pages the search can take: it usually ends sooner, on a short page */
  max: number;
  /** when the search started, and when the last page arrived (ms), for the time estimate */
  startedAt: number;
  at: number;
}

/** What the app drives a slideshow source through. */
export interface SlideQueue {
  readonly posts: Post[];
  readonly exhausted: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly stats: QueueStats;
  readonly query: string;
  ensure(index: number): Promise<void>;
  /**
   * The furthest post the reader has had on screen (a card or tile in view, the player's slide), apart from `ensure`'s index,
   * which reaches ahead. A source that changes posts after they were shown (Inkbunny's late e621 match) leaves it and those before.
   */
  reached?(index: number, screen?: number): void;
  remove(id: PostId): void;
  /** For You's: how many of the posts found have each tag (weights.ts `sharesIn`), once ranked */
  readonly shares?: Shares;
  /** Pred mode's For You: why a post is here when it isn't for its tags, and which ones those are */
  why?: (p: Post) => Why | null;
  kinds?: ReadonlyMap<number, Kind>;
  /** …whose pick each post is while the two rankings are compared, and how often its far end changed order */
  teams?: ReadonlyMap<number, Team>;
  moved?: number;
  /** …take a post out for "Not interested", and put it back where it was (Undo). A list without these isn't Pred mode's. */
  dismiss?(id: PostId): void;
  undismiss?(id: PostId): void;
  patch(id: PostId, patch: Partial<Post>): void;
  retry(): void;
  /** "Try now": lift the site's own back-off, then retry (a site with one; e621's is lifted by its lane) */
  retryNow?(): void;
  /** Swap the blacklist mid-show: drops loaded posts it now hides and filters later pages. */
  setRules(rules: BlacklistRule[]): void;
  /** Following: an artist was snoozed since these loaded: drop their posts in place, as setRules does a blacklisted tag's. */
  rehide?(): void;
  /**
   * Following: a snooze ended (a wake, an Undo, the 7 days): the posts it took out go back where their time puts them, and
   * this returns them. Nothing is fetched and nothing above the reader moves but by the posts that come in.
   */
  restore?(): Post[];
  /**
   * The first `n` posts as e621 sent them, snoozed artists' included: what Following keeps for the next launch's instant paint. Kept
   * whole, so a wake after that launch finds their posts in it (a head without them would never have them: paging goes on below it).
   */
  headPosts?(n: number): Post[];
  /** ranked sources: how well a post matched the profile, and the tags that drove it */
  matchFor?(id: PostId): { score: number; reasons: string[] } | undefined;
  /** stop any background fetching */
  dispose?(): void;
  /** drop the requests waiting for this queue (it was evicted); a later `ensure` fetches again */
  cancel?(): void;
  /** the highest id e621 sent, before any filtering (cursor-paged search queues) */
  readonly rawMax?: number;
  /** started from a saved first page rather than e621 (cursor-paged search queues) */
  readonly seeded?: boolean;
  seed?(posts: Post[], rawMax?: number): boolean;
  countNewer?(limit?: number): Promise<{ count: number; more: boolean }>;
  /** e621's first page as it is now, filtered as the feed filters, without touching what's loaded (cursor-paged search queues) */
  freshHead?(): Promise<FreshHead>;
  /** background search progress, for sources that fetch ahead on their own */
  readonly progress?: SearchProgress;
  /** which site the posts come from: unset is e621 */
  readonly site?: "e6" | "ib";
  /** why `error` is set, or why it ended (`cap`), so the screen picks its words by site (ENGINEERING §7) */
  readonly cause?: QueueCause | null;
  /** Both: the sites that stopped giving posts, and why (`lib/ib/merge.ts`) */
  readonly failures?: { site: "e6" | "ib"; cause: QueueCause; message: string }[];
  /** busy: when the site's back-off ends (ms since the epoch), so the screen counts to it */
  readonly resumeAt?: number | null;
}

/** What `freshHead` read: the posts the feed would show first, the top id e621 sent, and the count above what's loaded. */
export interface FreshHead {
  posts: Post[];
  rawMax: number;
  newer: { count: number; more: boolean };
}

export type QueueCause = "busy" | "off" | "unreachable" | "signed-out" | "cap" | "bug";

export interface PostFilter {
  /** only this site's posts pass: For You is e621-only, so a post of another site never reaches it (O6.9) */
  only?: Site;
  seen: Set<PostId>;
  media: SearchSettings["media"];
  /** For You also checks returned posts, since saved rankings fetch by id alone. */
  ratings?: SearchSettings["ratings"];
  rules: BlacklistRule[];
  ctx: MatchContext;
  stats: QueueStats;
  /** Following: a snoozed artist's post is left out (after the blacklist and the media: only what would have shown is counted) */
  skip?: Hide;
  /** a post `skip` left out, to be kept for `restore` */
  onSkipped?: (post: Post) => void;
}

/** `back` put into `posts` (newest first by `rank`), each where its rank puts it; a tie goes after the post already there. */
export function placeBack<T>(posts: readonly T[], back: readonly T[], rank: (p: T) => string | number): T[] {
  const sorted = [...back].sort((a, b) => (rank(a) < rank(b) ? 1 : rank(a) > rank(b) ? -1 : 0));
  const out: T[] = [];
  let i = 0;
  for (const p of posts) {
    while (i < sorted.length && rank(sorted[i]) > rank(p)) out.push(sorted[i++]);
    out.push(p);
  }
  out.push(...sorted.slice(i));
  return out;
}

/** Whether a fetched post can be shown; counts hidden and blacklisted posts in `f.stats`. */
export function acceptPost(post: Post, f: PostFilter): boolean {
  if (f.only && siteOf(post.id) !== f.only) return false;
  if (f.seen.has(post.id)) return false;
  f.seen.add(post.id);
  if (!post.files.original.url) {
    f.stats.hidden++;
    return false;
  }
  const kind = mediaKind(post);
  if (kind === "other") return false;
  if (!f.media[kind]) return false;
  if (f.ratings && !f.ratings[post.rating]) return false;
  if (blacklistedBy(f.rules, post, f.ctx)) {
    f.stats.blacklisted++;
    return false;
  }
  if (f.skip?.(post)) {
    f.stats.snoozed = (f.stats.snoozed ?? 0) + 1;
    f.onSkipped?.(post);
    return false;
  }
  return true;
}

/**
 * Buffer of displayable posts for one query. Pages are fetched on demand,
 * deduplicated, and filtered (blacklist, missing file URL, disabled media).
 * Mutable; the owner re-renders via `onChange`.
 */
export class PostQueue implements SlideQueue {
  posts: Post[] = [];
  exhausted = false;
  loading = false;
  error: string | null = null;
  stats: QueueStats = { hidden: 0, blacklisted: 0 };
  /**
   * The highest and lowest ids e621 sent, before the blacklist and media filters dropped any
   * (Following: what "everything loaded" means for marking seen; 0 before the first page).
   */
  rawMax = 0;
  rawMin = 0;
  seeded = false;

  private seen = new Set<PostId>();
  /** posts a snoozed artist's kept out (as they loaded, or by `rehide`), for `restore` */
  private snoozedOut: Post[] = [];
  private nextPage: string | number;
  private inflight: Promise<void> | null = null;
  private rules: BlacklistRule[];
  private abort = new AbortController();

  constructor(
    private built: BuiltQuery,
    private media: SearchSettings["media"],
    private fetcher: PageFetcher,
    private ctx: MatchContext = {},
    private onChange: () => void = () => {},
    private hide?: Hide,
  ) {
    this.rules = built.rules;
    this.nextPage = built.paging === "cursor" ? "" : 1;
  }

  get query(): string {
    return this.built.query;
  }

  /** Make sure posts beyond `index` are loaded (or the results are exhausted). */
  ensure(index: number): Promise<void> {
    if (this.exhausted || this.error) return Promise.resolve();
    if (this.posts.length - 1 - index > REFILL_THRESHOLD) return Promise.resolve();
    if (!this.inflight) {
      const p: Promise<void> = this.refill().finally(() => {
        if (this.inflight === p) this.inflight = null;
      });
      this.inflight = p;
    }
    return this.inflight;
  }

  /** Drop a post (e.g. its media failed to load) without affecting paging. */
  remove(id: PostId) {
    const i = this.posts.findIndex((p) => p.id === id);
    if (i >= 0) {
      this.posts.splice(i, 1);
      this.onChange();
    }
  }

  /** Update a post in place (e.g. favorite toggled). */
  patch(id: PostId, patch: Partial<Post>) {
    const i = this.posts.findIndex((p) => p.id === id);
    if (i >= 0) {
      this.posts[i] = { ...this.posts[i], ...patch };
      this.onChange();
    }
  }

  retry() {
    this.error = null;
    this.onChange();
  }

  /** Drop what's waiting; a refill under way is forgotten, so an `ensure` right after starts afresh. */
  cancel() {
    this.abort.abort();
    this.abort = new AbortController();
    this.inflight = null;
    if (this.loading) {
      this.loading = false;
      this.onChange();
    }
  }

  /**
   * Start from a saved first page (Following's instant paint): its posts show at once and paging
   * goes on below the last one. Only before anything loaded; the posts pass today's filters again.
   */
  seed(raw: Post[], rawMax = 0): boolean {
    if (this.built.paging !== "cursor" || this.posts.length > 0 || this.exhausted || this.inflight || raw.length === 0) return false;
    const ids = raw.map((p) => e6Number(p.id)); // P6: e621-only today
    // What e621 sent may top what was kept (a blacklisted newest post): "newer" starts above it.
    this.rawMax = Math.max(rawMax, ...ids);
    this.rawMin = Math.min(...ids);
    this.nextPage = `b${this.rawMin}`;
    this.seeded = true;
    this.posts.push(...raw.filter((p) => this.accept(p)));
    this.onChange();
    return true;
  }

  /**
   * How many posts the feed would show above the newest one loaded: up to `limit`, and whether
   * there are more. Nothing is added (the new-posts pill does that). It's asked for the screen on
   * show, so it waits as `user`: behind a hidden For You's ranking it would wait for aging.
   */
  async countNewer(limit = NEWER_MAX): Promise<{ count: number; more: boolean }> {
    if (this.built.paging !== "cursor" || this.rawMax === 0) return { count: 0, more: false };
    const raw = await this.fetcher(`${this.built.query} id:>${this.rawMax}`.trim(), 1, limit, { lane: "user", signal: this.abort.signal });
    const f: PostFilter = { seen: new Set(this.seen), media: this.media, rules: this.rules, ctx: this.ctx, stats: { hidden: 0, blacklisted: 0 }, skip: this.hide };
    return { count: raw.filter((p) => acceptPost(p, f)).length, more: raw.length >= limit };
  }

  /**
   * e621's first page as it is now, through this feed's filters, with nothing added (Following, painted from
   * first posts saved a while ago, keeps these for the next launch). `newer` counts as `countNewer` does,
   * from the posts above the newest one loaded: one request either way.
   */
  async freshHead(): Promise<FreshHead> {
    if (this.built.paging !== "cursor") return { posts: [], rawMax: 0, newer: { count: 0, more: false } };
    const above = this.rawMax;
    const raw = await this.fetcher(this.built.query, "", PAGE_SIZE, { lane: "user", signal: this.abort.signal });
    // (snoozed artists' posts stay in what is kept: a wake would find them there; the count leaves them out)
    const f: PostFilter = { seen: new Set(), media: this.media, rules: this.rules, ctx: this.ctx, stats: { hidden: 0, blacklisted: 0 } };
    const posts = raw.filter((p) => acceptPost(p, f));
    const ids = raw.map((p) => e6Number(p.id)); // P6: e621-only today
    const rawAbove = ids.filter((id) => id > above).length;
    const count = above === 0 ? 0 : posts.filter((p) => e6Number(p.id) > above && !this.seen.has(p.id) && !this.hide?.(p)).length;
    // the whole page is above what's loaded: there may be more past it
    const more = above !== 0 && (count > NEWER_MAX || (raw.length >= PAGE_SIZE && rawAbove === raw.length));
    return { posts, rawMax: ids.length ? Math.max(...ids) : 0, newer: { count: Math.min(count, NEWER_MAX), more } };
  }

  dispose() {
    this.cancel();
  }

  setRules(rules: BlacklistRule[]) {
    this.rules = rules;
    const kept = this.posts.filter((p) => !blacklistedBy(rules, p, this.ctx));
    this.stats.blacklisted += this.posts.length - kept.length;
    this.posts = kept;
    this.onChange();
  }

  /** An artist was snoozed since these loaded: their posts go in place (the view keeps its place, as for a blacklisted tag). */
  rehide() {
    const hide = this.hide;
    if (!hide) return;
    const gone = this.posts.filter((p) => hide(p));
    if (gone.length === 0) return;
    this.snoozedOut.push(...gone);
    this.stats.snoozed = (this.stats.snoozed ?? 0) + gone.length;
    this.posts = this.posts.filter((p) => !gone.includes(p));
    this.onChange();
  }

  headPosts(n: number): Post[] {
    return placeBack(this.posts, this.snoozedOut, (p) => e6Number(p.id)).slice(0, n);
  }

  /** A snooze ended: what it kept out goes back by id (newest first), as it would have loaded. */
  restore(): Post[] {
    const hide = this.hide;
    if (this.snoozedOut.length === 0) return [];
    const back: Post[] = [];
    const still: Post[] = [];
    for (const p of this.snoozedOut) {
      if (hide?.(p)) still.push(p);
      else if (blacklistedBy(this.rules, p, this.ctx)) this.stats.blacklisted++;
      else back.push(p);
    }
    if (still.length === this.snoozedOut.length) return [];
    this.stats.snoozed = Math.max(0, (this.stats.snoozed ?? 0) - (this.snoozedOut.length - still.length));
    this.snoozedOut = still;
    this.posts = placeBack(this.posts, back, (p) => e6Number(p.id));
    this.onChange();
    return back;
  }

  private accept(post: Post): boolean {
    return acceptPost(post, { seen: this.seen, media: this.media, rules: this.rules, ctx: this.ctx, stats: this.stats, skip: this.hide, onSkipped: (p) => this.snoozedOut.push(p) });
  }

  private async refill() {
    // A cancelled refill must not touch the queue after a newer one started.
    const signal = this.abort.signal;
    this.loading = true;
    this.onChange();
    try {
      for (let i = 0; i < MAX_PAGES_PER_REFILL && !this.exhausted; i++) {
        const page = this.nextPage;
        // The first page is what's on screen; later ones are read ahead.
        const lane: Lane = this.posts.length === 0 ? "user" : "page";
        const raw = await this.fetcher(this.built.query, page, PAGE_SIZE, { signal, lane });
        if (signal.aborted) return;
        if (raw.length === 0) {
          this.exhausted = true;
          break;
        }
        const ids = raw.map((p) => e6Number(p.id)); // P6: e621-only today
        this.rawMax = Math.max(this.rawMax, ...ids);
        this.rawMin = Math.min(this.rawMin || Infinity, ...ids);
        if (this.built.paging === "cursor") {
          this.nextPage = `b${Math.min(...ids)}`;
        } else {
          const n = (this.nextPage as number) + 1;
          this.nextPage = n;
          if (n > MAX_PAGE) this.exhausted = true;
        }
        if (raw.length < PAGE_SIZE) this.exhausted = true;
        const fresh = raw.filter((p) => this.accept(p));
        this.posts.push(...fresh);
        if (fresh.length > 0) break;
      }
    } catch (e) {
      // Cancelled (the feed was evicted): not an error; the next `ensure` asks again.
      if (!isAbort(e) && !signal.aborted) this.error = e instanceof Error ? e.message : String(e);
    } finally {
      if (!signal.aborted) {
        this.loading = false;
        this.onChange();
      }
    }
  }
}
