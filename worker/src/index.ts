/**
 * eLicks21's Inkbunny pass-through (docs/inkbunny/PLAN.md §3). Inkbunny sends no CORS headers and its
 * file host wants an inkbunny.net Referer, so the app talks to Inkbunny through here:
 *
 *   POST /api/<script>.php  → https://inkbunny.net/api_<script>.php   (8 read scripts + login/logout)
 *   GET  /img/<path>        → https://sf.ib.metapix.net/<path>        (+Referer, ranges, streamed)
 *   POST /web/login         → the website sign-in, for the heart       (returns the session cookies)
 *   POST /web/fav           → the website's favorite form
 *
 * It stores nothing and logs nothing: no KV, no console, logs off in wrangler.jsonc. Passwords, sids
 * and website cookies pass through in POST bodies and are forgotten.
 */
import { parseJar } from "./cookies";
import { FILES, IB, IB_REFERER, UA, type Env, type Upstream } from "./env";
import { originAllowed, refererOrigin } from "./origins";
import { webFav, webLogin } from "./web";

export const SCRIPTS = new Set([
  "login",
  "logout",
  "search",
  "submissions",
  "watchlist",
  "userrating",
  "search_autosuggest",
  "username_autosuggest",
]);
const IMG_PATH = /^(files|thumbnails|usericons)\/[\w./-]+$/;
/** Inkbunny API and form bodies are a few hundred bytes; 100 ids or 50 hashes stay far under this. */
export const BODY_MAX = 16 * 1024;
const IMG_REQUEST = ["Range", "If-None-Match", "If-Modified-Since"];
const IMG_RESPONSE = ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Cache-Control"];
const FORM_TYPE = /^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i;
const SUBMISSION_ID = /^[1-9]\d{0,9}$/;

type Route = "api" | "img" | "web";
const routeOf = (path: string): Route | null =>
  path.startsWith("/api/") ? "api" : path.startsWith("/img/") ? "img" : path === "/web/login" || path === "/web/fav" ? "web" : null;
/** A redirect to refuse (304 Not Modified is an answer, not a redirect). */
const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

/** The request body, or null when it's over BODY_MAX. */
async function bodyOf(req: Request): Promise<ArrayBuffer | null> {
  const declared = Number(req.headers.get("Content-Length") ?? 0);
  if (declared > BODY_MAX) return null;
  const buf = await req.arrayBuffer();
  return buf.byteLength > BODY_MAX ? null : buf;
}

export function makeHandler(up: Upstream) {
  return async function handle(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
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

    const route = routeOf(path);
    if (!route) return reply(404);
    const methods = route === "img" ? "GET, HEAD" : "POST";
    if (req.method === "OPTIONS") {
      if (!allowed) return reply(403);
      return reply(204, { "Access-Control-Allow-Methods": methods, "Access-Control-Allow-Headers": "Content-Type, Range", "Access-Control-Max-Age": "600" });
    }
    // The kill switch: everything rests, the app shows "Inkbunny is resting" and e621 carries on.
    if (env.IB_OFF === "1") return json(503, { result: "off" });
    if (!methods.split(", ").includes(req.method)) return reply(405, { Allow: methods });
    // API and website routes need an allowed Origin; pictures also take an allowed Referer, since
    // <img> and <video> send a Referer but no Origin.
    if (!allowed && !(route === "img" && originAllowed(refererOrigin(req.headers.get("Referer")), env))) return reply(403);

    const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
    const strict = path === "/api/login.php" || path === "/web/login" ? env.LOGIN_LIMIT : path === "/web/fav" ? env.FAV_LIMIT : undefined;
    for (const limiter of [env.ALL_LIMIT, strict]) {
      if (limiter && !(await limiter.limit({ key: ip })).success) return json(429, { result: "busy" });
    }

    try {
      if (route === "img") {
        const rest = path.slice("/img/".length);
        if (!IMG_PATH.test(rest) || rest.includes("..") || rest.includes("//")) return reply(404);
        // A fresh header set: the browser's Cookie, Authorization and X-Forwarded-* never go on.
        const headers: Record<string, string> = { Referer: IB_REFERER, "User-Agent": UA };
        for (const k of IMG_REQUEST) {
          const v = req.headers.get(k);
          if (v) headers[k] = v;
        }
        const r = await up(`${FILES}/${rest}`, { method: req.method, headers, redirect: "manual" });
        if (isRedirect(r.status)) {
          await r.body?.cancel();
          return json(502, { result: "upstream" });
        }
        const out = headersFor();
        out.delete("Cache-Control");
        for (const k of IMG_RESPONSE) {
          const v = r.headers.get(k);
          if (v) out.set(k, v);
        }
        if (allowed) out.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, ETag");
        // Streamed straight through: no buffering (10 ms CPU a request).
        return new Response(req.method === "HEAD" ? null : r.body, { status: r.status, headers: out });
      }

      const body = await bodyOf(req);
      if (!body) return reply(413);
      const type = req.headers.get("Content-Type") ?? "";

      if (route === "api") {
        const m = /^\/api\/([a-z_]+)\.php$/.exec(path);
        if (!m || !SCRIPTS.has(m[1])) return reply(404);
        const r = await up(`${IB}/api_${m[1]}.php`, {
          method: "POST",
          headers: { "Content-Type": type || "application/x-www-form-urlencoded", "User-Agent": UA, Accept: "application/json" },
          body,
          redirect: "manual",
        });
        if (isRedirect(r.status)) {
          await r.body?.cancel();
          return json(502, { result: "upstream" });
        }
        return new Response(r.body, { status: r.status, headers: headersFor({ "Content-Type": r.headers.get("Content-Type") ?? "application/json" }) });
      }

      // The website routes: form fields in, a small JSON result out. No Set-Cookie ever reaches the
      // browser; the session's cookies travel in the JSON body to the app, and back in a POST body.
      if (!FORM_TYPE.test(type)) return reply(415);
      const form = await new Response(body, { headers: { "Content-Type": type } }).formData();
      const field = (k: string) => {
        const v = form.get(k);
        return typeof v === "string" ? v : "";
      };
      if (path === "/web/login") {
        const username = field("username");
        const password = field("password");
        if (!username || username.length > 64 || !password || password.length > 256) return json(400, { result: "bad-request" });
        return json(200, await webLogin(up, username, password));
      }
      const id = field("submission_id");
      const action = field("action");
      const jar = parseJar(field("cookie"));
      if (!SUBMISSION_ID.test(id) || (action !== "add" && action !== "remove") || !jar) return json(400, { result: "bad-request" });
      return json(200, await webFav(up, jar, id, action === "add"));
    } catch {
      // Inkbunny unreachable, or a redirect off its host (OffHost). Say nothing more: no message, no log.
      return json(502, { result: "upstream" });
    }
  };
}

const handle = makeHandler((input, init) => fetch(input, init));
export default {
  fetch: (req: Request, env: Env) => handle(req, env),
};
