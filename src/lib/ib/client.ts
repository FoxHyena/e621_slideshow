import type { QueueCause } from "@/lib/slideshow/queue";
import { clearOwners } from "@/lib/slideshow/pages";
import { IB_SID } from "@/lib/storage";
import { IB_API } from "./api";
import { IB_BACKOFF_MS } from "./worker";

/**
 * The Inkbunny lane (docs/inkbunny/ENGINEERING.md §4): every API call goes through this one chain to the
 * app's own `/ib/api/<script>.php` (never to inkbunny.net, O1.1), one at a time and at least a second
 * apart (O12.1), `user` before `page` before `bg`, a level gained every 3 s. The sid is filled in when
 * a task is sent. A guest sid is made on first need and renewed once, for every task that met error 2
 * meanwhile (O3.1). Sign-in and sign-out bump the account epoch: a task queued before it is refused when
 * sent, and its reply is dropped.
 */

export type IbLane = "user" | "page" | "bg";
export type IbScript = "search" | "submissions" | "username_autosuggest" | "search_autosuggest" | "watchlist";

const RANK: Record<IbLane, number> = { user: 0, page: 1, bg: 2 };
export const IB_GAP_MS = 1000;
export const IB_AGE_MS = 3000;
export { IB_BACKOFF_MS };
/**
 * Longer than the app's route takes to give up on its own (three tries of up to 10 s for headers and 10 s
 * for the first chunk, `src/server/ib/env.ts`), so a slow Inkbunny reaches the screen as the route's
 * "busy" and not as this timeout (S1d round 3, #1).
 */
export const IB_TIMEOUT_MS = 65_000;
const GUEST_KEY = "e6ss:v1:ib-guest";

/** Why a call failed, in the words the screens choose by (UX §12, ENGINEERING §7). */
export type IbErrorKind = Exclude<QueueCause, "cap"> | "rid";

export class IbError extends Error {
  constructor(
    message: string,
    readonly kind: IbErrorKind,
    readonly code?: number,
  ) {
    super(message);
    this.name = "IbError";
  }
}

const MESSAGES: Record<IbErrorKind, string> = {
  busy: "Inkbunny asked us to slow down",
  off: "Inkbunny isn't available right now",
  unreachable: "Couldn't reach Inkbunny",
  "signed-out": "Inkbunny signed you out",
  bug: "Something went wrong",
  rid: "Inkbunny's search expired",
};
const fail = (kind: IbErrorKind, code?: number) => new IbError(MESSAGES[kind], kind, code);
const abortError = () => new DOMException("The request was cancelled", "AbortError");
export const isIbAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

interface Task {
  rank: number;
  at: number;
  seq: number;
  epoch: number;
  /** a sign-in or sign-out's own call: an account change doesn't drop it (it is the change) */
  own?: boolean;
  start: () => Promise<void>;
}
const waiting: Task[] = [];
let lastSend = 0;
let pausedUntil = 0;
let running = false;
let seq = 0;
let wake: (() => void) | null = null;

/** The account the lane calls as: a member's sid (S2), else the guest. Bumped on every change. */
let epoch = 0;
let memberSid: string | null = null;
let renewing: Promise<string> | null = null;

export const ibEpoch = () => epoch;

/** Sign-in (a member's sid) and sign-out (null): later calls use it; everything queued before is dropped. */
export function setIbAccount(sid: string | null) {
  memberSid = sid;
  epoch++;
  // submissions seen as the other account aren't served to the next
  clearOwners();
  for (const t of waiting.filter((x) => !x.own)) {
    waiting.splice(waiting.indexOf(t), 1);
    void t.start();
  }
}

/**
 * Told when the member's own session is gone (error 1 or 2 on a call made as them, in the current
 * account): the session store forgets it and says "Inkbunny signed you out" (O3.2). Given the sid that
 * died, so the many calls that meet it at once are one event.
 */
let signedOutHook: ((sid: string) => void) | null = null;
export function onIbSignedOut(fn: ((sid: string) => void) | null) {
  signedOutHook = fn;
}

const effectiveRank = (t: Task, now: number) => t.rank - Math.floor((now - t.at) / IB_AGE_MS);

async function pump() {
  if (running) return;
  running = true;
  try {
    while (waiting.length) {
      const wait = Math.max(lastSend + IB_GAP_MS, pausedUntil) - Date.now();
      if (wait > 0) {
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, wait);
        });
        wake = null;
        continue;
      }
      const now = Date.now();
      let best = waiting[0];
      for (const t of waiting) {
        const d = effectiveRank(t, now) - effectiveRank(best, now);
        if (d < 0 || (d === 0 && t.seq < best.seq)) best = t;
      }
      waiting.splice(waiting.indexOf(best), 1);
      await best.start();
    }
  } finally {
    running = false;
  }
}

/** Every Inkbunny feed pauses after "slow down". */
function backOff() {
  pausedUntil = Math.max(pausedUntil, Date.now() + IB_BACKOFF_MS);
}

/** When the lane resumes after "slow down" (ms since the epoch; 0 or past: it isn't paused). The busy panel counts to it. */
export const ibPausedUntil = () => pausedUntil;

/** Try now: lift the back-off once (the second between calls still holds). */
export function skipIbBackOff() {
  pausedUntil = 0;
  wake?.();
}

/** Tests: an empty lane, no pause, a new guest. */
export function resetIbLane() {
  waiting.length = 0;
  lastSend = 0;
  pausedUntil = 0;
  memberSid = null;
  renewing = null;
  epoch++;
  clearOwners();
}

/** Waits out the gap and any back-off: the renewal's calls inside one task keep the pace too. */
async function paced(signal?: AbortSignal) {
  for (;;) {
    const wait = Math.max(lastSend + IB_GAP_MS, pausedUntil) - Date.now();
    if (wait <= 0) break;
    await new Promise((r) => setTimeout(r, wait));
    if (signal?.aborted) throw abortError();
  }
  lastSend = Date.now();
}

type Reply = Record<string, unknown>;

/** One POST to the app's own route, read through the error map (ENGINEERING §7). */
async function post(script: string, fields: Record<string, string>, signal?: AbortSignal): Promise<Reply> {
  await paced(signal);
  // one controller for the caller's signal and the timeout, without AbortSignal.any (Safari before 17.4
  // has none, and a call with no timeout would hold the lane for good: S1d round 2, #1); it covers the
  // body too
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, IB_TIMEOUT_MS);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${IB_API}/api/${script}.php`, {
      method: "POST",
      body: new URLSearchParams(fields),
      signal: ac.signal,
      credentials: "same-origin",
    });
    text = await res.text();
  } catch (e) {
    if (signal?.aborted) throw isIbAbort(e) ? e : abortError();
    // past the route's own limits: every Inkbunny feed waits too, as after "slow down"
    if (timedOut) backOff();
    throw fail("unreachable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const body = json && typeof json === "object" && !Array.isArray(json) ? (json as Reply) : null;
  // the server's own replies: `{ result }`
  const result = typeof body?.result === "string" ? body.result : null;
  if (result === "off") throw fail("off");
  if (result === "upstream" || res.status === 502) throw fail("unreachable");
  // the server's busy, and Inkbunny's own 429 and 5xx passed through
  if (result === "busy" || res.status === 429 || res.status >= 500) {
    backOff();
    throw fail("busy");
  }
  // an empty 4xx is the server refusing what the app sent: a bug here, never Inkbunny's
  if (!text && [400, 403, 404, 405, 413, 415].includes(res.status)) {
    console.error(`Inkbunny route answered ${res.status} to ${script}`);
    throw fail("bug");
  }
  if (result === "bad-request") throw fail("bug");
  if (!res.ok || !body) throw fail("unreachable");
  return body;
}

const errorCode = (r: Reply): number | null => {
  if (r.error_code === undefined || r.error_code === null || r.error_code === "") return null;
  const n = Number(r.error_code);
  return Number.isFinite(n) ? n : -1;
};

function readGuest(): string | null {
  try {
    return sessionStorage.getItem(GUEST_KEY);
  } catch {
    return null;
  }
}
function saveGuest(sid: string | null) {
  try {
    if (sid) sessionStorage.setItem(GUEST_KEY, sid);
    else sessionStorage.removeItem(GUEST_KEY);
  } catch {
    // a tab without storage keeps the sid in memory only
  }
}
let guestInMemory: string | null = null;

/** A new guest sid with Adult turned on (its own filter is ours to apply, ENGINEERING §4 "Ratings"). One at a time. */
function renewGuest(signal?: AbortSignal): Promise<string> {
  renewing ??= (async () => {
    const login = await post("login", { username: "guest", password: "" }, signal);
    const sid = typeof login.sid === "string" && IB_SID.test(login.sid) ? login.sid : null;
    if (!sid || errorCode(login) !== null) throw fail("unreachable", errorCode(login) ?? undefined);
    const fields: Record<string, string> = { sid };
    for (const n of [2, 3, 4, 5]) fields[`tag[${n}]`] = "yes";
    const rating = await post("userrating", fields, signal);
    if (errorCode(rating) !== null) throw fail("unreachable", errorCode(rating) ?? undefined);
    guestInMemory = sid;
    saveGuest(sid);
    return sid;
  })().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function sidNow(signal?: AbortSignal): Promise<{ sid: string; member: boolean }> {
  if (memberSid) return { sid: memberSid, member: true };
  const kept = guestInMemory ?? readGuest();
  return { sid: kept ?? (await renewGuest(signal)), member: false };
}

export interface IbCallOpts {
  lane?: IbLane;
  signal?: AbortSignal;
  /** the epoch the caller was made in (an `IbQueue`'s): refused unless it's still the current one */
  epoch?: number;
}

/**
 * One Inkbunny API call through the lane. Rejects with an `IbError` (its `kind` picks the words), or an
 * AbortError when the signal aborted or the account changed since it was queued (or since `opts.epoch`).
 */
export function ibCall<T extends Reply = Reply>(script: IbScript, fields: Record<string, string>, opts: IbCallOpts = {}): Promise<T> {
  const { lane = "user", signal } = opts;
  const stamped = opts.epoch ?? epoch;
  if (signal?.aborted || stamped !== epoch) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const task: Task = {
      rank: RANK[lane],
      at: Date.now(),
      seq: seq++,
      epoch: stamped,
      start: async () => {
        signal?.removeEventListener("abort", drop);
        if (signal?.aborted || task.epoch !== epoch) return reject(abortError());
        try {
          let who = await sidNow(signal);
          let r = await post(script, { ...fields, sid: who.sid }, signal);
          let code = errorCode(r);
          if ((code === 1 || code === 2) && !who.member) {
            // a stale guest: one renewal for everyone who met it, then this task tries once more
            if (guestInMemory === who.sid || readGuest() === who.sid) {
              guestInMemory = null;
              saveGuest(null);
            }
            who = { sid: await renewGuest(signal), member: false };
            if (task.epoch !== epoch) return reject(abortError());
            r = await post(script, { ...fields, sid: who.sid }, signal);
            code = errorCode(r);
          }
          if (task.epoch !== epoch) return reject(abortError());
          if (code === 1 || code === 2) {
            if (who.member) signedOutHook?.(who.sid);
            return reject(who.member ? fail("signed-out", code) : fail("unreachable", code));
          }
          if (code === 4) return reject(fail("rid", code));
          if (code !== null) return reject(fail("bug", code));
          resolve(r as T);
        } catch (e) {
          reject(task.epoch !== epoch && !(e instanceof IbError && e.kind === "busy") ? abortError() : e);
        }
      },
    };
    function drop() {
      const i = waiting.indexOf(task);
      if (i < 0) return;
      waiting.splice(i, 1);
      reject(abortError());
    }
    signal?.addEventListener("abort", drop, { once: true });
    waiting.push(task);
    void pump();
  });
}

/**
 * Start the guest session now (login and the Adult rating) when there is neither a member nor a kept guest, so the first call of a
 * screen that is about to ask finds it made: Search on Both (S6 warm-up). It goes through the lane like any call, so Inkbunny still
 * sees at most a request a second. Nothing to do when signed in or a guest is kept (kept, not proven live); a failure is left for the call that needs it. No signal, on purpose: the screen after it needs the session too.
 */
export function warmIbGuest(): void {
  if (memberSid || guestInMemory || readGuest()) return;
  // asked again inside the task: a second ask (React runs an effect twice in development) finds the first one done
  ibOwn(async () => void ((memberSid || guestInMemory || readGuest()) ? null : await renewGuest())).catch(() => {});
}

/**
 * One call of a sign-in or sign-out's own, through the lane (so it keeps the second between calls and
 * its place after the feeds' calls) and not dropped by the account change it makes. It gets no epoch
 * check: it is the thing that changes the epoch.
 */
function ibOwn<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const task: Task = {
      rank: RANK.user,
      at: Date.now(),
      seq: seq++,
      epoch,
      own: true,
      start: async () => {
        signal?.removeEventListener("abort", drop);
        if (signal?.aborted) return reject(abortError());
        try {
          resolve(await run());
        } catch (e) {
          reject(e);
        }
      },
    };
    function drop() {
      const i = waiting.indexOf(task);
      if (i < 0) return;
      waiting.splice(i, 1);
      reject(abortError());
    }
    signal?.addEventListener("abort", drop, { once: true });
    waiting.push(task);
    void pump();
  });
}

export type IbLogin = { sid: string; userId: string | null };

/**
 * The API half of a member's sign-in (decision 3): `api_login` with the username and password in the
 * POST body of the app's own route, and nowhere else. Resolves with the new sid, or null when Inkbunny
 * didn't accept it (error 0: the password, "Enable API Access" or an Allowed IP Range). Rejects with an
 * `IbError` as every call does (busy, off, unreachable; a form the server refused is `bug`). The password
 * is never put in an error, a log or a URL.
 */
export function ibLogin(username: string, password: string, signal?: AbortSignal): Promise<IbLogin | null> {
  return ibOwn(async () => {
    const r = await post("login", { username, password }, signal);
    const code = errorCode(r);
    if (code === 0) return null;
    const sid = typeof r.sid === "string" && IB_SID.test(r.sid) ? r.sid : null;
    if (code !== null || !sid) throw fail("bug", code ?? undefined);
    const id = typeof r.user_id === "string" || typeof r.user_id === "number" ? String(r.user_id) : "";
    return { sid, userId: /^[1-9]\d{0,11}$/.test(id) ? id : null };
  }, signal);
}

/**
 * `api_logout` for a member's sid, given explicitly: the account was forgotten first, so the lane has
 * no sid of theirs by now. Whatever Inkbunny answers (the session may be gone already), the caller has
 * forgotten it.
 */
export function ibLogout(sid: string, signal?: AbortSignal): Promise<void> {
  return ibOwn(async () => {
    await post("logout", { sid }, signal);
  }, signal);
}
