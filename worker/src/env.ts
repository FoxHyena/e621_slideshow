/** The Cloudflare Rate Limiting binding (developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit). */
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** wrangler.jsonc `vars` and `ratelimits`. A missing limiter (local `wrangler dev`) counts as no limit. */
export interface Env {
  ALLOWED_ORIGINS?: string;
  PREVIEW_ORIGIN_RE?: string;
  LAN_ORIGIN_RE?: string;
  IB_OFF?: string;
  LOGIN_LIMIT?: RateLimit;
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

/** Every `Set-Cookie` of a response: `getAll` in the Workers runtime, `getSetCookie` elsewhere. */
export function setCookiesOf(h: Headers): string[] {
  const x = h as Headers & { getAll?: (name: string) => string[]; getSetCookie?: () => string[] };
  if (typeof x.getSetCookie === "function") return x.getSetCookie();
  if (typeof x.getAll === "function") return x.getAll("Set-Cookie");
  const one = h.get("Set-Cookie");
  return one ? [one] : [];
}
