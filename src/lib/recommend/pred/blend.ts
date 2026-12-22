/** Pred mode's order, the lab's and the app's alike (docs/pred-mode/ENGINEERING.md "Ranking"): today's two reasons, and your twins'. */
import type { Post } from "../../e621/types";
import { cohortQuality, percentiles } from "../rank";
import { e6Number } from "@/lib/ib/ids";

export interface Weights {
  quality: number;
  twins: number;
}

/** Your twins' backing of each post, 0 to 1. The root keeps one post everybody has from flattening the rest. */
export function backing(posts: readonly Pick<Post, "id">[], votes: ReadonlyMap<number, number>): number[] {
  const v = posts.map((p) => votes.get(e6Number(p.id)) ?? 0);
  const top = Math.max(0, ...v);
  return v.map((x) => (top ? Math.sqrt(x / top) : 0));
}

/** Each post's value: how well it fits you, how well it's doing for its age, and how many like you have it. */
export function blend(posts: Post[], taste: (p: Post) => number, votes: ReadonlyMap<number, number>, w: Weights): number[] {
  const tastes = percentiles(posts.map(taste));
  const quality = cohortQuality(posts);
  const back = backing(posts, votes);
  return posts.map((_, i) => tastes[i] + w.quality * quality[i] + w.twins * back[i]);
}
