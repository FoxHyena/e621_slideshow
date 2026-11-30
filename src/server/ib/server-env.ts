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

/** The pass-through's settings from server env (`IB_OFF`, `IB_JAR_KEY`), with this instance's limiters. */
export function serverEnv(): Env {
  return {
    IB_OFF: process.env.IB_OFF,
    JAR_KEY: process.env.IB_JAR_KEY,
    ...limiters,
  };
}
