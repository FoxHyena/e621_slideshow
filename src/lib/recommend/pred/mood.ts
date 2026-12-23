/**
 * Tonight's mood (docs/pred-mode/GOAL.md §2 E): what you've stopped at in the last few minutes moves what comes next a little, and
 * fades. It never touches what long-term taste learned, and only ever orders posts you haven't come near.
 */
import type { Post } from "../../e621/types";
import { features } from "../learn";
import { percentiles } from "../rank";
import type { Said } from "./looks";
import { mix } from "./mix";

/** The most it adds to or takes from a post's value (blend.ts: taste and quality are 0 to 1 each). */
export const MOOD = 0.25;
/** A look counts half after this many more. */
export const HALF = 15;
/** Looks that said something before it counts in full. */
export const MOOD_FULL = 10;
/** Only this many posts ahead are judged by it: nobody gets further before it's looked at again. */
export const MOOD_FAR = 500;
/** Looks older than this are another mood. */
export const MOOD_MS = 45 * 60_000;
const SAYS = { fav: 2, long: 1, pass: -0.3, no: -2 };

export interface Felt {
  feats: readonly string[];
  said: Said;
  /** how surely a long look says it (looks.ts `likedBy`); 1 when missing */
  much?: number;
  /** favorited, saved or shared: said on purpose, whatever this person's looks are worth */
  fav: boolean;
  /** said no to */
  no?: boolean;
}

/**
 * What tonight says of each tag, oldest look first; `n` looks said something. `sure`: how far this person's looks have been worth going
 * by so far (model.ts), 1 while nobody knows. It holds back the looks alone: what was said on purpose (a favorite, a save, a no) counts whole.
 */
export function moodOf(felt: readonly Felt[], sure = 1): { n: number; tags: Map<string, number>; sure: number } {
  const says = felt.filter((f) => f.said || f.fav || f.no);
  // stopping at everything alike says nothing about which: a mood takes one look in four that wasn't a long one
  const other = felt.filter((f) => !f.fav && f.said !== "long").length;
  const worth = sure * Math.min(1, (4 * other) / (felt.length || 1));
  const meant = says.filter((f) => f.fav || f.no).length;
  // (on their own the looks are only held back as a whole, by `sure`)
  const look = meant ? worth : 1;
  const tags = new Map<string, number>();
  says.forEach((f, i) => {
    const w = (f.no ? SAYS.no : f.fav ? SAYS.fav : look * SAYS[f.said!] * (f.said === "long" ? (f.much ?? 1) : 1)) * 0.5 ** ((says.length - 1 - i) / HALF);
    for (const t of new Set(f.feats)) tags.set(t, (tags.get(t) ?? 0) + w);
  });
  return { n: says.length, tags, sure: says.length ? (meant + worth * (says.length - meant)) / says.length : 0 };
}

/**
 * `rest`, the part of a list nobody has come near, in tonight's order: `value` is what ranked each post, `before` the posts shown just
 * ahead of it (an artist's cap goes on across the join), `tries` those of it that are tries.
 */
export function inMood(
  rest: readonly Post[],
  value: (p: Post) => number,
  mood: ReturnType<typeof moodOf>,
  { before = [], pinned, tries = [], w = MOOD }: { before?: readonly Post[]; pinned?: ReadonlySet<string>; tries?: readonly Post[]; w?: number } = {},
): Post[] {
  if (!mood.n || !mood.sure || rest.length < 2) return [...rest];
  const ahead = rest.slice(0, MOOD_FAR);
  const feats = ahead.map(features);
  const df = new Map<string, number>();
  for (const f of feats) for (const t of f) if (mood.tags.has(t)) df.set(t, (df.get(t) ?? 0) + 1);
  // a tag most of the list has says nothing about which of it
  const rare = (t: string) => Math.log(ahead.length / df.get(t)!);
  const score = percentiles(feats.map((f) => f.reduce((s, t) => s + (mood.tags.has(t) ? mood.tags.get(t)! * rare(t) : 0), 0) / Math.sqrt(f.length || 1)));
  const full = mood.sure * Math.min(1, mood.n / MOOD_FULL);
  const order = ahead
    .map((p, i) => ({ p, v: value(p) + w * full * (score[i] - 0.5), i }))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .map((x) => x.p);
  return mix([...order, ...rest.slice(MOOD_FAR)], { pinned, tries, before }).posts;
}
