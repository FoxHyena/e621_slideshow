/**
 * eLicks21's Inkbunny pass-through, in the app (docs/inkbunny/PLAN.md §3b): the reviewed Worker code
 * without its picture route, which stays on the Worker. Inkbunny ends sessions used through
 * Cloudflare, not ones from here (TESTING, Q8). The Worker kept only pictures from d0f1c35 on; its
 * earlier code is `git show d0f1c35~1:worker/src/index.ts`. Same-origin routes:
 *
 *   POST /ib/api/<script>.php  → https://inkbunny.net/api_<script>.php   (8 read scripts + login/logout)
 *   POST /ib/web/login         → the website sign-in, for the heart       (returns the session, sealed)
 *   POST /ib/web/fav           → the website's favorite form              (takes the sealed session)
 *   POST /ib/web/watch         → the website's watch / unwatch call       (takes the sealed session)
 *   POST /ib/web/logout        → the website's sign-out link              (takes the sealed session)
 *
 * It stores nothing and logs nothing. Passwords, sids and website cookies pass through in POST bodies
 * and are forgotten.
 */
import { parseJar } from "./cookies";
import { clientIp, clientKey } from "./client";
import {
  Busy,
  FIRST_CHUNK_MS,
  Slow,
  IB,
  UA,
  inTime,
  nonEmpty,
  patient,
  pause,
  type Env,
  type RateLimit,
  type Upstream,
} from "./env";
import { keyUsable, seal, unseal } from "./seal";
import { MEMBER_NAME, webFav, webLogin, webLogout, webWatch } from "./web";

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
/** Inkbunny API and form bodies are a few hundred bytes; 100 ids or 50 hashes stay far under this. */
export const BODY_MAX = 16 * 1024;
const FORM_TYPE =
  /^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i;
const SUBMISSION_ID = /^[1-9]\d{0,9}$/;
/** Statuses whose Response must have a null body. */
const NULL_BODY = new Set([101, 204, 205, 304]);
/** Passed-through responses never get sniffed into HTML on the app's origin. */
const INERT = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
};

type Route = "api" | "web";
/** The app serves these under `/ib`; the rest of the handler reads the path without it. */
export const PREFIX = "/ib";
const routeOf = (path: string): Route | null =>
  path.startsWith("/api/")
    ? "api"
    : ["/web/login", "/web/fav", "/web/watch", "/web/logout"].includes(path)
      ? "web"
      : null;
/**
 * Tries per API call. Through Cloudflare, Inkbunny sometimes answers 200 with an empty body (Gate 0,
 * live: about 4 in 10 calls; not seen in 4 direct tries from home); a later try usually goes through.
 * Each extra try is charged to the client's limits like a request of its own. `logout` is sent once:
 * an empty answer to it is "slow", and the app's next sign-out finds the sid already gone or not.
 * Two tries, each with `API_TRY_MS` for its headers and first chunk together: a slow Inkbunny costs the
 * app's lane about 16 s, not the minute three tries of 10 + 10 s took (DECISIONS 2026-12-07).
 */
export const API_TRIES = 2;
/** One API try's headers and first chunk, together. Inkbunny's API answers in about half a second (PLAN P12). */
export const API_TRY_MS = 8_000;
/**
 * How long a request may keep starting new fetches upstream (REVIEWS port round 1, code review #4).
 * Before a website form is posted: SOFT_MS, then busy, so nothing is left half done. After: the
 * follow-ups that finish a sign-in or heart run until HARD_MS. Each fetch already in flight can take
 * 10 s for headers and 10 s for its body more, so the route's `maxDuration` (300 s) is never reached:
 * the app gets `{result:"busy"}`, never the platform's bare 504.
 */
export const SOFT_MS = 45_000;
export const HARD_MS = 270_000;
/** A redirect to refuse (304 Not Modified is an answer, not a redirect). */
const isRedirect = (status: number) =>
  [301, 302, 303, 307, 308].includes(status);

/**
 * The request body, read with a running count so a chunked body can't be buffered past BODY_MAX, and
 * all of it within 10 s (`inTime`: Busy 503; the body is cancelled), so a trickled body can't hold
 * the function (REVIEWS port round 2, attacker M1).
 */
async function bodyOf(req: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(req.headers.get("Content-Length") ?? 0);
  if (declared > BODY_MAX) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  const all = async (): Promise<boolean> => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return true;
      n += value.byteLength;
      if (n > BODY_MAX) return false;
      chunks.push(value);
    }
  };
  let whole: boolean;
  try {
    whole = await inTime(all());
  } catch (e) {
    void reader.cancel().catch(() => undefined);
    throw e;
  }
  if (!whole) {
    await reader.cancel().catch(() => undefined);
    return null;
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** The form fields of a buffered body, or null when it isn't a form. */
async function formOf(
  body: Uint8Array<ArrayBuffer>,
  type: string,
): Promise<FormData | null> {
  if (!FORM_TYPE.test(type)) return null;
  try {
    return await new Response(body, {
      headers: { "Content-Type": type },
    }).formData();
  } catch {
    return null;
  }
}
const fieldOf = (form: FormData | null, k: string) => {
  const v = form?.get(k);
  return typeof v === "string" ? v : "";
};

/**
 * A sign-in's one username and one password, or null when the form holds anything else (REVIEWS Gate 0
 * round 2, #1). PHP reads the last of duplicate fields and trims leading spaces off field names, so a
 * second `username` the Worker didn't key on could dodge the per-username limit. Exactly these two
 * fields, once each; the username trimmed. The API sign-in's body is rebuilt from them.
 */
function credentialsOf(
  form: FormData | null,
): { username: string; password: string } | null {
  if (!form) return null;
  const names = [...form.keys()];
  if (
    names.length !== 2 ||
    form.getAll("username").length !== 1 ||
    form.getAll("password").length !== 1
  )
    return null;
  const u = form.get("username");
  const password = form.get("password");
  if (typeof u !== "string" || typeof password !== "string") return null;
  const username = u.trim();
  if (
    !username ||
    username.length > 64 ||
    password.length > 256 ||
    /[\x00-\x1f\x7f]/.test(username)
  )
    return null;
  return { username, password };
}
/** Letters NFKD leaves whole, spelled as a collation would compare them. */
const FOLD: Record<string, string> = {
  ß: "ss",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  æ: "ae",
  œ: "oe",
  þ: "th",
  ħ: "h",
  ı: "i",
  ŀ: "l",
  ŧ: "t",
};
/** A decimal digit of any script as its ASCII digit (each script's digits are a run of ten, 0 first). */
function asciiDigit(d: string): string {
  let cp = d.codePointAt(0)!;
  let n = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1))) {
    cp--;
    n++;
  }
  return String(n % 10);
}
/**
 * The name as the limiter sees it: a skeleton that over-merges rather than under-merges, whatever
 * Inkbunny's own name matching is (REVIEWS Gate 0 rounds 3, 4): compatibility forms split, accents and
 * invisible characters dropped, letters like ß and ø spelled out, every script's digits as ASCII, case
 * folded, only letters and digits kept. A name with none of those keys on itself, not on "".
 */
export const foldName = (username: string): string => {
  const skeleton = username
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/[ßøłđðæœþħıŀŧ]/g, (c) => FOLD[c])
    .replace(/\p{Nd}/gu, asciiDigit)
    .replace(/[^\p{L}\p{N}]/gu, "");
  return skeleton || `=${username.normalize("NFKC").trim().toLowerCase()}`;
};
/**
 * The guest, exactly (REVIEWS Gate 0 round 4, #2): never the skeleton, which would also call `guest_`
 * or `G.u.e.s.t` the guest and let those members skip the per-name limit.
 */
const isGuest = (username: string) =>
  username.normalize("NFKC").trim().toLowerCase() === "guest";

/** A short hash of a username, so the rate limiter never sees the name itself. */
async function nameKey(username: string): Promise<string> {
  const d = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(foldName(username)),
    ),
  );
  return `user:${[...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const over = async (limiter: RateLimit, key: string) =>
  !(await limiter.limit({ key })).success;

export function makeHandler(up: Upstream) {
  return async function handle(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Same-origin only: the app's own pages (hygiene, not security; a non-browser client can send any
    // Origin it likes). No CORS headers at all. The page's own origin is the host it asked for: a server
    // bound to 0.0.0.0 (`next start -H 0.0.0.0`, the LAN test) sees its request URL as http://0.0.0.0:<port>,
    // while the browser's Origin names localhost or the LAN address it typed.
    const origin = req.headers.get("Origin");
    const host = req.headers.get("Host");
    const allowed = origin !== null && (origin === url.origin || (host !== null && origin === `${url.protocol}//${host}`));
    const headersFor = (extra: Record<string, string> = {}) =>
      new Headers({ "Cache-Control": "no-store", ...extra });
    const reply = (status: number, extra?: Record<string, string>) =>
      new Response(null, { status, headers: headersFor(extra) });
    const json = (status: number, body: object) =>
      new Response(JSON.stringify(body), {
        status,
        headers: headersFor({ "Content-Type": "application/json" }),
      });

    try {
      if (!url.pathname.startsWith(`${PREFIX}/`)) return reply(404);
      const path = url.pathname.slice(PREFIX.length);
      const route = routeOf(path);
      if (!route) return reply(404);
      // The kill switch: everything rests, the app shows "Inkbunny is resting" and e621 carries on.
      if (env.IB_OFF === "1") return json(503, { result: "off" });
      if (req.method !== "POST") return reply(405, { Allow: "POST" });
      if (!allowed) return reply(403);

      const signIn = path === "/api/login.php" || path === "/web/login";
      // Fail closed: no sign-in without its limiters, no website route without a usable sealing key
      // (checked before anything goes upstream, so a bad key never costs a password round trip).
      if (signIn && (!env.LOGIN_LIMIT || !env.SIGNIN_CEILING))
        return json(503, { result: "off" });
      if (route === "web" && !(await keyUsable(env.JAR_KEY)))
        return json(503, { result: "off" });

      const who = clientKey(clientIp(req.headers));
      if (env.ALL_LIMIT && (await over(env.ALL_LIMIT, who)))
        return json(429, { result: "busy" });
      // Every upstream fetch after a request's first (retries, redirects, a page's follow-ups) costs
      // the client one more request of the everything limit; spent part way, the request is busy.
      // Once a website form has been posted (the password, the heart), the follow-ups are still
      // charged but always run, so a sign-in or heart that took is finished, not lost (REVIEWS Gate 0
      // live fix, round 3); visit's HOPS and EMPTY_RETRIES bound them. Headers later than 10 s: busy.
      const timed = patient(up, route === "api" ? API_TRY_MS : FIRST_CHUNK_MS);
      const started = Date.now();
      let fetches = 0;
      let posted = false;
      const metered: Upstream = async (url, init) => {
        const spent = Date.now() - started;
        if (spent > HARD_MS || (spent > SOFT_MS && !posted)) throw new Busy(503);
        if (
          fetches++ > 0 &&
          env.ALL_LIMIT &&
          (await over(env.ALL_LIMIT, who)) &&
          !posted
        )
          throw new Busy(429);
        if (route === "web" && init.method === "POST") posted = true;
        return timed(url, init);
      };
      // hearts and watches share the website-write limit
      if (
        (path === "/web/fav" || path === "/web/watch") &&
        env.FAV_LIMIT &&
        (await over(env.FAV_LIMIT, who))
      )
        return json(429, { result: "busy" });

      const body = await bodyOf(req);
      if (!body) return reply(413);
      const type = req.headers.get("Content-Type") ?? "";
      const form = route === "web" || signIn ? await formOf(body, type) : null;

      const creds = signIn ? credentialsOf(form) : null;
      if (signIn && !creds) return json(400, { result: "bad-request" });
      // A sign-in (or a retry of one) costs: per client; for a member, also per username (across
      // clients) and all members together. False when any of those is spent.
      const member = !!creds && !isGuest(creds.username);
      const signInAllowed = async () =>
        !(await over(env.LOGIN_LIMIT!, who)) &&
        !(
          member &&
          (await over(env.LOGIN_LIMIT!, await nameKey(creds!.username)))
        ) &&
        !(member && (await over(env.SIGNIN_CEILING!, "members")));
      if (creds && !(await signInAllowed()))
        return json(429, { result: "busy" });

      if (route === "api") {
        const m = /^\/api\/([a-z_]+)\.php$/.exec(path);
        if (!m || !SCRIPTS.has(m[1])) return reply(404);
        // The sign-in goes up exactly as it was keyed; other scripts' bodies go up untouched.
        const init: RequestInit = {
          method: "POST",
          headers: {
            "Content-Type": creds
              ? "application/x-www-form-urlencoded"
              : type || "application/x-www-form-urlencoded",
            "User-Agent": UA,
            Accept: "application/json",
          },
          body: creds ? new URLSearchParams(creds).toString() : body,
          redirect: "manual",
        };
        // An empty 200 is told apart by its first chunk; anything else streams through as before.
        const tries = m[1] === "logout" ? 1 : API_TRIES;
        for (let attempt = 1; ; attempt++) {
          const began = Date.now();
          const r = await metered(`${IB}/api_${m[1]}.php`, init);
          if (isRedirect(r.status)) {
            await r.body?.cancel();
            return json(502, { result: "upstream" });
          }
          const stream = NULL_BODY.has(r.status)
            ? null
            : await nonEmpty(r.body, Math.max(1, began + API_TRY_MS - Date.now()));
          if (r.status === 200 && !stream) {
            // still empty after every try: this call failed, slowly (not "slow down": the app's other feeds go on)
            if (attempt >= tries) return json(503, { result: "slow" });
            // the next try costs like a request of its own (`metered`), and a sign-in like a sign-in
            if (creds && !(await signInAllowed()))
              return json(429, { result: "busy" });
            await pause(attempt);
            continue;
          }
          const out = headersFor({
            "Content-Type": r.headers.get("Content-Type") ?? "application/json",
            ...INERT,
          });
          return new Response(stream, { status: r.status, headers: out });
        }
      }

      // The website routes: form fields in, a small JSON result out. No Set-Cookie ever reaches the
      // browser; the session travels sealed in the JSON body to the app, and back in a POST body.
      if (!form) return reply(415);
      const key = env.JAR_KEY as string;
      if (path === "/web/login") {
        // creds is non-null here (checked above); the website sign-in is for a member's heart: a real
        // password, never the guest (which would make it an unmetered relay of several fetches)
        if (!creds?.password || isGuest(creds.username))
          return json(400, { result: "bad-request" });
        const r = await webLogin(metered, creds.username, creds.password);
        return json(
          200,
          r.result === "ok"
            ? { result: "ok", session: await seal(r.cookie, key) }
            : r,
        );
      }
      const id = fieldOf(form, "submission_id");
      const action = fieldOf(form, "action");
      if (
        path === "/web/fav" &&
        (!SUBMISSION_ID.test(id) || (action !== "add" && action !== "remove"))
      )
        return json(400, { result: "bad-request" });
      const userId = fieldOf(form, "user_id");
      const name = fieldOf(form, "name");
      const mode = fieldOf(form, "mode");
      const suggest = fieldOf(form, "suggest");
      if (
        path === "/web/watch" &&
        (!SUBMISSION_ID.test(userId) || !MEMBER_NAME.test(name) || (mode !== "add" && mode !== "remove") || (suggest !== "" && suggest !== "yes"))
      )
        return json(400, { result: "bad-request" });
      const opened = await unseal(fieldOf(form, "session"), key);
      const jar = opened === null ? null : parseJar(opened.jar);
      // A session this app didn't seal (or one too old): the app asks for a sign-in again.
      if (!jar || !opened) return json(200, { result: "signed-out" });
      if (path === "/web/logout")
        return json(200, await webLogout(metered, jar));
      if (path === "/web/watch") {
        const { cookie, ...w } = await webWatch(metered, jar, name, userId, mode === "add", suggest === "yes");
        return json(200, cookie ? { ...w, session: await seal(cookie, key, opened.t) } : w);
      }
      const { cookie, ...r } = await webFav(metered, jar, id, action === "add");
      // A rotated cookie is resealed with the session's first time, so hearting never extends it.
      return json(
        200,
        cookie ? { ...r, session: await seal(cookie, key, opened.t) } : r,
      );
    } catch (e) {
      // Inkbunny too slow to start an API answer: that call failed ("slow"; the app doesn't pause every feed for it)
      if (e instanceof Slow && new URL(req.url).pathname.startsWith(`${PREFIX}/api/`)) return json(503, { result: "slow" });
      // A limit spent part way, or Inkbunny too slow on a website route: "Inkbunny is resting".
      if (e instanceof Busy) return json(e.status, { result: "busy" });
      // Inkbunny unreachable, a redirect refused, a limiter down. Say nothing more: no message, no log.
      return json(502, { result: "upstream" });
    }
  };
}
