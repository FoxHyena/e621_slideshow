// How much a post is like the favorites most like it: what a sum of tag weights can't see, that some tags are liked together, and that a
// person has several tastes. Cosine over tags that weigh more the rarer they are on the site.
import type { Post } from "../../src/lib/e621/types";
import { features } from "../../src/lib/recommend/learn";

type Row = Map<number, number>;

export function nearness(liked: readonly Post[], others: readonly Post[], drop: (t: string) => boolean) {
  const index = new Map<string, number>();
  const df: number[] = [];
  const tagsOf = (p: Post) => [...new Set(features(p))].filter((t) => !drop(t) && !t.startsWith("rating:"));
  for (const p of others) for (const t of tagsOf(p)) {
    let j = index.get(t);
    if (j === undefined) index.set(t, (j = index.size));
    df[j] = (df[j] ?? 0) + 1;
  }
  for (const p of liked) for (const t of tagsOf(p)) if (!index.has(t)) index.set(t, index.size);
  const idf = (j: number) => Math.log((others.length + 1) / ((df[j] ?? 0) + 1));
  const row = (p: Post): Row => {
    const r: Row = new Map();
    let sum = 0;
    for (const t of tagsOf(p)) {
      const j = index.get(t);
      if (j === undefined) continue;
      const v = idf(j);
      r.set(j, v);
      sum += v * v;
    }
    const len = Math.sqrt(sum) || 1;
    for (const [j, v] of r) r.set(j, v / len);
    return r;
  };
  /** the posts with each tag, to look only at those that share one */
  const lists = (posts: readonly Post[]) => {
    const by = new Map<number, [number, number][]>();
    posts.forEach((p, i) => row(p).forEach((v, j) => (by.get(j) ?? by.set(j, []).get(j)!).push([i, v])));
    return { by, n: posts.length };
  };
  const [yes, no] = [lists(liked), lists(others)];
  const top = (r: Row, { by, n }: ReturnType<typeof lists>, k: number) => {
    const sim = new Float64Array(n);
    for (const [j, v] of r) for (const [i, u] of by.get(j) ?? []) sim[i] += v * u;
    // the k most alike, without sorting them all
    const best = new Float64Array(k);
    for (const v of sim) {
      if (v <= best[0]) continue;
      let i = 0;
      while (i + 1 < k && best[i + 1] < v) best[i] = best[++i];
      best[i] = v;
    }
    return best.reduce((a, b) => a + b, 0) / k;
  };
  return (p: Post, k: number, against: number) => {
    const r = row(p);
    return top(r, yes, k) - (against ? against * top(r, no, k) : 0);
  };
}
