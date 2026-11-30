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
 * The body, or null when it is empty, read no further than its first chunk: an empty answer can be
 * told apart without buffering the rest, which streams on as before.
 */
export async function nonEmpty(body: ReadableStream<Uint8Array> | null): Promise<ReadableStream<Uint8Array> | null> {
  if (!body) return null;
  const reader = body.getReader();
  let first = await reader.read();
  while (!first.done && first.value.byteLength === 0) first = await reader.read();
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
