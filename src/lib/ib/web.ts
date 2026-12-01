import { IB_API } from "./api";
import { IbError } from "./client";
import { IB_BLOB } from "@/lib/storage";

/**
 * The website half of a sign-in (decision 3, ENGINEERING §2): the app's own `/ib/web/*` routes, the
 * password in a POST body and nowhere else. The server answers `{ result }` (plus the sealed session on
 * `ok`); a website result is always HTTP 200, and its own refusals are 4xx/5xx with a status and no body.
 * These calls are not in the API lane: they are one sign-in or sign-out, not paging.
 */

/**
 * How long a sign-in waits for the website half: well past what one takes (live: about 18 s), short of the server's own
 * 270 s limit (`HARD_MS`) so a locked sheet isn't held that long. A session the server seals after this gives up is
 * left to expire on Inkbunny (S2a review round 2).
 */
export const WEB_TIMEOUT_MS = 120_000;

export type WebLogin =
  | { result: "ok"; session: string }
  /** the website said no (robot check, refused, changed shape) or this server can't keep a website session (off) */
  | { result: "robot" | "refused" | "changed" | "off" };

const CAUSES = new Set(["robot", "refused", "changed"]);

async function postWeb(path: string, fields: Record<string, string>, signal?: AbortSignal, timeoutMs = WEB_TIMEOUT_MS): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${IB_API}/web/${path}`, {
      method: "POST",
      body: new URLSearchParams(fields),
      signal: ac.signal,
      credentials: "same-origin",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null };
  } catch {
    if (signal?.aborted) throw new DOMException("The request was cancelled", "AbortError");
    throw new IbError("Couldn't reach Inkbunny", "unreachable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** What a reply that isn't the website's own answer means: busy, off (as `{ result: "off" }`), or unreachable. */
function refusal(status: number, body: Record<string, unknown> | null): IbError | "off" {
  const result = typeof body?.result === "string" ? body.result : null;
  if (result === "off") return "off";
  if (result === "busy" || status === 429 || status === 503 || status === 408) return new IbError("Inkbunny asked us to slow down", "busy");
  // a status with no `{ result }` is the server refusing what the app sent (a bug here), or a gateway
  if (result === "bad-request") return new IbError("Something went wrong", "bug");
  return new IbError("Couldn't reach Inkbunny", "unreachable");
}

/**
 * `POST /ib/web/login`: the website sign-in the heart needs, with the same name and password the API
 * sign-in used. Resolves with the sealed session, or why there is none (the account is still signed in
 * for reading: Reading only). Rejects with an `IbError`: `busy` or `unreachable` mean nothing is known
 * about the website, so the whole sign-in should be undone.
 */
export async function webLogin(username: string, password: string, signal?: AbortSignal): Promise<WebLogin> {
  const { status, body } = await postWeb("login", { username, password }, signal);
  const result = typeof body?.result === "string" ? body.result : null;
  if (status === 200 && result === "ok") {
    const session = body?.session;
    // a blob the app couldn't take back is no session
    return typeof session === "string" && IB_BLOB.test(session) ? { result: "ok", session } : { result: "changed" };
  }
  if (status === 200 && result !== null && CAUSES.has(result)) return { result: result as "robot" | "refused" | "changed" };
  // `busy` after the form was posted may mean it took, but there is nothing to hold: undo the sign-in
  const why = refusal(status, body);
  if (why === "off") return { result: "off" };
  throw why;
}

export type WebLogout = "ok" | "signed-out" | "robot" | "changed" | "busy";

/**
 * `POST /ib/web/logout`: ends the website session on Inkbunny too. Never throws: the sign-out forgets the
 * session whatever this says, so it only reports (a test reads it).
 */
export async function webLogout(session: string, signal?: AbortSignal): Promise<WebLogout> {
  try {
    const { status, body } = await postWeb("logout", { session }, signal);
    const result = body?.result;
    if (status === 200 && (result === "ok" || result === "signed-out" || result === "robot" || result === "changed" || result === "busy")) return result;
  } catch {
    // unreachable: the session ends on its own
  }
  return "busy";
}

/** What the website said to a heart (`/ib/web/fav`), or `off`: this server can't keep a website session (the heart is Reading only). */
/** A heart waits this long (the server's own limit is longer): hearts go one at a time, so a stalled one holds the rest. */
export const FAV_TIMEOUT_MS = 30_000;

export type WebFavResult = "ok" | "friends-only" | "signed-out" | "robot" | "refused" | "changed" | "off";
export interface WebFav {
  result: WebFavResult;
  /** the session as the server resealed it, when Inkbunny rotated the cookie: it replaces the one sent */
  session?: string;
}
const FAV_RESULTS = new Set<string>(["ok", "friends-only", "signed-out", "robot", "refused", "changed"]);

/**
 * `POST /ib/web/fav`: the website's favorite form for a submission (decision 4), with the sealed session
 * and nothing else of the member's. Resolves with the website's own answer; rejects with an `IbError` for a
 * busy (`busy`, also `200 {result:"busy"}`) or unreachable Inkbunny, or an app bug, so a heart rolls back.
 * Not in the API lane (the website's pace is its own: `webQueue`, one heart at a time).
 */
export async function webFav(session: string, submission: number, add: boolean, signal?: AbortSignal): Promise<WebFav> {
  const { status, body } = await postWeb("fav", { session, submission_id: String(submission), action: add ? "add" : "remove" }, signal, FAV_TIMEOUT_MS);
  const result = typeof body?.result === "string" ? body.result : null;
  if (status === 200 && result !== null && FAV_RESULTS.has(result)) {
    const next = body?.session;
    return { result: result as WebFavResult, ...(typeof next === "string" && IB_BLOB.test(next) ? { session: next } : {}) };
  }
  const why = refusal(status, body);
  if (why === "off") return { result: "off" };
  throw why;
}

export type WebWatchResult = "ok" | "signed-out" | "robot" | "refused" | "changed" | "off";
/** One of Inkbunny's suggested members, as the server picked them out (QUESTIONS Q11): a name and an icon URL on Inkbunny's picture hosts. */
export interface WebMember {
  name: string;
  icon: string;
}
export interface WebWatch {
  result: WebWatchResult;
  session?: string;
  /** after a watch that asked for them: Inkbunny's suggested members (empty: none, or the call failed) */
  members?: WebMember[];
}
const WATCH_RESULTS = new Set<string>(["ok", "signed-out", "robot", "refused", "changed"]);
const MEMBER = /^[\w-]{1,64}$/;
/** What the server sent as members, checked again here: a name the app could open, an https icon on `*.ib.metapix.net`. At most 12. */
export function membersOf(raw: unknown): WebMember[] {
  if (!Array.isArray(raw)) return [];
  const out: WebMember[] = [];
  for (const m of raw as Record<string, unknown>[]) {
    const name = m?.name;
    const icon = m?.icon;
    if (typeof name !== "string" || !MEMBER.test(name) || typeof icon !== "string" || !/^https:\/\/[a-z0-9-]+\.ib\.metapix\.net\/usericons\//.test(icon)) continue;
    out.push({ name, icon });
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * `POST /ib/web/watch`: watch (`add`) or unwatch an Inkbunny member through the website session (owner-locked,
 * DESIGN.md "Watch on an Inkbunny artist's page"). `suggest` (a watch from the artist page's button): the
 * reply also carries Inkbunny's suggested members. Rejects like `webFav`.
 */
export async function webWatch(session: string, name: string, userId: string, add: boolean, suggest: boolean, signal?: AbortSignal): Promise<WebWatch> {
  const { status, body } = await postWeb(
    "watch",
    { session, name, user_id: userId, mode: add ? "add" : "remove", ...(add && suggest ? { suggest: "yes" } : {}) },
    signal,
    FAV_TIMEOUT_MS,
  );
  const result = typeof body?.result === "string" ? body.result : null;
  if (status === 200 && result !== null && WATCH_RESULTS.has(result)) {
    const next = body?.session;
    return {
      result: result as WebWatchResult,
      ...(typeof next === "string" && IB_BLOB.test(next) ? { session: next } : {}),
      ...(result === "ok" && add && suggest ? { members: membersOf(body?.members) } : {}),
    };
  }
  const why = refusal(status, body);
  if (why === "off") return { result: "off" };
  throw why;
}
