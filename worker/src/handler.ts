/**
 * eLicks21's Inkbunny picture pass-through (docs/inkbunny/PLAN.md §3, ENGINEERING §1). Inkbunny's file
 * host wants an inkbunny.net Referer, so the app's <img>, <video>, Save and zoom go through here:
 *
 *   GET|HEAD /img/<path>  → https://sf.ib.metapix.net/<path>   (+Referer, ranges, streamed)
 *
 * That is all it does. The API and the website (sign-in, heart, sign-out) go through the app's own
 * server (`src/server/ib`, ENGINEERING §1), so no password, sid or cookie ever reaches this Worker.
 * It stores nothing of its own and logs nothing: no KV, no console, logs off in wrangler.jsonc. Thumbnails, screen files
 * and avatars are kept in Cloudflare's edge cache (`EDGE_CACHE`), so the same picture isn't fetched from Inkbunny twice.
 */
import { Busy, FILES, IB_REFERER, UA, patient, type Env, type RateLimit, type Upstream } from "./env";
import { clientKey, originAllowed, refererOrigin } from "./origins";

const IMG_PATH = /^(files|thumbnails|usericons)\/(?:[\w./-]|%[0-9A-Fa-f]{2})+$/;
/**
 * A picture's path (no leading slash): one of Inkbunny's file trees, plain characters or %-escapes,
 * and no `..` or `//`, even once the escapes are decoded. No escaped `%` (`%25`) either: one decode
 * is all the check sees, so a double-escaped `..` would pass it (round 2, attacker #1).
 */
const filePath = (p: string) => {
  if (!IMG_PATH.test(p) || /%25/.test(p)) return false;
  let plain: string;
  try {
    plain = decodeURIComponent(p);
  } catch {
    return false;
  }
  return ![p, plain].some((x) => x.includes("..") || x.includes("//") || x.includes("\\"));
};
const IMG_REQUEST = ["Range", "If-Range", "If-None-Match", "If-Modified-Since"];
const IMG_RESPONSE = ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Cache-Control"];
/** Statuses whose Response must have a null body. */
const NULL_BODY = new Set([101, 204, 205, 304]);
/** Passed-through responses never get sniffed into HTML on the Worker's origin. */
const INERT = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'" };
const METHODS = "GET, HEAD";
/** Inkbunny's file hosts: `sf` answers, and redirects full files to a storage node such as `tx1`. */
const FILE_HOST = /^[a-z0-9-]+\.ib\.metapix\.net$/;
/** Redirects followed, file hosts only. */
const IMG_HOPS = 2;
/** A redirect to follow or refuse (304 Not Modified is an answer, not a redirect). */
const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

/** The pictures kept at the edge: what feeds, the player and avatars show. A file at one of these paths never changes (a new upload is a new name). */
export const EDGE_PATH = /^(thumbnails\/|files\/screen\/|usericons\/)/;
/** A month for a picture; an answer that isn't one (a redirect, a 4xx, a 5xx) is never kept. */
export const EDGE_TTL_S = 30 * 24 * 60 * 60;
/** Cloudflare's own cache for a subrequest (`fetch`'s `cf`): keyed by the upstream URL, so only this Worker reaches it. */
export const EDGE_CACHE = { cacheEverything: true, cacheTtlByStatus: { "200-299": EDGE_TTL_S, "300-599": -1 } } as const;

const over = async (limiter: RateLimit, key: string) => !(await limiter.limit({ key })).success;

export function makeHandler(up: Upstream) {
  return async function handle(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get("Origin");
    const allowed = originAllowed(origin, env);
    const headersFor = (extra: Record<string, string> = {}) => {
      const h = new Headers({ "Cache-Control": "no-store", ...extra });
      h.set("Vary", "Origin");
      if (allowed && origin) h.set("Access-Control-Allow-Origin", origin);
      return h;
    };
    const reply = (status: number, extra?: Record<string, string>) => new Response(null, { status, headers: headersFor(extra) });
    const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: headersFor({ "Content-Type": "application/json" }) });

    try {
      const path = new URL(req.url).pathname;
      if (!path.startsWith("/img/")) return reply(404);
      if (req.method === "OPTIONS") {
        if (!allowed) return reply(403);
        return reply(204, { "Access-Control-Allow-Methods": METHODS, "Access-Control-Allow-Headers": "Range", "Access-Control-Max-Age": "600" });
      }
      // The kill switch: pictures stop, the app shows its "turned off" state and e621 carries on.
      if (env.IB_OFF === "1") return json(503, { result: "off" });
      if (req.method !== "GET" && req.method !== "HEAD") return reply(405, { Allow: METHODS });
      // An allowed Origin (a fetch: Save, the picture probe), or an allowed Referer (<img> and <video>
      // send a Referer but no Origin). Anything else is a hotlink.
      if (!allowed && !originAllowed(refererOrigin(req.headers.get("Referer")), env)) return reply(403);

      const who = clientKey(req.headers.get("CF-Connecting-IP"));
      // Every upstream fetch (the first and each storage redirect) costs the client one request of
      // the limit; spent part way, the picture is busy. Headers later than 10 s: busy.
      const timed = patient(up);
      const metered: Upstream = async (url, init) => {
        if (env.ALL_LIMIT && (await over(env.ALL_LIMIT, who))) throw new Busy(429);
        return timed(url, init);
      };
      return await picture(metered, req, path.slice("/img/".length), allowed, headersFor);
    } catch (e) {
      if (e instanceof Busy) return json(e.status, { result: "busy" });
      // Inkbunny unreachable, a limiter down. Say nothing more: no message, no log.
      return json(502, { result: "upstream" });
    }
  };

  async function picture(up: Upstream, req: Request, rest: string, allowed: boolean, headersFor: (extra?: Record<string, string>) => Headers): Promise<Response> {
    if (!filePath(rest)) return new Response(null, { status: 404, headers: headersFor() });
    // A fresh header set: the browser's Cookie, Authorization and X-Forwarded-* never go on.
    const headers: Record<string, string> = { Referer: IB_REFERER, "User-Agent": UA };
    for (const k of IMG_REQUEST) {
      const v = req.headers.get(k);
      if (v) headers[k] = v;
    }
    // Full files redirect to a storage node: followed, with the same headers, only to another https
    // file host (`*.ib.metapix.net`) and a file path like the one asked for, at most IMG_HOPS times,
    // each hop charged like a request (`metered`). Anything else is refused.
    let url = `${FILES}/${rest}`;
    // thumbnails, screen files and avatars are kept at Cloudflare's edge (a GET, a picture, never an error): a second look
    // at the same grid doesn't go back to Inkbunny (P8, DECISIONS 2026-12-07). Full files (Zoom, Save) are not.
    const edge = req.method === "GET" && EDGE_PATH.test(rest) ? { cf: EDGE_CACHE } : {};
    let r = await up(url, { method: req.method, headers, redirect: "manual", ...edge } as RequestInit);
    for (let hop = 0; isRedirect(r.status); hop++) {
      await r.body?.cancel();
      const loc = r.headers.get("Location");
      let next: URL | null = null;
      try {
        next = loc ? new URL(loc, url) : null;
      } catch {
        next = null;
      }
      if (
        !next ||
        next.href === url ||
        next.protocol !== "https:" ||
        !FILE_HOST.test(next.hostname) ||
        next.port ||
        next.username ||
        next.password ||
        !filePath(next.pathname.slice(1)) ||
        hop >= IMG_HOPS
      )
        return new Response(JSON.stringify({ result: "upstream" }), { status: 502, headers: headersFor({ "Content-Type": "application/json" }) });
      url = next.href;
      r = await up(url, { method: req.method, headers, redirect: "manual" });
    }
    const out = headersFor(INERT);
    // Inkbunny's caching only for a picture (or a range of one, or "unchanged"); a passing 403, 429 or
    // 5xx stays no-store, so a browser never keeps an error (round 2, attacker #2).
    const cacheable = r.status === 200 || r.status === 206 || r.status === 304;
    if (cacheable) out.delete("Cache-Control");
    for (const k of IMG_RESPONSE) {
      const v = r.headers.get(k);
      if (v && (k !== "Cache-Control" || cacheable)) out.set(k, v);
    }
    // The runtime hands us a decoded body: a compressed upstream length would cut it short.
    if (r.headers.get("Content-Encoding")) out.delete("Content-Length");
    if (allowed) out.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, ETag");
    // Streamed straight through: no buffering (10 ms CPU a request).
    return new Response(req.method === "HEAD" || NULL_BODY.has(r.status) ? null : r.body, { status: r.status, headers: out });
  }
}
