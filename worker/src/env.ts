/** The Cloudflare Rate Limiting binding (developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit). */
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** wrangler.jsonc `vars` and `ratelimits`. Sign-ins refuse to run without LOGIN_LIMIT and SIGNIN_CEILING, website routes without a usable JAR_KEY. */
export interface Env {
  ALLOWED_ORIGINS?: string;
  PREVIEW_ORIGIN_RE?: string;
  LAN_ORIGIN_RE?: string;
  IB_OFF?: string;
  /** secret (`wrangler secret put JAR_KEY`): 32 random bytes, base64, sealing the website session */
  JAR_KEY?: string;
  /** per client IP, and per member username, on sign-ins */
  LOGIN_LIMIT?: RateLimit;
  /** all member sign-ins together (one key): a ceiling on the Worker as a login relay */
  SIGNIN_CEILING?: RateLimit;
  FAV_LIMIT?: RateLimit;
  ALL_LIMIT?: RateLimit;
}

/** The upstream fetch: the global one in the Worker, a fake in tests. */
export type Upstream = (input: string, init: RequestInit) => Promise<Response>;

export const IB = "https://inkbunny.net";
export const FILES = "https://sf.ib.metapix.net";
/** Inkbunny's file host answers 403 to any request that doesn't come from an inkbunny.net page. */
export const IB_REFERER = "https://inkbunny.net/";
export const UA = "eLicks21-pass-through/1";

/**
 * Wait before trying an empty answer again: through Cloudflare, Inkbunny's empty 200s come in runs, so
 * an immediate retry tends to meet the same. Wall time only; no CPU is spent waiting.
 */
export const RETRY_PAUSE_MS = 150;
export const pause = (attempt: number) => new Promise<void>((done) => setTimeout(done, RETRY_PAUSE_MS * attempt));

/**
 * The request has to stop and the app shows "Inkbunny is resting": a limit spent part way (429), or
 * Inkbunny too slow to start its answer (503).
 */
export class Busy extends Error {
  constructor(readonly status: 429 | 503) {
    super("busy");
  }
}
/** How long the first chunk of an answer may take before the Worker gives up on it. */
export const FIRST_CHUNK_MS = 10_000;
/** `p`, or Busy(503) when it takes longer than `ms`. */
export async function inTime<T>(p: Promise<T>, ms = FIRST_CHUNK_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Busy(503)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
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
/** Zero-length chunks skipped before the first real one; past this the answer counts as empty. */
const ZERO_CHUNKS_MAX = 8;

/**
 * The body, or null when it is empty, read no further than its first chunk: an empty answer can be
 * told apart without buffering the rest, which streams on as before. A first chunk that takes longer
 * than `ms` throws Busy(503); more than ZERO_CHUNKS_MAX empty chunks in a row count as empty.
 */
export async function nonEmpty(body: ReadableStream<Uint8Array> | null, ms = FIRST_CHUNK_MS): Promise<ReadableStream<Uint8Array> | null> {
  if (!body) return null;
  const reader = body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Busy(503)), ms);
  });
  let first: ReadableStreamReadResult<Uint8Array>;
  try {
    first = await Promise.race([reader.read(), late]);
    for (let zeros = 0; !first.done && first.value.byteLength === 0; zeros++) {
      if (zeros >= ZERO_CHUNKS_MAX) {
        await reader.cancel();
        return null;
      }
      first = await Promise.race([reader.read(), late]);
    }
  } catch (e) {
    reader.cancel().catch(() => undefined);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (first.done) return null;
  const head = first.value;
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(head);
    },
    async pull(c) {
      const { done, value } = await reader.read();
      if (done) c.close();
      else c.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/** Every `Set-Cookie` of a response (`getSetCookie`, in workerd and Node alike). */
export function setCookiesOf(h: Headers): string[] {
  const x = h as Headers & { getSetCookie?: () => string[] };
  if (typeof x.getSetCookie === "function") return x.getSetCookie();
  const one = h.get("Set-Cookie");
  return one ? [one] : [];
}
