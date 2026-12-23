import { allTags, type Post } from "../e621/types";
import { blacklistedBy, type BlacklistRule } from "../query/blacklist";
import { buildRecommendedQuery } from "../query/build";
import type { SearchSettings } from "../settings";
import { acceptPost, type PostFilter, type QueueStats, type SearchProgress, type SlideQueue } from "../slideshow/queue";
import { learnedScore } from "./learn";
import { searchPlan, sharesIn, type Implied, type Overrides, type Shares } from "./weights";
import { QUALITY_WEIGHT, rankAll, scorePost, type Ranked } from "./rank";
import type { Parts } from "./pred/blend";
import type { LooksFit } from "./pred/model";
import type { PostId } from "@/lib/ib/ids";

/** Most pages of candidates to fetch (8,000 posts). The search usually ends sooner, on a short page. */
export const REC_PAGE_BUDGET = 25;
export const REC_PAGE_SIZE = 320;
/**
 * Pages of the window's best-scored posts, whatever their tags, fetched next to
 * the tag search and ranked with it. In a live backtest over 11 accounts (hide
 * each one's last 30 days of favorites, rank the window), the tag search alone
 * put 15.8% of those favorites in the top 200; adding 3 popular pages, 21.8%.
 * 5 or 10 pages found more but ranked no better (22.0%, 21.8%), so 3 keeps the
 * wait short. With the default 7-day window (9 accounts with enough recent
 * favorites): 15.5% → 48.1%, and 5 pages did slightly worse (46.6%).
 * See scripts/rec-backtest.ts.
 */
export const REC_POPULAR_PAGES = 3;
export interface TagQuery {
  tag: string;
  query: string;
  pages: number;
  /**
   * Queries to go on with, in order, when this one runs out before its page budget. They share
   * the budget (`searchTiers`: the next tags by weight once the first ones are used up).
   */
  more?: string[];
  /** After this many pages it ends as soon as it has brought this many posts, `pages` or not (Pred mode's older posts, most of which you may know). */
  enough?: { pages: number; posts: number };
}

export type RecFetch = (query: string, page: number, limit: number) => Promise<Post[]>;

/**
 * How many rounds of `breadth` tags the candidate search may go through. Specific tags run out
 * fast: a friend's 15 searched tags found every post of a 30-day window in 4 of the 25 pages the
 * search may use. When a round's tags run out, the search goes on with the next `breadth` tags
 * by weight, until the page budget is spent or the rounds are.
 */
export const SEARCH_TIERS = 3;

/**
 * The searched tags in rounds: the plan (`searchPlan`), then each next `breadth` tags of a wider
 * plan, so each round keeps names to their share. Empty rounds are dropped.
 */
export function searchTiers(
  weights: Map<string, number>,
  overrides: Overrides,
  breadth: number,
  isName: (tag: string) => boolean = () => false,
  tiers = SEARCH_TIERS,
  /** what each tag implies on e621, so a tag isn't searched beside a broader one (searchPlan) */
  implied?: Implied,
): string[][] {
  const out: string[][] = [];
  const taken = new Set<string>();
  for (let k = 1; k <= tiers; k++) {
    const next = searchPlan(weights, overrides, breadth * k, isName, implied)
      .map((p) => p.tag)
      // nor one a past round's broader tag found already
      .filter((t) => !taken.has(t) && !implied?.(t).some((b) => taken.has(b)))
      .slice(0, breadth);
    if (!next.length) break;
    next.forEach((t) => taken.add(t));
    out.push(next);
  }
  return out;
}

/**
 * The candidate search For You runs: the tag rounds (`searchTiers`) as one query sharing the page
 * budget, and the window's popular posts beside it.
 */
export function recQueries(s: SearchSettings, tiers: string[][], tagLimit: number): TagQuery[] {
  // no tags yet: the window alone, as before there were rounds
  const [first, ...rest] = (tiers.length ? tiers : [[]]).map((t) => buildRecommendedQuery(s, t, tagLimit));
  return [
    { tag: "candidates", query: first.query, pages: REC_PAGE_BUDGET, more: rest.map((r) => r.query) },
    { tag: "popular", query: first.popular, pages: REC_POPULAR_PAGES },
  ];
}

/** What a ranking was made of, for dev mode (src/dev). */
export interface Inside {
  /** the posts found, in the list's order */
  ranked: readonly Ranked[];
  /** the weights it ranked by; null: tag match, by `weights` */
  learned: Map<string, number> | null;
  weights: Map<string, number>;
  implied?: Implied;
  /** what popularity counted for beside taste: Taste ↔ Popular, in Pred mode a share of it */
  quality: number;
  /** the post as its taste was scored (Filter artists) */
  taste: (p: Post) => Post;
  /** the search that found each post first */
  from: ReadonlyMap<PostId, string>;
  /** Pred mode's: each post's parts, in the order they gave, and what they were made from; `plain`: Taste ↔ Popular, whole; `old`: the older posts mixed in, and what popularity counts for among them */
  pred?: { plain: number; parts: ReadonlyMap<number, Parts>; twins: ReadonlyMap<number, number>; trust: number; looks: LooksFit | null; old: { quality: number; has: (p: Post) => boolean } };
}

/**
 * A slideshow source that fetches every candidate page in the background, then
 * shows the whole set ranked by taste (learned weights when given) and quality
 * (see `rankAll`), leaving out posts already in the user's favorites. Nothing
 * is shown until the search ends: results arrive in e621-score order, so the
 * best match for this profile can be on the last page, and showing early would
 * play worse posts first.
 *
 * Takes a list of queries, fetched round by round, each until a short page or
 * its page budget; the app passes the OR query of profile tags and the
 * window's popular posts.
 */
export class RecommendedQueue implements SlideQueue {
  posts: Post[] = [];
  exhausted = false;
  /** Its search has ended and the list is in order: the same as `exhausted`, unless there is more after it (Pred mode's older posts). */
  complete = false;
  loading = false;
  error: string | null = null;
  stats: QueueStats = { hidden: 0, blacklisted: 0 };

  protected ranked: Ranked[] = [];
  private matches = new Map<PostId, { score: number; reasons: string[] }>();
  private from = new Map<PostId, string>();
  private filter: PostFilter;
  /** tags whose results ran out before their budget */
  private done = new Set<string>();
  private round = 1;
  private pos = 0;
  private requests = 0;
  /** pages fetched per query tag */
  private fetched = new Map<string, number>();
  /** per query tag on to its `more`: which one, and the round its page 1 was fetched in */
  private tier = new Map<string, { i: number; from: number }>();
  private startedAt = Date.now();
  private at = this.startedAt;
  private running = false;
  protected disposed = false;
  private waiters: { ready: () => boolean; resolve: () => void }[] = [];

  constructor(
    private queries: TagQuery[],
    private fetch: RecFetch,
    private weights: Map<string, number>,
    filter: Omit<PostFilter, "seen" | "stats">,
    /** muted profile tags: posts carrying any of them are left out, like a blacklist */
    private muted: ReadonlySet<string>,
    private onChange: () => void = () => {},
    /**
     * Learned tag weights (learn.ts) to rank by in place of `weights`. `weights`
     * still decides which posts match at all and the "Recommended because" tags.
     */
    private learned: Map<string, number> | null = null,
    /**
     * Tune's "Filter artists": when set, a post is scored without its artist tags, except
     * these (pinned ones). The learned weights still hold artists the favorites never had.
     */
    private keepArtists: ReadonlySet<string> | null = null,
    /** Tune's Taste ↔ Popular (rankAll's quality weight) */
    private qualityWeight = QUALITY_WEIGHT,
    /** what each tag implies on e621: a tag the post has because of a narrower one adds nothing to its tag match */
    private implied?: Implied,
    /** posts to leave out as already seen: the e621 posts of the Inkbunny favorites that seed the profile (S3b) */
    skip?: Iterable<PostId>,
  ) {
    // For You is e621-only (O6.9): a post of another site never passes
    this.filter = { ...filter, only: "e6", seen: new Set(skip), stats: this.stats };
    void this.run();
  }

  get progress(): SearchProgress {
    const left = this.queries.reduce(
      (n, q) => n + (this.done.has(q.tag) ? 0 : Math.max(0, q.pages - (this.fetched.get(q.tag) ?? 0))),
      0,
    );
    return { done: this.requests, found: this.ranked.length, max: this.requests + left, startedAt: this.startedAt, at: this.at };
  }

  get query(): string {
    return this.queries[0]?.query ?? "";
  }

  /** Resolves once the search has ended (or failed), when every post is in place. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Pred mode's goes on past the end by it
  ensure(index?: number): Promise<void> {
    void this.run();
    const ready = () => this.complete || !!this.error || this.disposed;
    if (ready()) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ ready, resolve }));
  }

  private common?: Shares;
  /** …as first ranked: the marks they decide stay as they are. */
  get shares(): Shares | undefined {
    if (this.complete) this.common ??= sharesIn(this.ranked.map((r) => this.taste(r.post)));
    return this.common;
  }

  matchFor(id: PostId): { score: number; reasons: string[] } | undefined {
    return this.matches.get(id);
  }

  /** What the list with this post in it was made of (or, without one, this list). */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Pred mode's has older lists too
  inside(id?: PostId): Inside {
    const { ranked, learned, weights, implied, from, qualityWeight: quality } = this;
    return { ranked, learned, weights, implied, quality, from, taste: (p) => this.taste(p) };
  }

  remove(id: PostId) {
    const before = this.ranked.length;
    this.ranked = this.ranked.filter((r) => r.post.id !== id);
    if (this.ranked.length !== before) this.changed();
  }

  patch(id: PostId, patch: Partial<Post>) {
    this.ranked = this.ranked.map((r) => (r.post.id === id ? { ...r, post: { ...r.post, ...patch } } : r));
    this.changed();
  }

  retry() {
    this.error = null;
    this.changed();
  }

  setRules(rules: BlacklistRule[]) {
    this.filter.rules = rules;
    const kept = this.ranked.filter((r) => !blacklistedBy(rules, r.post, this.filter.ctx));
    this.stats.blacklisted += this.ranked.length - kept.length;
    this.ranked = kept;
    this.changed();
  }

  dispose() {
    this.disposed = true;
    this.wake();
  }

  /** The next page to fetch, skipping tags that are out of budget or results. */
  private peek(): (TagQuery & { page: number }) | null {
    const rounds = Math.max(0, ...this.queries.map((q) => q.pages));
    while (this.round <= rounds) {
      if (this.pos >= this.queries.length) {
        this.round++;
        this.pos = 0;
        continue;
      }
      const q = this.queries[this.pos];
      if (q.pages >= this.round && !this.done.has(q.tag)) {
        // each query fetches one page a round, so the budget is the round; a `more` query starts at its page 1
        const t = this.tier.get(q.tag);
        return t ? { ...q, query: q.more![t.i], page: this.round - t.from + 1 } : { ...q, page: this.round };
      }
      this.pos++;
    }
    return null;
  }

  private async run() {
    if (this.running || this.disposed || this.error || this.complete) return;
    this.running = true;
    this.loading = true;
    this.onChange();
    try {
      for (let next = this.peek(); next; next = this.peek()) {
        const batch = await this.fetch(next.query, next.page, REC_PAGE_SIZE);
        if (this.disposed) return;
        // Advance only after success, so a retry repeats the failed page and nothing else.
        this.pos++;
        this.requests++;
        this.fetched.set(next.tag, (this.fetched.get(next.tag) ?? 0) + 1);
        this.at = Date.now();
        if (batch.length < REC_PAGE_SIZE) {
          const i = (this.tier.get(next.tag)?.i ?? -1) + 1;
          if (next.more && i < next.more.length) this.tier.set(next.tag, { i, from: this.round + 1 });
          else this.done.add(next.tag);
        }
        this.add(batch, next.tag);
        if (next.enough && this.round >= next.enough.pages && [...this.from.values()].filter((t) => t === next.tag).length >= next.enough.posts) this.done.add(next.tag);
        this.onChange(); // progress only; posts stay hidden until the end
      }
      this.complete = true;
      this.exhausted = !this.goesOn();
    } catch (e) {
      if (!this.disposed) this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.running = false;
      this.loading = false;
      if (!this.disposed) {
        this.rank();
        this.changed();
      }
    }
  }

  protected add(batch: Post[], from: string) {
    for (const post of batch) {
      if (!acceptPost(post, this.filter)) continue;
      // Already a favorite: seen, and it's part of the profile that ranks everything else.
      if (post.stats.is_favorited) continue;
      if (this.muted.size && allTags(post).some((t) => this.muted.has(t))) continue;
      const r = scorePost(this.taste(post), this.weights, this.implied);
      if (r.score <= 0 && !this.wants(post)) continue;
      this.ranked.push({ post, ...r });
      this.matches.set(post.id, r);
      this.from.set(post.id, from);
    }
  }

  /**
   * Tune's Taste ↔ Popular moved: re-sort the found posts by the new weight, with no new searches.
   * True when the published order changed; a search still running ranks with it when it ends.
   */
  /** Taste ↔ Popular's weight its order uses (or will, once the search ends). */
  get weight(): number {
    return this.qualityWeight;
  }

  reweigh(w: number): boolean {
    if (w === this.qualityWeight) return false;
    this.qualityWeight = w;
    if (this.disposed || !(this.complete || this.error)) return false;
    this.rank();
    this.changed();
    return true;
  }

  /** A post none of whose tags match, that belongs in the list all the same (Pred mode's twins). */
  protected wants: (post: Post) => boolean = () => false;

  private rank() {
    const learned = this.learned;
    this.ranked = this.order(this.ranked, this.qualityWeight, learned ? (r) => learnedScore(this.taste(r.post), learned) : undefined);
  }

  /** The list's order. */
  protected order(found: Ranked[], quality: number, taste?: (r: Ranked) => number): Ranked[] {
    return rankAll(found, quality, taste);
  }

  /** A post of an earlier list, as a row of this one. */
  protected rowOf(post: Post): Ranked {
    const r = scorePost(this.taste(post), this.weights, this.implied);
    this.matches.set(post.id, r);
    return { post, ...r };
  }

  /** The search that found it first. */
  protected foundBy(post: Post): string | undefined {
    return this.from.get(post.id);
  }

  /** What a post's taste is scored on: all of it, or (Filter artists) all but who drew it. */
  private taste(post: Post): Post {
    const keep = this.keepArtists;
    if (!keep || !post.tags.artist?.length) return post;
    return { ...post, tags: { ...post.tags, artist: post.tags.artist.filter((t) => keep.has(t)) } };
  }

  /** Publish posts, but only once the search is over (or failed, so what was found still plays). */
  protected changed() {
    this.posts = this.list();
    this.wake();
    this.onChange();
  }

  protected list(): Post[] {
    return this.complete || this.error ? this.ranked.map((r) => r.post) : [];
  }

  /** Whether there is more to come once the search has ended. */
  protected goesOn(): boolean {
    return false;
  }

  private wake() {
    const still: typeof this.waiters = [];
    for (const w of this.waiters) {
      if (this.disposed || w.ready()) w.resolve();
      else still.push(w);
    }
    this.waiters = still;
  }
}
