/** Dev mode's arithmetic (docs/pred-mode/DEV.md): a ranking's own numbers, taken apart by post. Pure. */
import { allTags, type Post } from "@/lib/e621/types";
import { e6Number } from "@/lib/ib/ids";
import { features, learnedScore } from "@/lib/recommend/learn";
import { blendParts, type Parts } from "@/lib/recommend/pred/blend";
import type { Team } from "@/lib/recommend/pred/interleave";
import { likedBy, longLimits, OPENED, saysOf, type Look, type Said } from "@/lib/recommend/pred/looks";
import { looksSay, type LooksFit } from "@/lib/recommend/pred/model";
import type { Kind } from "@/lib/recommend/pred/why";
import { TOP_MATCHES } from "@/lib/recommend/rank";
import type { Inside } from "@/lib/recommend/stream";
import { impliedWithin, type Implied } from "@/lib/recommend/weights";
import type { SlideQueue } from "@/lib/slideshow/queue";

/** Less than this reads as 0.00: not worth naming. */
const NAMED = 0.005;
/** A tag and what it adds to (or takes from) a score, set against the average post found: what they all have moves none of them. */
export type Weighed = [tag: string, w: number];

export interface TagsSay {
  /** their sum, before it's set against the other posts found */
  sum: number;
  up: Weighed[];
  down: Weighed[];
  /** what not having a tag does, where that's much: lacking what you skip raises a post */
  without: Weighed[];
  /** tags the model has no weight for, of how many */
  unknown: number;
  of: number;
}

export interface Explained {
  /** its place in the list it's in, from 1, of how many */
  place: number;
  of: number;
  /** in Pred mode's older posts, a list of their own */
  older: boolean;
  /** its place by value alone: the artist limit, tries, tonight's mood and a comparison move it from there */
  byValue: number;
  /** as plain For You has it: by taste, and popularity in full */
  byPlain: number | null;
  /** mixed in from before the window, and scored among the others that were */
  mixed: boolean;
  value: number;
  /** what adds up to `value` */
  taste: number;
  popular: number;
  similar: number;
  looks: number;
  /** you follow who made it, or snoozed them */
  artist: number;
  /** its favorites beat this share of the posts of its age, 0 to 1 */
  quality: number;
  /** what popularity counts for beside taste */
  weight: number;
  tags: TagsSay;
  /** the tags are weighed by the learned model (else by plain tag match) */
  learned: boolean;
  /** which search found it: `candidates` (your tags), `popular`, `twins` */
  from: string | null;
  kind: Kind | null;
  team: Team | null;
  /** Pred mode's: how many similar people have it and how far they're trusted, and what your looks say of its tags */
  pred: { similar: number; trust: number; /** posts your looks said something about */ looked: number; long: TagsSay | null; pass: TagsSay | null; longTrust: number; passTrust: number } | null;
}

const strongest = (a: Weighed, b: Weighed) => Math.abs(b[1]) - Math.abs(a[1]);

/** How many of the posts found have each tag, 0 to 1. `as`: the post as it was scored (Filter artists leaves who drew it out). */
export type Shares = ReadonlyMap<string, number>;
const shares = new WeakMap<object, { n: number; last: unknown; of: Shares }>();
export function sharesOf(list: readonly Post[] | Inside["ranked"], as: (p: Post) => Post = (p) => p): Shares {
  // (a feed that isn't ranked grows in place)
  const [n, last] = [list.length, list[list.length - 1]];
  const had = shares.get(list);
  if (had?.n === n && had.last === last) return had.of;
  const of = new Map<string, number>();
  for (const x of list) for (const t of new Set(features(as("post" in x ? x.post : x)))) of.set(t, (of.get(t) ?? 0) + 1);
  for (const [t, k] of of) of.set(t, k / n);
  shares.set(list, { n, last, of });
  return of;
}

/** Less than this isn't worth naming among what a post lacks: it lacks most tags there are. */
const LACKS = 0.1;

export function tagsSay(tags: readonly string[], weights: ReadonlyMap<string, number>, of: Shares = new Map()): TagsSay {
  const has = new Set(tags);
  const known = tags.flatMap((t): Weighed[] => (weights.has(t) ? [[t, weights.get(t)! * (1 - (of.get(t) ?? 0))]] : []));
  const without: Weighed[] = [];
  for (const [t, share] of of) {
    const w = -(weights.get(t) ?? 0) * share;
    if (Math.abs(w) >= LACKS && !has.has(t)) without.push([t, w]);
  }
  return {
    sum: tags.reduce((s, t) => s + (weights.get(t) ?? 0), 0),
    without: without.sort(strongest),
    up: known.filter(([, w]) => w >= NAMED).sort(strongest),
    down: known.filter(([, w]) => w <= -NAMED).sort(strongest),
    unknown: tags.length - known.length,
    of: tags.length,
  };
}

/** Tag match counts a post's strongest few, and nothing for a tag that comes with a narrower one (rank.ts `scorePost`). */
function matchSay(post: Post, weights: Map<string, number>, implied?: Implied): TagsSay {
  const tags = allTags(post);
  const held = implied && impliedWithin(tags, weights, implied);
  const say = tagsSay(tags.filter((t) => !held?.has(t)), weights);
  const up = say.up.slice(0, TOP_MATCHES);
  return { sum: up.reduce((s, [, w]) => s + w, 0), up, down: [], without: [], unknown: tags.filter((t) => !weights.has(t)).length, of: tags.length };
}

/** Today's queue keeps no parts: made from the same arithmetic (blend.ts), and again once it has ranked posts they don't have. */
const made = new WeakMap<object, { quality: number; parts: ReadonlyMap<number, Parts> }>();
function partsOf(q: object, x: Inside): ReadonlyMap<number, Parts> {
  if (x.pred) return x.pred.parts;
  let m = made.get(q);
  if (!m || m.quality !== x.quality || x.ranked.some((r) => !m!.parts.has(e6Number(r.post.id)))) {
    const score = new Map(x.ranked.map((r) => [r.post, x.learned ? learnedScore(x.taste(r.post), x.learned) : r.score]));
    const posts = x.ranked.map((r) => r.post);
    const parts = blendParts(posts, (p) => score.get(p)!, new Map(), { quality: x.quality, twins: 0, long: 0, pass: 0 });
    m = { quality: x.quality, parts: new Map(posts.map((p, i) => [e6Number(p.id), parts[i]] as const).sort((a, b) => b[1].value - a[1].value)) };
    made.set(q, m);
  }
  return m.parts;
}

interface Places {
  quality: number;
  parts: ReadonlyMap<number, Parts>;
  shown: ReadonlyMap<number, number>;
  byValue: ReadonlyMap<number, number>;
  byPlain: ReadonlyMap<number, number>;
}
/** Every post's places, made once for each state of the list (a queue never changes `ranked` in place). Only posts still in it count. */
const placed = new WeakMap<object, Places>();
function placesOf(q: object, x: Inside): Places {
  let p = placed.get(x.ranked);
  if (!p || p.quality !== x.quality || (x.pred && p.parts !== x.pred.parts)) {
    const parts = partsOf(q, x);
    const place = (ids: number[]) => new Map(ids.map((id, i) => [id, i + 1]));
    const shown = place(x.ranked.map((r) => e6Number(r.post.id)));
    const left = [...parts].filter(([id]) => shown.has(id));
    const plain = (v: Parts) => v.taste + (x.pred?.plain ?? x.quality) * v.quality;
    // (the older ones mixed in are scored apart, so they have places of their own; plain For You would have none of them)
    const old = new Set(x.pred ? x.ranked.filter((r) => x.pred!.old.has(r.post)).map((r) => e6Number(r.post.id)) : []);
    p = { quality: x.quality, parts, shown, byValue: new Map([...place(left.filter(([id]) => !old.has(id)).map(([id]) => id)), ...place(left.filter(([id]) => old.has(id)).map(([id]) => id))]), byPlain: place(left.filter(([id]) => !old.has(id)).sort((a, b) => plain(b[1]) - plain(a[1])).map(([id]) => id)) };
    placed.set(x.ranked, p);
  }
  return p;
}

/** What looks say of each tag, both ways, once for each fit. */
const looked = new WeakMap<LooksFit, { long: Map<string, number>; pass: Map<string, number>; trust: { long: number; pass: number } }>();
function looksOf(fit: LooksFit | null) {
  if (!fit) return null;
  let l = looked.get(fit);
  if (!l) looked.set(fit, (l = { long: new Map(fit.long), pass: new Map(fit.pass), trust: looksSay(fit)?.trust ?? { long: 0, pass: 0 } }));
  return l;
}

type Explains = SlideQueue & { inside?(id?: Post["id"]): Inside };

/** A post's place and score alone, for a tile. */
export function badge(q: Explains, post: Post): { place: number; value: number } | null {
  const x = q.inside?.(post.id);
  const id = e6Number(post.id);
  const all = x && placesOf(q, x);
  const [place, p] = [all?.shown.get(id), all?.parts.get(id)];
  return place && p ? { place, value: p.value } : null;
}

/** Null for a list that kept no working: one played back by id after a reload. */
export function explain(q: Explains, post: Post): Explained | null {
  const x = q.inside?.(post.id);
  const id = e6Number(post.id);
  const all = x && placesOf(q, x);
  const p = all?.parts.get(id);
  const place = all?.shown.get(id);
  if (!x || !p || !place) return null;
  const pred = x.pred;
  const say = looksOf(pred?.looks ?? null);
  const tags = features(post);
  const mixed = !!pred?.old.has(post);
  const weight = mixed ? pred!.old.quality : x.quality;
  return {
    place,
    of: x.ranked.length,
    older: x.ranked[0]?.post.id !== q.posts[0]?.id,
    byValue: all!.byValue.get(id)!,
    byPlain: all!.byPlain.get(id) ?? null,
    mixed,
    value: p.value,
    taste: p.taste,
    popular: weight * p.quality,
    similar: p.twins,
    looks: p.looks,
    artist: p.artist,
    quality: p.quality,
    weight,
    tags: x.learned ? tagsSay(features(x.taste(post)), x.learned, q.shares ?? sharesOf(x.ranked, x.taste)) : matchSay(x.taste(post), x.weights, x.implied),
    learned: !!x.learned,
    from: x.from.get(post.id) ?? null,
    kind: q.kinds?.get(id) ?? null,
    team: q.teams?.get(id) ?? null,
    pred: pred
      ? {
          similar: pred.twins.get(id) ?? 0,
          trust: pred.trust,
          looked: pred.looks?.n ?? 0,
          long: say?.trust.long ? tagsSay(tags, say.long) : null,
          pass: say?.trust.pass ? tagsSay(tags, say.pass) : null,
          longTrust: say?.trust.long ?? 0,
          passTrust: say?.trust.pass ?? 0,
        }
      : null,
  };
}

export interface Overview {
  found: number;
  from: Record<string, number>;
  /** why the first posts are there */
  first: number;
  kinds: Record<Kind | "tags", number>;
  weight: number;
  learned: boolean;
  up: Weighed[];
  down: Weighed[];
  pred: { trust: number; agreed: number; looks: LooksFit | null; longTrust: number; passTrust: number } | null;
}

/** What the model believes, whatever the post. */
export function overview(q: Explains, first = 100, n = 12): Overview | null {
  const x = q.inside?.();
  if (!x) return null;
  const of = x.learned ? sharesOf(x.ranked, x.taste) : new Map<string, number>();
  const all = [...(x.learned ?? x.weights)].map(([t, w]): Weighed => [t, w * (1 - (of.get(t) ?? 0))]);
  const from: Record<string, number> = {};
  for (const r of x.ranked) {
    const f = x.from.get(r.post.id) ?? "?";
    from[f] = (from[f] ?? 0) + 1;
  }
  const kinds = { tags: 0, twins: 0, looks: 0, try: 0 };
  const head = x.ranked.slice(0, first);
  for (const r of head) kinds[q.kinds?.get(e6Number(r.post.id)) ?? "tags"]++;
  const say = looksOf(x.pred?.looks ?? null);
  return {
    found: x.ranked.length,
    from,
    first: head.length,
    kinds,
    weight: x.quality,
    learned: !!x.learned,
    up: all.filter(([, w]) => w >= NAMED).sort(strongest).slice(0, n),
    down: all.filter(([, w]) => w <= -NAMED).sort(strongest).slice(0, n),
    pred: x.pred ? { trust: x.pred.trust, agreed: x.pred.twins.size, looks: x.pred.looks, longTrust: say?.trust.long ?? 0, passTrust: say?.trust.pass ?? 0 } : null,
  };
}

/** What you did with a post, as Pred mode took it: the last look, and what it said. `limit`: how long is long, there. */
export interface Seen {
  look: Look;
  said: Said;
  /** opened and stayed a while: liked, for less than a long look */
  half: boolean;
  limit: number;
  times: number;
}
let limits: { looks: readonly Look[]; of: ReturnType<typeof longLimits> } | null = null;
export function seen(looks: readonly Look[], id: number): Seen | null {
  const mine = looks.filter((l) => l.id === id);
  const look = mine.at(-1);
  if (!look) return null;
  if (limits?.looks !== looks) limits = { looks, of: longLimits(looks) };
  return { look, said: saysOf(look, limits.of), half: likedBy(look, limits.of) === OPENED, limit: limits.of(look), times: mine.length };
}
