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

/** Your twins' backing of each post, 0 to 1. The root keeps one post everybody has from flattening the rest. */
export function backing(posts: readonly Pick<Post, "id">[], votes: ReadonlyMap<number, number>): number[] {
  const v = posts.map((p) => votes.get(e6Number(p.id)) ?? 0);
  const top = Math.max(0, ...v);
  return v.map((x) => (top ? Math.sqrt(x / top) : 0));
}

/** Each post's value: how well it fits you, how well it's doing for its age, and how many like you have it. */
export function blend(posts: Post[], taste: (p: Post) => number, votes: ReadonlyMap<number, number>, w: Weights, looks?: LooksSay | null): number[] {
  const tastes = percentiles(posts.map(taste));
  const quality = cohortQuality(posts);
  const back = backing(posts, votes);
  const base = posts.map((_, i) => tastes[i] + w.quality * quality[i] + w.twins * back[i]);
  if (!looks?.trust) return base;
  const long = percentiles(posts.map(looks.long));
  const pass = percentiles(posts.map(looks.pass));
  return base.map((v, i) => v + looks.trust * (w.long * long[i] - w.pass * pass[i]));
}
