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

/** What the looks say of a post: how likely a long look is, and a pass; `trust` 0 to 1 grows with how many there are. */
export interface LooksSay {
  trust: number;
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
  value: number;
}

/** How well each post fits you, how well it's doing for its age, how many like you have it (`twins`: how many, by post), and your looks. */
export function blendParts(posts: Post[], taste: (p: Post) => number, twins: ReadonlyMap<number, number>, w: Weights, looks?: LooksSay | null): Parts[] {
  const tastes = percentiles(posts.map(taste));
  const quality = cohortQuality(posts);
  const long = looks?.trust ? percentiles(posts.map(looks.long)) : null;
  const pass = looks?.trust ? percentiles(posts.map(looks.pass)) : null;
  return posts.map((p, i) => {
    const t = w.twins * agreed(twins.get(e6Number(p.id)) ?? 0);
    const l = long && pass ? looks!.trust * (w.long * long[i] - w.pass * pass[i]) : 0;
    return { taste: tastes[i], quality: quality[i], twins: t, looks: l, value: tastes[i] + w.quality * quality[i] + t + l };
  });
}

/** Each post's value. */
export const blend = (...a: Parameters<typeof blendParts>): number[] => blendParts(...a).map((p) => p.value);
