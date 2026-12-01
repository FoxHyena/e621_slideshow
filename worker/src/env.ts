/** The Cloudflare Rate Limiting binding (developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit). */
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** wrangler.jsonc `vars` and `ratelimits`. */
export interface Env {
  ALLOWED_ORIGINS?: string;
  PREVIEW_ORIGIN_RE?: string;
  LAN_ORIGIN_RE?: string;
  IB_OFF?: string;
  /** every picture fetch, per client */
  ALL_LIMIT?: RateLimit;
}

/** The upstream fetch: the global one in the Worker, a fake in tests. */
export type Upstream = (input: string, init: RequestInit) => Promise<Response>;

export const FILES = "https://sf.ib.metapix.net";
/** Inkbunny's file host answers 403 to any request that doesn't come from an inkbunny.net page. */
export const IB_REFERER = "https://inkbunny.net/";
export const UA = "eLicks21-pass-through/1";

/**
 * The request has to stop and the app's picture probe reads "Inkbunny asked us to slow down": a limit
 * spent part way (429), or Inkbunny too slow to start its answer (503).
 */
export class Busy extends Error {
  constructor(readonly status: 429 | 503) {
    super("busy");
  }
}
/** How long an answer's headers may take before the Worker gives up on it. */
export const FIRST_CHUNK_MS = 10_000;
/**
 * `up`, giving up with Busy(503) when an answer's headers take longer than `ms`. Only the wait for
 * the headers is timed: a picture's body may stream for as long as it takes.
 */
export function patient(up: Upstream, ms = FIRST_CHUNK_MS): Upstream {
  return async (url, init) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    try {
      return await up(url, { ...init, signal: ac.signal });
    } catch (e) {
      if (ac.signal.aborted) throw new Busy(503);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
}
