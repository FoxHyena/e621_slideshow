/** Pred mode's For You: today's search and filters, less what you've seen or said no to (docs/pred-mode/ENGINEERING.md "Ranking"). */
import type { Post } from "@/lib/e621/types";
import { e6Number, type PostId } from "@/lib/ib/ids";
import { Hidden } from "@/lib/recommend/pred/hidden";
import { isDone, type Kept } from "@/lib/recommend/pred/memory";
import { BLEND, blend } from "@/lib/recommend/pred/blend";
import { looksSay, type LooksFit } from "@/lib/recommend/pred/model";
import { askFor } from "@/lib/recommend/pred/twins";
import { isExcluded } from "@/lib/recommend/pred/young";
import { IdListQueue } from "@/lib/recommend/restore";
import { byRank, type Ranked } from "@/lib/recommend/rank";
import { RecommendedQueue, type RecFetch, type TagQuery } from "@/lib/recommend/stream";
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

export class PredQueue extends RecommendedQueue {
  private hidden = new Hidden<Ranked>((r) => r.post.id);
  private votes: ReadonlyMap<number, number>;

  constructor(
    /** what was kept when this ranking began: posts seen while you read it stay in it */
    private kept: Kept,
    /** said no to by now: a "no" while this is searching counts in it */
    private no: () => Kept["no"],
    votes: readonly Vote[],
    /** what your looks taught, by then */
    private looks: LooksFit | null,
    ...[queries, fetch, ...rest]: QueueArgs
  ) {
    const all = withTwins(queries, votes);
    super(all, softly(all, fetch), ...rest);
    this.votes = new Map(votes.map(([id, v]) => [id, v]));
  }

  protected override wants = (post: Post) => this.votes.has(e6Number(post.id));

  protected override order(found: Ranked[], quality: number, taste: (r: Ranked) => number = (r) => r.score): Ranked[] {
    const of = new Map(found.map((r) => [r.post, r]));
    const v = blend(found.map((r) => r.post), (p) => taste(of.get(p)!), this.votes, { ...BLEND, quality }, looksSay(this.looks));
    return found
      .map((r, i) => ({ r, v: v[i] }))
      .sort((a, b) => b.v - a.v || byRank(a.r, b.r))
      .map(({ r }) => r);
  }

  // (not the filter's `skip`: that counts as snoozed, and a snooze changing would drop the whole ranking)
  protected override add(batch: Post[]) {
    const no = this.no();
    super.add(batch.filter((p) => !isExcluded(p) && !isDone(this.kept, e6Number(p.id)) && !no[e6Number(p.id)]));
  }

  dismiss(id: PostId) {
    this.ranked = this.hidden.take(this.ranked, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.ranked = this.hidden.back(this.ranked, id);
    this.changed();
  }
}

/** A Pred ranking played back from its ids after a reload: in its order, without what was said no to since, or is `young` by now. */
export class PredListQueue extends IdListQueue {
  private hidden = new Hidden<Post>((p) => p.id);

  constructor(kept: Kept, ids: readonly number[], ...[fetch, ...rest]: ReplayArgs) {
    super(
      ids.filter((id) => !kept.no[id]),
      async (...a) => (await fetch(...a)).filter((p) => !isExcluded(p)),
      ...rest,
    );
  }

  dismiss(id: PostId) {
    this.posts = this.hidden.take(this.posts, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.posts = this.hidden.back(this.posts, id);
    this.changed();
  }
}
