/** Small statistics for the lab and the scoreboard. */
export const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const sd = (xs: readonly number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0;
};

/** A repeatable random number generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The middle 90% of the mean when the accounts are drawn again with replacement (one number per account). */
export function bootstrap90(xs: readonly number[], rounds = 4000, seed = 7): [number, number] {
  if (!xs.length) return [0, 0];
  const rnd = seeded(seed);
  const means = Array.from({ length: rounds }, () => {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(rnd() * xs.length)];
    return s / xs.length;
  }).sort((a, b) => a - b);
  return [means[Math.floor(rounds * 0.05)], means[Math.ceil(rounds * 0.95) - 1]];
}

export type Verdict = "proven" | "unproven" | "worse";
export interface Gain {
  /** each account's gain over the baseline */
  gains: number[];
  /** how much the baseline's own average moves between random samples */
  noise: number;
}
/** GOAL.md §4's bar: `main` is the top 20 on 30 days, `others` the scores that mustn't drop past the noise. */
export function verdict(main: Gain, others: readonly Gain[]): Verdict {
  if ([main, ...others].some((g) => mean(g.gains) < -g.noise)) return "worse";
  return bootstrap90(main.gains)[0] > 0 ? "proven" : "unproven";
}
