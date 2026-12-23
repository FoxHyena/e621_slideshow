/** Pred mode's order, the lab's and the app's alike (docs/pred-mode/ENGINEERING.md "Ranking"): today's two reasons, and your twins'. */
import type { Post } from "../../e621/types";
import { cohortQuality, percentiles } from "../rank";
import { e6Number } from "@/lib/ib/ids";

export interface Weights {
  quality: number;
  twins: number;
  /** what your looks taught, at full strength */
  long: number;
  pass: number;
}
/** Taste is 1. How each was settled: docs/pred-mode/LAB.md. Quality is Tune's Taste ↔ Popular. */
export const BLEND: Omit<Weights, "quality"> = { twins: 0.5, long: 0.5, pass: 0.5 };

/**
 * How much of Tune's popularity weight Pred mode goes by: people favorite what fits them more than what everyone does, most of all while
 * a post is new (LAB.md, W: 30 people it wasn't chosen on). Plain For You keeps it whole.
 */
export const POPULAR = { week: 0.25, older: 0.5 };
/** (a day over the week: it was a week when the search went out) */
const WEEK_MS = 8 * 86_400_000;
export const popularShare = (posts: readonly Pick<Post, "created_at">[], now: number): number =>
  posts.every((p) => now - Date.parse(p.created_at) <= WEEK_MS) ? POPULAR.week : POPULAR.older;

/** What an artist you follow adds to a post, and one you snoozed takes away while it lasts. Yours to say, so not learned; small, as nothing can test it. */
export const ARTIST = { follow: 0.2, snooze: -0.3 };

/** What the looks say of a post: how likely a long look is, and a pass; `trust` in each, 0 to 1, grows with how many there are and how well they foretell each other. */
export interface LooksSay {
  trust: { long: number; pass: number };
  long: (p: Post) => number;
  pass: (p: Post) => number;
}

/**
 * How far your twins agree on a post, 0 to 1. One of them having it says nothing (in the lab it was no likelier to be a favorite than one
 * nobody had); each one more does, up to AGREE_FULL.
 */
export const AGREE_FULL = 6;
export const agreed = (n: number, full = AGREE_FULL): number => Math.min(1, Math.max(0, (n - 1) / (full - 1)));

/** What each reason adds to a post's value. */
export interface Parts {
  /** 0 to 1, among the posts of this list */
  taste: number;
  /** how it's doing for its age, 0 to 1, not yet weighed */
  quality: number;
  twins: number;
  looks: number;
  /** you follow who made it, or snoozed them (`ARTIST`) */
  artist: number;
  value: number;
}

/** How well each post fits you, how well it's doing for its age, how many like you have it (`twins`: how many, by post), and your looks. */
export function blendParts(posts: Post[], taste: (p: Post) => number, twins: ReadonlyMap<number, number>, w: Weights, looks?: LooksSay | null, artist: (p: Post) => number = () => 0): Parts[] {
  const tastes = percentiles(posts.map(taste));
  const quality = cohortQuality(posts);
  const long = looks?.trust.long ? percentiles(posts.map(looks.long)) : null;
  const pass = looks?.trust.pass ? percentiles(posts.map(looks.pass)) : null;
  return posts.map((p, i) => {
    const t = w.twins * agreed(twins.get(e6Number(p.id)) ?? 0);
    const l = (long ? looks!.trust.long * w.long * long[i] : 0) - (pass ? looks!.trust.pass * w.pass * pass[i] : 0);
    const a = artist(p);
    return { taste: tastes[i], quality: quality[i], twins: t, looks: l, artist: a, value: tastes[i] + w.quality * quality[i] + t + l + a };
  });
}

/** Each post's value. */
export const blend = (...a: Parameters<typeof blendParts>): number[] => blendParts(...a).map((p) => p.value);
