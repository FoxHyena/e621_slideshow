/**
 * The website half of an Inkbunny sign-in and the heart (PLAN §7.3, §7.4), modelled on e6-sync's
 * `ib.login` and `ibFav`. Inkbunny's API is read-only, so favoriting goes through the same form the
 * star buttons on a submission page send. A robot check is detected and reported, never worked around.
 */
import { JAR_MAX, absorb, serializeJar, type Jar } from "./cookies";
import { IB, UA, pause, setCookiesOf, textInTime, type Upstream } from "./env";

/** The form token every Inkbunny page carries (`<input name="token" value="<32+ hex>">`). */
export const formToken = (html: string): string => {
  const tag = html.match(/<input\b[^>]*\bname=["']token["'][^>]*>/i)?.[0] ?? "";
  return tag.match(/\bvalue=["']([0-9a-f]{32,})["']/i)?.[1] ?? "";
};
/**
 * The page's own sign-in state: every Inkbunny page carries `<input type='hidden' id='general-loggedin'
 * value='yes'|'no'>` in its header, which Inkbunny's header.js reads. Markup, never someone's text
 * (descriptions are BBCode, so they can't make an input); the header's comes first. Null when absent.
 * (Live 2026-11-30: the signed-in page's Logout is `href="#"` with a script and a confirm, so the old
 * test for an `href` to logout_process.php never matched; TESTING O2.)
 */
export const loggedInMarker = (html: string): string | null => {
  const tag = html.match(/<input\b[^>]*\bid=["']general-loggedin["'][^>]*>/i)?.[0];
  return tag?.match(/\bvalue=["']([a-z]*)["']/i)?.[1]?.toLowerCase() ?? null;
};
/** Signed in: Inkbunny's own marker says yes, or (an older page shape) it links to a sign-out. */
export const signedIn = (html: string): boolean => {
  const m = loggedInMarker(html);
  return m !== null ? m === "yes" : /\bhref\s*=\s*["'][^"']*logout_process\.php/i.test(html);
};
/** Signed out, for certain: a normal page (2xx) whose marker says no, or that links to the sign-in form. */
export const signedOutPage = (p: Page): boolean =>
  p.status >= 200 &&
  p.status < 300 &&
  (loggedInMarker(p.text) === "no" ||
    (loggedInMarker(p.text) === null && /\bhref\s*=\s*["'][^"']*login\.php/i.test(p.text)));
/**
 * A robot check is on the page. Only markup counts, never text (REVIEWS Gate 0 round 2): a widget's
 * `data-sitekey` or class attribute (reCAPTCHA, hCaptcha, Turnstile), or a `<script src>` from their
 * hosts; and Cloudflare's own interstitial, which loads its script from inline JS (`_cf_chl_opt`, or a
 * challenge-platform path of the challenge itself: never the background `jsd` beacon, which sits on
 * ordinary pages). Someone's
 * description that names a widget doesn't count, and signed-in pages with a form token are not checked
 * at all (REVIEWS Gate 0 rounds 2, 3).
 */
export const robotCheck = (html: string): boolean =>
  /\sdata-sitekey\s*=\s*["']|\sclass\s*=\s*["'][^"']*\b(g-recaptcha|h-captcha|cf-turnstile)\b|<script\b[^>]*\ssrc\s*=\s*["'][^"']*(recaptcha\/api|hcaptcha\.com\/|challenges\.cloudflare\.com\/)|_cf_chl_opt|\/cdn-cgi\/challenge-platform\/(?:h\/\w+\/)?(?:orchestrate|chl_page|chl_api|jsch)\b/i.test(
    html,
  );
/**
 * A page as `visit` returns it. `challenge` is Cloudflare's `cf-mitigated: challenge` header; `empty`
 * is a 200 with no body (after any retries); `retried` says a post went up more than once.
 */
export type Page = {
  status: number;
  text: string;
  challenge: boolean;
  empty: boolean;
  retried: boolean;
};
const robot = (p: Page) => p.challenge || robotCheck(p.text);
/**
 * Inkbunny (or Cloudflare in front of it) slow, overloaded or failing: the app shows "resting". Any
 * 5xx (a 504 may well have done the work), 408 and 429 (REVIEWS Gate 0 live fix, round 3).
 */
export const busyStatus = (status: number): boolean =>
  status === 408 || status === 429 || (status >= 500 && status <= 599);
/** A page that says nothing yet: a busy status, or still an empty 200 after its retries. */
const busy = (p: Page) => busyStatus(p.status) || p.empty;
/** The favorite reply is JSON wrapped in `/*-secure- … *\/`. */
export function unwrapSecure(text: string): { success?: string } | null {
  try {
    return JSON.parse(
      text.replace(/^\s*\/\*-secure-\s*/, "").replace(/\s*\*\/\s*$/, ""),
    );
  } catch {
    return null;
  }
}

/** A redirect off https://inkbunny.net, or more than HOPS of them. */
export class RedirectRefused extends Error {}
const HOPS = 3;
/** Extra tries for a page that came back as an empty 200. */
const EMPTY_RETRIES = 2;

/**
 * One request to inkbunny.net with the jar, following up to three redirects itself, and only while
 * they stay on https://inkbunny.net (PLAN §3: never followed off-host). Returns the last page's text.
 * An empty 200 is tried again, up to EMPTY_RETRIES times, only when the request is safe to repeat
 * (`repeatable`): by default a page (GET) is and a form post isn't; the heart's add or remove says it
 * is, the sign-out link says it isn't. A post's redirect hops count as the post (never repeated).
 */
export async function visit(
  up: Upstream,
  path: string,
  jar: Jar,
  form?: URLSearchParams,
  accept = "text/html",
  repeatable = !form,
  extra: Record<string, string> = {},
): Promise<Page> {
  let url = `${IB}${path}`;
  let body: URLSearchParams | undefined = form;
  let emptyTries = 0;
  for (let hop = 0; ; hop++) {
    const headers: Record<string, string> = {
      ...extra,
      "User-Agent": UA,
      Accept: accept,
    };
    if (jar.size) headers.Cookie = serializeJar(jar);
    if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const r = await up(url, {
      method: body ? "POST" : "GET",
      headers,
      body: body?.toString(),
      redirect: "manual",
    });
    absorb(jar, setCookiesOf(r.headers));
    const loc = r.headers.get("Location");
    if ([301, 302, 303, 307, 308].includes(r.status) && loc) {
      await r.body?.cancel();
      const next = new URL(loc, url);
      if (next.origin !== IB || hop >= HOPS)
        throw new RedirectRefused(next.origin);
      url = next.href;
      // 307/308 repeat the request as it was; the others become a plain GET
      if (r.status !== 307 && r.status !== 308) body = undefined;
      continue;
    }
    const text = await textInTime(r);
    // Inkbunny sometimes answers a request from Cloudflare with an empty 200 (see API_TRIES in
    // handler.ts). Tried again as it was; the sign-in's password post never is (`repeatable` false).
    if (
      r.status === 200 &&
      text === "" &&
      repeatable &&
      emptyTries < EMPTY_RETRIES
    ) {
      emptyTries++;
      hop--; // a retry is not a redirect hop
      await pause(emptyTries);
      continue;
    }
    return {
      status: r.status,
      text,
      challenge: r.headers.get("cf-mitigated")?.toLowerCase() === "challenge",
      empty: r.status === 200 && text === "",
      retried: emptyTries > 0,
    };
  }
}

export type LoginResult =
  | { result: "ok"; cookie: string }
  | { result: "robot" | "refused" | "changed" | "busy" };

/** `GET login.php` → token + cookies → `POST login_process.php` → the website session's cookies. */
export async function webLogin(
  up: Upstream,
  username: string,
  password: string,
): Promise<LoginResult> {
  const jar: Jar = new Map();
  const form = await visit(up, "/login.php", jar);
  if (busy(form)) return { result: "busy" };
  if (robot(form)) return { result: "robot" };
  const token = formToken(form.text);
  if (!token) return { result: "changed" };
  const after = await visit(
    up,
    "/login_process.php",
    jar,
    new URLSearchParams({ token, username, password }),
  );
  if (busyStatus(after.status)) return { result: "busy" };
  let page = after;
  if (!signedIn(page.text)) {
    if (robot(page)) return { result: "robot" };
    page = await visit(up, "/s/1", jar);
    if (busy(page)) return { result: "busy" };
  }
  if (signedIn(page.text) && jar.size) {
    // A jar the app couldn't take back (parseJar's cap): end that session rather than orphan it.
    if (serializeJar(jar).length > JAR_MAX) {
      await webLogout(up, jar).catch(() => undefined);
      return { result: "changed" };
    }
    return { result: "ok", cookie: serializeJar(jar) };
  }
  if (robot(page)) return { result: "robot" };
  // "refused" (a wrong password) only when Inkbunny answered the post with a page and then plainly
  // shows signed out. An empty answer says nothing about the password (REVIEWS Gate 0 live fix,
  // round 2): "busy"; any other answer, or a page that isn't plainly signed out, is "changed".
  if (after.empty) return { result: "busy" };
  const answered = after.status >= 200 && after.status < 300;
  return { result: answered && signedOutPage(page) ? "refused" : "changed" };
}

export type FavResult = {
  result:
    | "ok"
    | "friends-only"
    | "signed-out"
    | "robot"
    | "refused"
    | "changed"
    | "busy";
  cookie?: string;
};

/** Read a fresh form token from the submission's page, then send the star form (add or remove). */
export async function webFav(
  up: Upstream,
  jar: Jar,
  submissionId: string,
  add: boolean,
): Promise<FavResult> {
  const before = serializeJar(jar);
  /**
   * The heart's own result, with the jar if Inkbunny rotated it. A rotated jar too big to seal ends
   * that session and goes back unsealed: the heart still says what it did, and the app's next heart
   * meets a signed-out page and asks for a sign-in (REVIEWS Gate 0 round 4, #4).
   */
  const done = async (result: FavResult["result"]): Promise<FavResult> => {
    const now = serializeJar(jar);
    if (now === before || !jar.size) return { result };
    if (now.length > JAR_MAX) {
      await webLogout(up, jar).catch(() => undefined);
      return { result };
    }
    return { result, cookie: now };
  };
  const page = await visit(up, `/s/${submissionId}`, jar);
  if (busy(page)) return { result: "busy" };
  // A robot check only counts where it blocks us: signed out, or no form to send. "signed-out" only
  // for a page that is plainly Inkbunny's signed-out page; anything else is "changed".
  if (!signedIn(page.text))
    return {
      result: robot(page)
        ? "robot"
        : signedOutPage(page)
          ? "signed-out"
          : "changed",
    };
  const token = formToken(page.text);
  if (!token) return robot(page) ? { result: "robot" } : done("changed");
  const fields = new URLSearchParams({
    token,
    stars: add ? "1" : "",
    add: add ? "true" : "",
    remove: add ? "" : "true",
    submission_id: submissionId,
  });
  // add and remove are safe to repeat, so an empty answer is tried again; one that stays empty
  // says nothing about whether the heart took: "busy", and the app lets the user try again
  const r = await visit(
    up,
    "/submissionfav_process.php",
    jar,
    fields,
    "application/json",
    true,
  );
  if (busy(r)) return done("busy");
  const j = unwrapSecure(r.text);
  if (j?.success === "yes") return done("ok");
  if (j?.success === "mod") return done("friends-only");
  if (robot(r)) return done("robot");
  // A post that went up twice may have taken the first time; a "no" to the second says nothing sure.
  if (r.retried) return done("busy");
  // A 4xx says nothing sure about the heart.
  if (r.status < 200 || r.status >= 300) return done("changed");
  // The signed-in test on /s/<id> reads a page with other people's text on it, so a session that
  // ended shows here: "signed-out" once the fixed /s/1 page confirms it.
  const check = await visit(up, "/s/1", jar);
  if (!busy(check) && !signedIn(check.text) && signedOutPage(check))
    return done("signed-out");
  // "refused" only for Inkbunny's own JSON answer saying no; any other page is "changed".
  return done(j ? "refused" : "changed");
}

/** One of Inkbunny's suggested members: a name (the `IB_NAME` rule) and an icon on its picture hosts. */
export type Member = { name: string; icon: string };
export type WatchResult = Omit<FavResult, "result"> & {
  result: "ok" | "signed-out" | "robot" | "refused" | "changed" | "busy";
  members?: Member[];
};
/** An Inkbunny member name, as the app's own `IB_NAME` (src/lib/storage.ts). */
export const MEMBER_NAME = /^[\w-]{1,64}$/;
/** Suggestions kept at most; the website shows six. */
export const MEMBERS_MAX = 12;
/** An icon URL the app may show: https, on Inkbunny's picture hosts, under /usericons/. Else null. */
export function memberIcon(src: string): string | null {
  try {
    const u = new URL(src.replaceAll("&amp;", "&"));
    return u.protocol === "https:" && /^[a-z0-9-]+\.ib\.metapix\.net$/.test(u.hostname) && u.pathname.startsWith("/usericons/") && !u.username && !u.password && !u.port
      ? u.href
      : null;
  } catch {
    return null;
  }
}
/**
 * The members in `suggestedmembers_process.php`'s HTML fragment (QUESTIONS Q11, measured): each an
 * `<a href='https://inkbunny.net/<name>'>` holding an `<img src='…usericons…'>`. Only those pairs are
 * kept, name and icon checked; the HTML itself never leaves the server. `self` (the artist just
 * watched) is left out, and so is a name met twice.
 */
export function parseMembers(html: string, self = ""): Member[] {
  const out: Member[] = [];
  const seen = new Set([self.toLowerCase()]);
  const link = /<a\b[^>]*?\bhref\s*=\s*["']https:\/\/inkbunny\.net\/([^"'/?#]+)["'][^>]*>\s*<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
  for (const m of html.matchAll(link)) {
    const name = m[1];
    const icon = memberIcon(m[2]);
    if (!MEMBER_NAME.test(name) || !icon || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, icon });
    if (out.length >= MEMBERS_MAX) break;
  }
  return out;
}

/**
 * Watch or unwatch a member with the website's own background call (QUESTIONS Q11, measured): the
 * artist's page for the session's form token, then `watchuser_process.php` (`token`, `mode`, `user_id`)
 * as the page's script sends it. No notice options: Inkbunny's defaults stand. After a watch, when
 * `suggest` is set, the page's next call too, `suggestedmembers_process.php`, and its members; a
 * failure there costs the watch nothing (no members).
 */
export async function webWatch(
  up: Upstream,
  jar: Jar,
  name: string,
  userId: string,
  add: boolean,
  suggest: boolean,
): Promise<WatchResult> {
  const before = serializeJar(jar);
  const done = async (result: WatchResult["result"], members?: Member[]): Promise<WatchResult> => {
    const now = serializeJar(jar);
    const extra = members ? { members } : {};
    if (now === before || !jar.size) return { result, ...extra };
    if (now.length > JAR_MAX) {
      await webLogout(up, jar).catch(() => undefined);
      return { result, ...extra };
    }
    return { result, cookie: now, ...extra };
  };
  const page = await visit(up, `/${name}`, jar);
  if (busy(page)) return { result: "busy" };
  if (!signedIn(page.text))
    return { result: robot(page) ? "robot" : signedOutPage(page) ? "signed-out" : "changed" };
  const token = formToken(page.text);
  if (!token) return robot(page) ? { result: "robot" } : done("changed");
  const xhr = { Referer: `${IB}/${name}`, "X-Requested-With": "XMLHttpRequest" };
  // a watch or unwatch is safe to repeat (it states the end it wants), so an empty answer is tried again
  const r = await visit(
    up,
    "/watchuser_process.php",
    jar,
    new URLSearchParams({ token, mode: add ? "add" : "remove", user_id: userId }),
    "application/json",
    true,
    xhr,
  );
  if (busy(r)) return done("busy");
  const j = unwrapSecure(r.text);
  if (j?.success === "yes") {
    if (!add || !suggest) return done("ok");
    const s = await visit(up, "/suggestedmembers_process.php", jar, new URLSearchParams({ token, user_id: userId }), "application/json", true, xhr).catch(
      () => null,
    );
    const results = s && !busy(s) ? (unwrapSecure(s.text) as { success?: string; results?: unknown } | null) : null;
    return done("ok", results?.success === "yes" && typeof results.results === "string" ? parseMembers(results.results, name) : []);
  }
  if (robot(r)) return done("robot");
  if (r.retried) return done("busy");
  if (r.status < 200 || r.status >= 300) return done("changed");
  const check = await visit(up, "/s/1", jar);
  if (!busy(check) && !signedIn(check.text) && signedOutPage(check)) return done("signed-out");
  return done(j ? "refused" : "changed");
}

export type LogoutResult = { result: "ok" | "robot" | "changed" | "busy" };

/** A sign-out link on a signed-in page (`logout_process.php`, with its token), on inkbunny.net only; today's pages have none (a script posts the token). */
export function logoutLink(html: string): string | null {
  const href = html.match(
    /\bhref=["']([^"']*logout_process\.php[^"']*)["']/i,
  )?.[1];
  if (!href) return null;
  try {
    const u = new URL(href.replaceAll("&amp;", "&"), `${IB}/`);
    return u.origin === IB && u.pathname === "/logout_process.php"
      ? `${u.pathname}${u.search}`
      : null;
  } catch {
    return null;
  }
}

/** Follow the page's own sign-out link, so the website session ends on Inkbunny too, not just in the app. */
export async function webLogout(up: Upstream, jar: Jar): Promise<LogoutResult> {
  const page = await visit(up, "/s/1", jar);
  if (busy(page)) return { result: "busy" };
  // "ok" only when Inkbunny plainly shows signed out: an error page says nothing about the session.
  if (!signedIn(page.text))
    return {
      result: robot(page) ? "robot" : signedOutPage(page) ? "ok" : "changed",
    };
  // A sign-out link if the page has one; else what Inkbunny's own Logout script sends (and e6-sync
  // does): the page's form token, posted to logout_process.php.
  const link = logoutLink(page.text);
  const token = link ? "" : formToken(page.text);
  if (!link && !token) return { result: "changed" };
  // Not repeated on an empty answer: the first may have ended the session; the app asks again.
  const after = link
    ? await visit(up, link, jar, undefined, "text/html", false)
    : await visit(up, "/logout_process.php", jar, new URLSearchParams({ token }));
  if (busy(after)) return { result: "busy" };
  if (robot(after)) return { result: "robot" };
  // "ok" only for a page that plainly shows signed out; a page of some other shape says nothing sure
  return { result: signedOutPage(after) ? "ok" : "changed" };
}
