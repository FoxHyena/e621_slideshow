/** Pred mode's For You: today's search and filters, less what you've seen or said no to (docs/pred-mode/ENGINEERING.md "Ranking"). */
import { allTags, type Post } from "@/lib/e621/types";
import { e6Number, type PostId } from "@/lib/ib/ids";
import { Hidden } from "@/lib/recommend/pred/hidden";
import { isDone, type Kept } from "@/lib/recommend/pred/memory";
import { BLEND, blendParts, POPULAR, popularShare, type Parts } from "@/lib/recommend/pred/blend";
import { FOR_YOU, LOOKS, teamDraft, type Team } from "@/lib/recommend/pred/interleave";
import { mix, oldShare, STRETCH, TRY_NEAR, unsure, weave } from "@/lib/recommend/pred/mix";
import { inMood, type moodOf } from "@/lib/recommend/pred/mood";
import { looksSay, type LooksFit } from "@/lib/recommend/pred/model";
import { askFor } from "@/lib/recommend/pred/twins";
import { isExcluded } from "@/lib/recommend/pred/young";
import { IdListQueue } from "@/lib/recommend/restore";
import { byRank, rankAll, type Ranked } from "@/lib/recommend/rank";
import { RecommendedQueue, type Inside, type RecFetch, type TagQuery } from "@/lib/recommend/stream";
import { kindOf, whyOf, type Kind, type Why } from "@/lib/recommend/pred/why";
import { blacklistedBy, type BlacklistRule } from "@/lib/query/blacklist";
import type { RankedList } from "@/lib/storage";
import type { Vote } from "./twinSync";

export type QueueArgs = ConstructorParameters<typeof RecommendedQueue>;
export type ReplayArgs = ConstructorParameters<typeof IdListQueue> extends [unknown, ...infer R] ? R : never;

const TWINS = "twins";
/** The searches for posts from before the window (PredOptions `old`): "old 1", "old 2". */
const OLD = /^old /;

/** Today's searches, and one for what your twins have in the same window, under the same rating, score and date terms. */
function withTwins(queries: TagQuery[], votes: readonly Vote[]): TagQuery[] {
  const window = queries.find((q) => q.tag === "popular")?.query;
  const lists = window === undefined ? [] : askFor(votes, window, Date.now());
  if (!lists.length) return queries;
  return [...queries, { tag: TWINS, query: lists[0], pages: lists.length, more: lists.slice(1) }];
}

/** The twins' lists and the older posts are extras: one that fails brings nothing, and the ranking goes on. */
const softly = (queries: TagQuery[], fetch: RecFetch): RecFetch => {
  const extra = new Set(queries.filter((q) => q.tag === TWINS || OLD.test(q.tag)).flatMap((q) => [q.query, ...(q.more ?? [])]));
  return async (query, page, limit) => {
    if (!extra.has(query)) return fetch(query, page, limit);
    return fetch(query, page, limit).catch(() => []);
  };
};

export interface PredOptions {
  /** what's kept, now */
  kept: () => Kept;
  votes: readonly Vote[];
  /** how far your twins have earned a say, 0 to 1 (twins.ts `twinTrust`) */
  trust?: number;
  /** what your looks taught */
  looks: LooksFit | null;
  /** what a post gets for who made it: followed or snoozed (blend.ts `ARTIST`) */
  artist?: (p: Post) => number;
  /** tags pinned in Tune: an artist among them isn't held back */
  pinned: ReadonlySet<string>;
  /** the searches for the posts before the window, further back each time, or null when that was all; none when Date was set by hand */
  older?: (i: number) => TagQuery[] | null;
  /** the searches for good posts of any age before the window, to mix in; none when Date was set by hand */
  old?: { queries: string[] } & Pick<TagQuery, "pages" | "enough">;
  /** weave in another ranking's picks, to compare the two (interleave.ts): who picks first in each round */
  coin?: (round: number) => boolean;
  /** which other one: plain For You's (when missing), or this one without what your looks taught */
  against?: "looks";
  /** posts shown in the lists before this one */
  shown?: ReadonlySet<PostId>;
}

/** The part of a list its reader has come near, to go on from with a newer ranking: what is on show stays where it is. */
export interface Head {
  posts: Post[];
  kinds: ReadonlyMap<number, Kind>;
  teams?: ReadonlyMap<number, Team>;
}
/** The first place past the furthest seen that may change: two screens on. */
const past = (index: number, screen: number) => index + 1 + 2 * Math.max(NEAR_MIN, screen);

/** The fewest posts a screen counts for: a tall picture can fill one alone, and pictures ahead are being fetched. */
const NEAR_MIN = 3;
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
    const all = [...withTwins(queries, o.votes), ...(o.old?.queries ?? []).map((query, i) => ({ ...o.old!, tag: `old ${i + 1}`, query }))];
    super(all, softly(all, fetch), ...more);
    this.rest = rest;
    if (o.coin) this.teams = new Map();
    this.why = whyOf(this.kinds, o.looks, (p) => e6Number(p.id));
    this.kept = o.kept();
    this.twins = new Map(o.votes.map(([id, n]) => [id, n]));
    this.fit = rest[5] ?? null;
  }

  protected override wants = (post: Post) => this.twins.has(e6Number(post.id));

  protected override order(found: Ranked[], quality: number, taste: (r: Ranked) => number = (r) => r.score): Ranked[] {
    const of = new Map(found.map((r) => [r.post, r]));
    const fresh = found.filter((r) => !this.isOld(r.post));
    this.popular = quality * popularShare(fresh.map((r) => r.post), this.began);
    const mine = this.arrange(found, quality, taste, this.o.looks);
    this.taste1 = taste;
    this.parts = mine.parts;
    this.level = mine.level;
    this.kinds.clear();
    for (const [id, k] of mine.kinds) this.kinds.set(id, k);
    if (!this.o.coin) {
      this.take(this.after);
      return mine.posts.map((p) => of.get(p)!);
    }
    const idOf = (p: Post) => e6Number(p.id);
    const blind = this.o.against === "looks" ? this.arrange(found, quality, taste, null) : null;
    // (or today's own order, of what today's would have found)
    const other = blind?.posts ?? rankAll(fresh.filter((r) => r.score > 0), quality, taste).map((r) => r.post);
    const draft = teamDraft(mine.posts.map(idOf), other.map(idOf), this.o.coin, blind ? LOOKS : FOR_YOU, !!blind);
    this.teams?.clear();
    for (const [id, team] of draft.by) {
      this.teams?.set(id, team);
      if (team !== "today" && team !== "blind") continue;
      // why it's there is the other's to say
      const kind = blind?.kinds.get(id);
      if (kind) this.kinds.set(id, kind);
      else this.kinds.delete(id);
    }
    this.take(this.after);
    const byId = new Map(found.map((r) => [idOf(r.post), r]));
    return draft.order.map((id) => byId.get(id)!);
  }

  /** Pred mode's order of these, with what `looks` taught or without; why each is there, and what it was ranked by. */
  private arrange(found: Ranked[], quality: number, taste: (r: Ranked) => number, looks: LooksFit | null) {
    // each lane by its own: what is good for its age this week says nothing of what was in 2019, and the best of each should come first
    const fresh = this.lane(found.filter((r) => !this.isOld(r.post)), this.popular, taste, looks);
    const old = this.lane(found.filter((r) => this.isOld(r.post)), quality * POPULAR.older, taste, looks);
    const order = weave(fresh, old, oldShare(old.length));
    // (an older post stands where it was put: at the value of the new one before it, while there are new ones)
    const level = new Map<number, number>();
    let [at, left] = [Infinity, fresh.length];
    for (const { r, p } of order) {
      const old = this.isOld(r.post);
      if (!old) left--;
      at = old && left > 0 ? Math.min(at, fresh[0].p.value) : Math.min(at, p.value);
      level.set(e6Number(r.post.id), at);
    }
    const posts = order.map((x) => x.r.post);
    const tries = this.fit ? unsure(fresh.slice(0, TRY_NEAR).map((x) => x.r.post), this.fit, fresh.map((x) => x.p.quality)) : [];
    const { posts: out, tried } = mix(posts, { pinned: this.o.pinned, tries });
    const kinds = new Map<number, Kind>();
    for (const { r, p } of order) {
      const id = e6Number(r.post.id);
      const kind = tried.has(id) ? "try" : r.score <= 0 && p.twins > 0 ? "twins" : kindOf(p);
      if (kind) kinds.set(id, kind);
    }
    return { posts: out, kinds, level, parts: new Map(order.map((x) => [e6Number(x.r.post.id), x.p])) };
  }
  private lane(rows: Ranked[], quality: number, taste: (r: Ranked) => number, looks: LooksFit | null) {
    const of = new Map(rows.map((r) => [r.post, r]));
    const parts = blendParts(rows.map((r) => r.post), (p) => taste(of.get(p)!), this.twins, { ...BLEND, twins: BLEND.twins * (this.o.trust ?? 1), quality }, looksSay(looks), this.o.artist);
    return rows.map((r, i) => ({ r, p: parts[i] })).sort((a, b) => b.p.value - a.p.value || byRank(a.r, b.r));
  }
  private isOld(p: Post): boolean {
    return OLD.test(this.foundBy(p) ?? "") || this.oldHead.has(e6Number(p.id));
  }
  /** Those of an earlier list's (`follow`) from before anything new here. */
  private oldHead = new Set<number>();
  private taste1: (r: Ranked) => number = (r) => r.score;

  /** An earlier list's posts that this ranking left out (you've seen them) have no score in it. Dev mode asks: scored among the rest. */
  private scoreHead() {
    const bare = new Set(this.ranked.filter((r) => !this.parts.has(e6Number(r.post.id))));
    if (!bare.size) return;
    const all = [...this.parts];
    for (const old of [false, true]) {
      const rows = this.ranked.filter((r) => this.isOld(r.post) === old);
      if (!rows.some((r) => bare.has(r))) continue;
      for (const { r, p } of this.lane(rows, old ? this.weight * POPULAR.older : this.popular, this.taste1, this.o.looks)) if (bare.has(r)) all.push([e6Number(r.post.id), p]);
    }
    this.parts = new Map(all.sort((a, b) => b[1].value - a[1].value));
  }

  /** Whose each post is, while the two rankings are compared. */
  readonly teams?: Map<number, Team>;
  /** What the older lists say of their own posts. */
  private take(from: PredQueue[]) {
    for (const q of from) {
      for (const [id, k] of q.kinds) this.kinds.set(id, k);
      for (const [id, t] of q.teams ?? []) this.teams?.set(id, t);
    }
  }
  /** what each post was ranked by, in the order that gave: the highest value first, the older ones woven in */
  private parts: ReadonlyMap<number, Parts> = new Map();
  /** what tonight's mood adds to: a post's value, or for an older one that of its place */
  private level: ReadonlyMap<number, number> = new Map();
  /** when it searched: moving Tune's slider days later must not make a week's posts old */
  private readonly began = Date.now();
  /** what popularity counted for in it */
  private popular = 0;

  override inside(id?: PostId): Inside {
    const older = id !== undefined && !super.matchFor(id) && this.after.find((q) => q.matchFor(id));
    if (older) return older.inside(id);
    this.scoreHead();
    const today = super.inside();
    return { ...today, quality: this.popular, pred: { plain: today.quality, parts: this.parts, twins: this.twins, trust: this.o.trust ?? 1, looks: this.o.looks, old: { quality: today.quality * POPULAR.older, has: (p) => this.isOld(p) } } };
  }
  /** the first place nobody has come near: the furthest seen, and two screens more. The first STRETCH stay the best guesses (LAB.md, E) */
  private near = STRETCH;

  reached(index: number, screen = NEAR_MIN) {
    this.come = Math.max(this.come, past(index, screen));
    this.near = Math.max(this.near, this.come);
  }
  /** …without the STRETCH */
  private come = 0;

  head(): Head {
    return { posts: this.posts.slice(0, this.come), kinds: this.kinds, teams: this.teams };
  }

  /**
   * Go on from an earlier list: what its reader has come near stays as it was, at the front, and this ranking follows, without those
   * and without what they've seen since it began.
   */
  follow({ posts, kinds, teams }: Head) {
    const kept = this.o.kept();
    const idOf = (p: Post) => e6Number(p.id);
    const first = new Set(posts.map(idOf));
    const was = new Map(this.ranked.map((r) => [idOf(r.post), r]));
    const dates = this.ranked.filter((r) => !this.isOld(r.post)).map((r) => Date.parse(r.post.created_at)).filter(Number.isFinite);
    // (with nothing new found there is nothing to be older than)
    const since = dates.length ? Math.min(...dates) : -Infinity;
    for (const p of posts) if (!was.has(idOf(p)) && Date.parse(p.created_at) < since) this.oldHead.add(idOf(p));
    const rest = this.ranked.filter((r) => !first.has(idOf(r.post)) && !isDone(kept, idOf(r.post)));
    const of = new Map(rest.map((r) => [r.post, r]));
    // (the artist limit goes on across the join; while comparing, the places are the draft's)
    const next = this.o.coin
      ? rest
      : mix([...of.keys()], { pinned: this.o.pinned, tries: [...of.keys()].filter((p) => this.kinds.get(idOf(p)) === "try"), before: posts.slice(-STRETCH) }).posts.map((p) => of.get(p)!);
    this.ranked = [...posts.map((post) => ({ ...(was.get(idOf(post)) ?? this.rowOf(post)), post })), ...next];
    for (const id of first) {
      const [k, t] = [kinds.get(id), teams?.get(id)];
      if (k) this.kinds.set(id, k);
      else this.kinds.delete(id);
      if (t) this.teams?.set(id, t);
      else this.teams?.delete(id);
    }
    this.come = posts.length;
    this.near = Math.max(STRETCH, posts.length);
    this.moved++;
    this.changed();
  }

  /** All of it, by id. */
  every(): readonly number[] {
    return this.posts.map((p) => e6Number(p.id));
  }

  /** Tonight's mood moves what's far below the reader, and nothing else. True when it did. Not while comparing: the places are the draft's. */
  feel(mood: ReturnType<typeof moodOf>): boolean {
    if (!this.complete || this.o.coin || this.disposed || this.near >= this.ranked.length - 1) return false;
    const [head, rest] = [this.ranked.slice(0, this.near), this.ranked.slice(this.near)];
    const of = new Map(rest.map((r) => [r.post, r]));
    const posts = rest.map((r) => r.post);
    const next = inMood(posts, (p) => this.level.get(e6Number(p.id)) ?? 0, mood, {
      before: head.slice(-STRETCH).map((r) => r.post),
      pinned: this.o.pinned,
      tries: posts.filter((p) => this.kinds.get(e6Number(p.id)) === "try"),
    });
    // (nothing may be lost to a reorder)
    if (next.length !== posts.length || next.every((p, i) => p === posts[i])) return false;
    this.ranked = [...head, ...next.map((p) => of.get(p)!)];
    this.moved++;
    this.changed();
    return true;
  }
  /** times the order changed under the same posts: the saved ranking follows it */
  moved = 0;

  // (not the filter's `skip`: that counts as snoozed, and a snooze changing would drop the whole ranking)
  protected override add(batch: Post[], from: string) {
    // (a "no" said while this is searching counts in it)
    const { no } = this.o.kept();
    super.add(batch.filter((p) => !this.o.shown?.has(p.id) && !isExcluded(p) && !isDone(this.kept, e6Number(p.id)) && !no[e6Number(p.id)]), from);
  }

  protected override goesOn(): boolean {
    return !!this.o.older;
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
    try {
      await this.lookOlder();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
    this.now = null;
    this.loading = false;
    if (!this.disposed) this.changed();
  }
  private async lookOlder(): Promise<void> {
    while (!this.disposed) {
      const queries = this.o.older?.(this.asked) ?? null;
      if (!queries) {
        this.exhausted = true;
        break;
      }
      const [fetch, weights, filter, muted, , ...more] = this.rest;
      const q = new PredQueue({ ...this.o, older: undefined, old: undefined, shown: new Set(this.posts.map((p) => p.id)) }, queries, fetch, weights, { ...filter, rules: this.rules ?? filter.rules }, muted, undefined, ...more);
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
      this.take([q]);
      break;
    }
  }
  /** Taste ↔ Popular: the older lists too, each within itself. */
  override reweigh(w: number): boolean {
    this.each((q) => q.reweigh(w));
    return super.reweigh(w);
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
    const [, , filter] = this.rest;
    this.ranked = this.hidden.back(this.ranked, id, (r) => !blacklistedBy(this.rules ?? filter.rules, r.post, filter.ctx));
    this.near++;
    this.changed();
  }
}

/** How a kept ranking is played back. */
export interface Replay {
  /** tags muted in Tune, some maybe since it was ranked */
  muted: ReadonlySet<string>;
  /** for a new visit: what you've favorited since stays out, too */
  fresh?: boolean;
}

/** A Pred ranking played back from its ids after a reload: in its order, without what was said no to since, or is `young` by now. */
export class PredListQueue extends IdListQueue {
  private hidden = new Hidden<Post>((p) => p.id);
  readonly why: (p: Post) => Why | null;

  constructor(kept: () => Kept, looks: LooksFit | null, { ids, by, teams }: Pick<RankedList, "ids" | "by" | "teams">, { muted, fresh }: Replay, ...[fetch, ...rest]: ReplayArgs) {
    const all = ids.filter((id) => !kept().no[id]);
    super(
      all,
      // (a "no" said since, in another list or tab, counts for what is still to come)
      async (...a) => (await fetch(...a)).filter((p) => !isExcluded(p) && !kept().no[e6Number(p.id)] && !(fresh && p.stats.is_favorited) && !allTags(p).some((t) => muted.has(t))),
      ...rest,
    );
    this.all = all;
    this.kinds = new Map(by);
    if (teams) this.teams = new Map((Object.entries(teams) as [Team, number[]][]).flatMap(([t, ids]) => ids.map((id) => [id, t] as const)));
    this.rules = rest[0].rules;
    this.ctx = rest[0].ctx;
    this.why = whyOf(this.kinds, looks, (p) => e6Number(p.id));
  }
  readonly kinds: ReadonlyMap<number, Kind>;
  readonly teams?: ReadonlyMap<number, Team>;
  private all: readonly number[];
  private come = 0;

  reached(index: number, screen = NEAR_MIN) {
    this.come = Math.max(this.come, past(index, screen));
  }
  head(): Head {
    return { posts: this.posts.slice(0, this.come), kinds: this.kinds, teams: this.teams };
  }
  /** All of it, by id, loaded or not. */
  every(): readonly number[] {
    return this.all;
  }
  private rules: BlacklistRule[];
  private ctx: ReplayArgs[1]["ctx"];

  override setRules(rules: BlacklistRule[]) {
    this.rules = rules;
    super.setRules(rules);
  }

  dismiss(id: PostId) {
    this.posts = this.hidden.take(this.posts, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.posts = this.hidden.back(this.posts, id, (p) => !blacklistedBy(this.rules, p, this.ctx));
    this.changed();
  }
}
