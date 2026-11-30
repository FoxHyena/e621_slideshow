import type { Env } from "./env";

/**
 * Which pages may use the Worker (PLAN §3 "Who gets in"). Hygiene, not security: a non-browser client
 * can send any Origin it likes. The regexes come from config and are anchored here.
 */
export function originAllowed(origin: string | null, env: Env): boolean {
  if (!origin || origin === "null") return false;
  const exact = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (exact.includes(origin)) return true;
  return [env.PREVIEW_ORIGIN_RE, env.LAN_ORIGIN_RE].some((re) => !!re && new RegExp(`^(?:${re})$`).test(origin));
}

/** The origin of a Referer, or null when there is none or it doesn't parse. */
export function refererOrigin(referer: string | null): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}
