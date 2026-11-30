import type { Env } from "./env";
import { memoryLimiter } from "./limiter";

/** The Worker's numbers (worker/wrangler.jsonc), per minute. */
const MINUTE = 60_000;
const limiters = {
  LOGIN_LIMIT: memoryLimiter(10, MINUTE),
  SIGNIN_CEILING: memoryLimiter(60, MINUTE),
  FAV_LIMIT: memoryLimiter(30, MINUTE),
  ALL_LIMIT: memoryLimiter(600, MINUTE),
};

/**
 * The pass-through's settings from server env (`IB_OFF`, `IB_JAR_KEY`), with this instance's limiters.
 * Production is off until the owner sets `IB_ON=1` (REVIEWS port round 2, code review #1): merging
 * this branch doesn't open the routes there by itself. Dev and previews run as configured.
 */
export function serverEnv(): Env {
  const closed = process.env.VERCEL_ENV === "production" && process.env.IB_ON !== "1";
  return {
    IB_OFF: closed ? "1" : process.env.IB_OFF,
    JAR_KEY: process.env.IB_JAR_KEY,
    ...limiters,
  };
}
