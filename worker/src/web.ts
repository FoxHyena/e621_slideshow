/**
 * The website half of an Inkbunny sign-in and the heart (PLAN §7.3, §7.4), modelled on e6-sync's
 * `ib.login` and `ibFav`. Inkbunny's API is read-only, so favoriting goes through the same form the
 * star buttons on a submission page send. A robot check is detected and reported, never worked around.
 */
import { absorb, serializeJar, type Jar } from "./cookies";
import { IB, UA, setCookiesOf, type Upstream } from "./env";

/** The form token every Inkbunny page carries (`<input name="token" value="<32+ hex>">`). */
export const formToken = (html: string): string => {
  const tag = html.match(/<input\b[^>]*\bname=["']token["'][^>]*>/i)?.[0] ?? "";
  return tag.match(/\bvalue=["']([0-9a-f]{32,})["']/i)?.[1] ?? "";
};
/** Signed in: the page offers a sign-out. */
export const signedIn = (html: string): boolean => /logout_process\.php/.test(html);
/**
 * A robot check is on the page. Only markup counts, never text (REVIEWS Gate 0 round 2): a widget's
 * `data-sitekey` or class attribute (reCAPTCHA, hCaptcha, Turnstile), or a `<script src>` from their
 * hosts or Cloudflare's challenge platform. Someone's description that names them doesn't count, and
 * signed-in pages with a form token are not checked at all.
 */
export const robotCheck = (html: string): boolean =>
  /\sdata-sitekey\s*=\s*["']|\sclass\s*=\s*["'][^"']*\b(g-recaptcha|h-captcha|cf-turnstile)\b|<script\b[^>]*\ssrc\s*=\s*["'][^"']*(recaptcha\/api|hcaptcha\.com\/|challenges\.cloudflare\.com\/|\/cdn-cgi\/challenge-platform\/)/i.test(
    html,
  );
/** Inkbunny (or Cloudflare in front of it) asking us to slow down: the app shows "resting". */
export const busyStatus = (status: number): boolean => status === 429 || status === 503 || status === 502 || (status >= 520 && status <= 530);
/** The favorite reply is JSON wrapped in `/*-secure- … *\/`. */
export function unwrapSecure(text: string): { success?: string } | null {
  try {
    return JSON.parse(text.replace(/^\s*\/\*-secure-\s*/, "").replace(/\s*\*\/\s*$/, ""));
  } catch {
    return null;
  }
}

/** A redirect off https://inkbunny.net, or more than HOPS of them. */
export class RedirectRefused extends Error {}
const HOPS = 3;

/**
 * One request to inkbunny.net with the jar, following up to three redirects itself, and only while
 * they stay on https://inkbunny.net (PLAN §3: never followed off-host). Returns the last page's text.
 */
export async function visit(up: Upstream, path: string, jar: Jar, form?: URLSearchParams, accept = "text/html"): Promise<{ status: number; text: string }> {
  let url = `${IB}${path}`;
  let body: URLSearchParams | undefined = form;
  for (let hop = 0; ; hop++) {
    const headers: Record<string, string> = { "User-Agent": UA, Accept: accept };
    if (jar.size) headers.Cookie = serializeJar(jar);
    if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const r = await up(url, { method: body ? "POST" : "GET", headers, body: body?.toString(), redirect: "manual" });
    absorb(jar, setCookiesOf(r.headers));
    const loc = r.headers.get("Location");
    if ([301, 302, 303, 307, 308].includes(r.status) && loc) {
      await r.body?.cancel();
      const next = new URL(loc, url);
      if (next.origin !== IB || hop >= HOPS) throw new RedirectRefused(next.origin);
      url = next.href;
      // 307/308 repeat the request as it was; the others become a plain GET
      if (r.status !== 307 && r.status !== 308) body = undefined;
      continue;
    }
    return { status: r.status, text: await r.text() };
  }
}

export type LoginResult = { result: "ok"; cookie: string } | { result: "robot" | "refused" | "changed" | "busy" };

/** `GET login.php` → token + cookies → `POST login_process.php` → the website session's cookies. */
export async function webLogin(up: Upstream, username: string, password: string): Promise<LoginResult> {
  const jar: Jar = new Map();
  const form = await visit(up, "/login.php", jar);
  if (busyStatus(form.status)) return { result: "busy" };
  if (robotCheck(form.text)) return { result: "robot" };
  const token = formToken(form.text);
  if (!token) return { result: "changed" };
  const after = await visit(up, "/login_process.php", jar, new URLSearchParams({ token, username, password }));
  if (busyStatus(after.status)) return { result: "busy" };
  let page = after.text;
  if (!signedIn(page)) {
    if (robotCheck(page)) return { result: "robot" };
    const check = await visit(up, "/s/1", jar);
    if (busyStatus(check.status)) return { result: "busy" };
    page = check.text;
  }
  if (signedIn(page) && jar.size) return { result: "ok", cookie: serializeJar(jar) };
  return { result: robotCheck(page) ? "robot" : "refused" };
}

export type FavResult = { result: "ok" | "friends-only" | "signed-out" | "robot" | "refused" | "changed" | "busy"; cookie?: string };

/** Read a fresh form token from the submission's page, then send the star form (add or remove). */
export async function webFav(up: Upstream, jar: Jar, submissionId: string, add: boolean): Promise<FavResult> {
  const before = serializeJar(jar);
  const changed = () => (serializeJar(jar) !== before && jar.size ? { cookie: serializeJar(jar) } : {});
  const page = await visit(up, `/s/${submissionId}`, jar);
  if (busyStatus(page.status)) return { result: "busy" };
  // a robot check only counts where it blocks us: signed out, or no form to send
  if (!signedIn(page.text)) return { result: robotCheck(page.text) ? "robot" : "signed-out" };
  const token = formToken(page.text);
  if (!token) return robotCheck(page.text) ? { result: "robot" } : { result: "changed", ...changed() };
  const fields = new URLSearchParams({
    token,
    stars: add ? "1" : "",
    add: add ? "true" : "",
    remove: add ? "" : "true",
    submission_id: submissionId,
  });
  const r = await visit(up, "/submissionfav_process.php", jar, fields, "application/json");
  if (busyStatus(r.status)) return { result: "busy", ...changed() };
  const j = unwrapSecure(r.text);
  if (j?.success === "yes") return { result: "ok", ...changed() };
  if (j?.success === "mod") return { result: "friends-only", ...changed() };
  return { result: robotCheck(r.text) ? "robot" : "refused", ...changed() };
}

export type LogoutResult = { result: "ok" | "robot" | "changed" | "busy" };

/** The sign-out link on a signed-in page (`logout_process.php`, with its token), on inkbunny.net only. */
export function logoutLink(html: string): string | null {
  const href = html.match(/\bhref=["']([^"']*logout_process\.php[^"']*)["']/i)?.[1];
  if (!href) return null;
  try {
    const u = new URL(href.replaceAll("&amp;", "&"), `${IB}/`);
    return u.origin === IB && u.pathname === "/logout_process.php" ? `${u.pathname}${u.search}` : null;
  } catch {
    return null;
  }
}

/** Follow the page's own sign-out link, so the website session ends on Inkbunny too, not just in the app. */
export async function webLogout(up: Upstream, jar: Jar): Promise<LogoutResult> {
  const page = await visit(up, "/s/1", jar);
  if (busyStatus(page.status)) return { result: "busy" };
  if (!signedIn(page.text)) return { result: robotCheck(page.text) ? "robot" : "ok" };
  const link = logoutLink(page.text);
  if (!link) return { result: "changed" };
  const after = await visit(up, link, jar);
  if (busyStatus(after.status)) return { result: "busy" };
  return { result: signedIn(after.text) ? "changed" : "ok" };
}
