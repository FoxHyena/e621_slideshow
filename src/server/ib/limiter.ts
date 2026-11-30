import type { RateLimit } from "./env";

/**
 * Keys kept at most, so a burst of new keys can't grow memory. When full of live windows, a new key is
 * refused (fail closed) rather than dropping a live window, which would reset its count (REVIEWS port
 * round 1: an attacker with many IPv6 /64s could otherwise reset a username's limit).
 */
export const KEYS_MAX = 10_000;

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
          if (windows.size >= KEYS_MAX) return { success: false };
        }
        w = { count: 0, until: t + periodMs };
        windows.set(key, w);
      }
      w.count++;
      return { success: w.count <= limit };
    },
  };
}
