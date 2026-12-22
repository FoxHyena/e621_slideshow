/** Pred mode's For You: today's search and filters, less what you've seen or said no to (docs/pred-mode/ENGINEERING.md "Ranking"). */
import type { Post } from "@/lib/e621/types";
import { e6Number, type PostId } from "@/lib/ib/ids";
import { Hidden } from "@/lib/recommend/pred/hidden";
import { isDone, type Kept } from "@/lib/recommend/pred/memory";
import { BLEND, blendParts } from "@/lib/recommend/pred/blend";
import { familyOf, mix, TRY_NEAR, unsure } from "@/lib/recommend/pred/mix";
import { looksSay, type LooksFit } from "@/lib/recommend/pred/model";
import { askFor } from "@/lib/recommend/pred/twins";
import { isExcluded } from "@/lib/recommend/pred/young";
import { IdListQueue } from "@/lib/recommend/restore";
import { byRank, type Ranked } from "@/lib/recommend/rank";
import { RecommendedQueue, type RecFetch, type TagQuery } from "@/lib/recommend/stream";
import { kindOf, whyOf, type Kind, type Why } from "@/lib/recommend/pred/why";
import type { BlacklistRule } from "@/lib/query/blacklist";
import type { RankedList } from "@/lib/storage";
import type { Vote } from "./twinSync";

export type QueueArgs = ConstructorParameters<typeof RecommendedQueue>;
export type ReplayArgs = ConstructorParameters<typeof IdListQueue> extends [unknown, ...infer R] ? R : never;

const TWINS = "twins";

/** Today's searches, and one for what your twins have in the same window, under the same rating, score and date terms. */
function withTwins(queries: TagQuery[], votes: readonly Vote[]): TagQuery[] {
  const window = queries.find((q) => q.tag === "popular")?.query;
  const lists = window === undefined ? [] : askFor(votes, window, Date.now());
  if (!lists.length) return queries;
  return [...queries, { tag: TWINS, query: lists[0], pages: lists.length, more: lists.slice(1) }];
}

/** The twins' lists are an extra: one that fails brings nothing, and the ranking goes on. */
const softly = (queries: TagQuery[], fetch: RecFetch): RecFetch => {
  const extra = new Set(queries.filter((q) => q.tag === TWINS).flatMap((q) => [q.query, ...(q.more ?? [])]));
  return async (query, page, limit) => {
    if (!extra.has(query)) return fetch(query, page, limit);
    return fetch(query, page, limit).catch(() => []);
  };
};

export interface PredOptions {
  /** what's kept, now */
  kept: () => Kept;
  votes: readonly Vote[];
  /** what your looks taught */
  looks: LooksFit | null;
  /** tags pinned in Tune: an artist among them isn't held back */
  pinned: ReadonlySet<string>;
  /** the searches for the posts before the window, further back each time, or null when that was all; none when Date was set by hand */
  older?: (i: number) => TagQuery[] | null;
  /** posts, and families, shown in the lists before this one */
  shown?: ReadonlySet<PostId>;
  families?: ReadonlySet<number>;
}

/** Posts left below when the older ones are asked for: their search takes a while. */
const AHEAD = 30;

export class PredQueue extends RecommendedQueue {
  private hidden = new Hidden<Ranked>((r) => r.post.id);
  private twins: ReadonlyMap<number, number>;
  /** posts seen while you read this ranking stay in it: what was kept when it began */
  private kept: Kept;
  private fit: ReadonlyMap<string, number> | null;
  /** the older posts' lists, after this one's */
  private after: PredQueue[] = [];
  private asked = 0;
  private going: Promise<void> | null = null;
  /** why each post that isn't here for its tags is */
  readonly kinds = new Map<number, Kind>();
  readonly why: (p: Post) => Why | null;
  private rest: QueueArgs extends [unknown, ...infer R] ? R : never;

  constructor(
    private o: PredOptions,
    ...[queries, ...rest]: QueueArgs
  ) {
    const [fetch, ...more] = rest;
    const all = withTwins(queries, o.votes);
    super(all, softly(all, fetch), ...more);
    this.rest = rest;
    this.why = whyOf(this.kinds, o.looks, (p) => e6Number(p.id));
    this.kept = o.kept();
    this.twins = new Map(o.votes.map(([id, n]) => [id, n]));
    this.fit = rest[5] ?? null;
  }

  protected override wants = (post: Post) => this.twins.has(e6Number(post.id));

  protected override order(found: Ranked[], quality: number, taste: (r: Ranked) => number = (r) => r.score): Ranked[] {
    const of = new Map(found.map((r) => [r.post, r]));
    const parts = blendParts(found.map((r) => r.post), (p) => taste(of.get(p)!), this.twins, { ...BLEND, quality }, looksSay(this.o.looks));
    const order = found.map((r, i) => ({ r, p: parts[i] })).sort((a, b) => b.p.value - a.p.value || byRank(a.r, b.r));
    const posts = order.map((x) => x.r.post);
    const tries = this.fit ? unsure(posts.slice(0, TRY_NEAR), this.fit, order.map((x) => x.p.quality)) : [];
    const { posts: out, tried } = mix(posts, { pinned: this.o.pinned, tries, families: this.o.families });
    this.kinds.clear();
    for (const { r, p } of order) {
      const id = e6Number(r.post.id);
      const kind = tried.has(id) ? "try" : r.score <= 0 && p.twins > 0 ? "twins" : kindOf(p);
      if (kind) this.kinds.set(id, kind);
    }
    return out.map((p) => of.get(p)!);
  }

  // (not the filter's `skip`: that counts as snoozed, and a snooze changing would drop the whole ranking)
  protected override add(batch: Post[]) {
    // (a "no" said while this is searching counts in it)
    const { no } = this.o.kept();
    super.add(batch.filter((p) => !this.o.shown?.has(p.id) && !isExcluded(p) && !isDone(this.kept, e6Number(p.id)) && !no[e6Number(p.id)]));
  }

  protected override goesOn(): boolean {
    return !!this.o.older;
  }

  /** Where the older posts begin; null while there are none. */
  get olderFrom(): number | null {
    return this.after.some((q) => q.posts.length) ? this.ranked.length : null;
  }

  protected override list(): Post[] {
    const mine = super.list();
    if (!this.after.length) return mine;
    return [...mine, ...this.after.flatMap((q) => q.posts)];
  }

  override async ensure(index = 0): Promise<void> {
    await super.ensure();
    if (!this.complete || this.exhausted || this.error || this.disposed || index < this.posts.length - AHEAD) return;
    await (this.going ??= this.goOn().finally(() => (this.going = null)));
  }

  /** The window has nothing more: the posts before it, until a search brings some. */
  private async goOn(): Promise<void> {
    this.loading = true;
    this.changed();
    while (!this.disposed) {
      const queries = this.o.older?.(this.asked) ?? null;
      if (!queries) {
        this.exhausted = true;
        break;
      }
      const families = new Set([...(this.o.families ?? []), ...this.posts.map(familyOf)]);
      const [fetch, weights, filter, muted, , ...more] = this.rest;
      const q = new PredQueue({ ...this.o, older: undefined, shown: new Set(this.posts.map((p) => p.id)), families }, queries, fetch, weights, { ...filter, rules: this.rules ?? filter.rules }, muted, undefined, ...more);
      this.now = q;
      await q.ensure();
      this.now = null;
      if (q.error) {
        this.error = q.error;
        break;
      }
      this.asked++;
      if (!q.posts.length) continue;
      this.after.push(q);
      for (const [id, k] of q.kinds) this.kinds.set(id, k);
      break;
    }
    this.loading = false;
    if (!this.disposed) this.changed();
  }
  /** the older search on its way */
  private now: PredQueue | null = null;
  /** a blacklist changed since: the older lists go by it too */
  private rules: BlacklistRule[] | null = null;
  private each(f: (q: PredQueue) => void) {
    this.after.forEach(f);
    if (this.now) f(this.now);
  }

  override matchFor(id: PostId): ReturnType<RecommendedQueue["matchFor"]> {
    return super.matchFor(id) ?? this.after.find((q) => q.matchFor(id))?.matchFor(id);
  }

  override setRules(rules: BlacklistRule[]) {
    this.rules = rules;
    this.each((q) => q.setRules(rules));
    super.setRules(rules);
  }

  override patch(id: PostId, patch: Partial<Post>) {
    this.each((q) => q.patch(id, patch));
    super.patch(id, patch);
  }

  override remove(id: PostId) {
    this.each((q) => q.remove(id));
    super.remove(id);
    this.changed();
  }

  override dispose() {
    this.each((q) => q.dispose());
    super.dispose();
  }

  dismiss(id: PostId) {
    this.each((q) => q.dismiss(id));
    this.ranked = this.hidden.take(this.ranked, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.each((q) => q.undismiss(id));
    this.ranked = this.hidden.back(this.ranked, id);
    this.changed();
  }
}

/** A Pred ranking played back from its ids after a reload: in its order, without what was said no to since, or is `young` by now. */
export class PredListQueue extends IdListQueue {
  private hidden = new Hidden<Post>((p) => p.id);
  readonly why: (p: Post) => Why | null;

  constructor(kept: Kept, looks: LooksFit | null, { ids, by }: Pick<RankedList, "ids" | "by">, ...[fetch, ...rest]: ReplayArgs) {
    super(
      ids.filter((id) => !kept.no[id]),
      async (...a) => (await fetch(...a)).filter((p) => !isExcluded(p)),
      ...rest,
    );
    this.kinds = new Map(by);
    this.why = whyOf(this.kinds, looks, (p) => e6Number(p.id));
  }
  readonly kinds: ReadonlyMap<number, Kind>;

  dismiss(id: PostId) {
    this.posts = this.hidden.take(this.posts, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.posts = this.hidden.back(this.posts, id);
    this.changed();
  }
}
