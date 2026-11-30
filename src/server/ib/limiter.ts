import type { RateLimit } from "./env";

/** Keys kept at most; past this the oldest window is dropped first (a burst of keys can't grow memory). */
const KEYS_MAX = 10_000;

/**
 * A fixed-window limiter in this function instance's memory (PLAN §3b): `limit` of each key per
 * `periodMs`. Weaker than Cloudflare's binding, since each instance counts on its own, and a cold start
 * forgets; QUESTIONS Q9 is where a shared store would come in. Same interface, so it can be swapped.
 */
export function memoryLimiter(
  limit: number,
  periodMs: number,
  now: () => number = Date.now,
): RateLimit {
  const windows = new Map<string, { count: number; until: number }>();
  return {
    async limit({ key }) {
      const t = now();
      let w = windows.get(key);
      if (!w || w.until <= t) {
        windows.delete(key);
        if (windows.size >= KEYS_MAX) {
          for (const [k, v] of windows) if (v.until <= t) windows.delete(k);
          while (windows.size >= KEYS_MAX)
            windows.delete(windows.keys().next().value as string);
        }
        w = { count: 0, until: t + periodMs };
        windows.set(key, w);
      }
      w.count++;
      return { success: w.count <= limit };
    },
  };
}
