import type { QueueCause } from "@/lib/slideshow/queue";
import { clearOwners } from "@/lib/slideshow/pages";
import { IB_SID } from "@/lib/storage";
import { IB_API } from "./api";
import { IB_BACKOFF_MS } from "./worker";

/**
 * The Inkbunny lane (docs/inkbunny/ENGINEERING.md §4): every API call goes through this one chain to the
 * app's own `/ib/api/<script>.php` (never to inkbunny.net, O1.1), starts at least a second apart (O12.1),
 * `user` before `page` before `bg`, a level gained every 3 s. At most two calls are out at once
 * (`IB_IN_FLIGHT`): one slow reply no longer holds every Inkbunny screen behind it, and the start rate is
 * still one a second (DECISIONS 2026-12-07). The sid is filled in when a task is sent. A guest sid is
 * made on first need and renewed once, for every task that met error 2 meanwhile (O3.1). Sign-in and
 * sign-out bump the account epoch: a task queued before it is refused when sent, and its reply is dropped.
 */

export type IbLane = "user" | "page" | "bg";
export type IbScript = "search" | "submissions" | "username_autosuggest" | "search_autosuggest" | "watchlist";

const RANK: Record<IbLane, number> = { user: 0, page: 1, bg: 2 };
export const IB_GAP_MS = 1000;
export const IB_AGE_MS = 3000;
/** Calls out at once. Starts stay a second apart, so Inkbunny still sees at most one new request a second. */
export const IB_IN_FLIGHT = 2;
export { IB_BACKOFF_MS };
/**
 * Longer than the app's route takes to give up on its own (two tries of up to 8 s each for the headers and
 * the first chunk, `API_TRY_MS` in `src/server/ib/handler.ts`), so a slow Inkbunny reaches the screen as
 * the route's answer and not as this timeout (S1d round 3, #1). Was 65 s, when the route tried three times
 * at 10 + 10 s: a slow reply then held the lane for a minute (DECISIONS 2026-12-07).
 */
export const IB_TIMEOUT_MS = 20_000;
const GUEST_KEY = "e6ss:v1:ib-guest";
/** A kept guest is used this long, then made anew; one that Inkbunny ended sooner costs one renewal, as before. */
export const IB_GUEST_MAX_MS = 12 * 60 * 60 * 1000;

/** Why a call failed, in the words the screens choose by (UX §12, ENGINEERING §7). */
export type IbErrorKind = Exclude<QueueCause, "cap"> | "rid";

export class IbError extends Error {
  constructor(
    message: string,
    readonly kind: IbErrorKind,
    readonly code?: number,
    /** Inkbunny was slow or answered empty (not "slow down"): worth one quiet try again, and no pause for every feed */
    readonly slow = false,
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
const fail = (kind: IbErrorKind, code?: number, slow = false) => new IbError(MESSAGES[kind], kind, code, slow);
const abortError = () => new DOMException("The request was cancelled", "AbortError");
export const isIbAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

interface Task {
  rank: number;
  at: number;
  seq: number;
  epoch: number;
  /** a sign-in or sign-out's own call: an account change doesn't drop it (it is the change) */
  own?: boolean;
  start: (ticket: Ticket) => Promise<void>;
}
const waiting: Task[] = [];
/** The latest send time handed out: `paced` books its second before it waits, so two calls in flight never share one. */
let booked = 0;
/** When the last request really went out. */
let lastSend = 0;
let pausedUntil = 0;
let active = 0;
let seq = 0;
let pumpTimer: ReturnType<typeof setTimeout> | undefined;
/** `paced` calls asleep until their second: woken (to book again) when Try now lifts the pause. */
const sleepers = new Set<() => void>();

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
    void t.start({});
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

/** Starts what may start now: the best-ranked task, while fewer than `IB_IN_FLIGHT` are out and its second has come. */
function pump() {
  clearTimeout(pumpTimer);
  pumpTimer = undefined;
  while (waiting.length && active < IB_IN_FLIGHT) {
    const wait = Math.max(booked + IB_GAP_MS, pausedUntil) - Date.now();
    if (wait > 0) {
      pumpTimer = setTimeout(pump, wait);
      return;
    }
    const now = Date.now();
    let best = waiting[0];
    for (const t of waiting) {
      const d = effectiveRank(t, now) - effectiveRank(best, now);
      if (d < 0 || (d === 0 && t.seq < best.seq)) best = t;
    }
    waiting.splice(waiting.indexOf(best), 1);
    active++;
    // this second is the task's: its first request goes out on it (`paced`), and the next task waits a second more
    booked = now;
    void best.start({ at: now }).finally(() => {
      active--;
      pump();
    });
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
  // a second booked past the pause is given back: the next call goes a second after the last real one
  booked = Math.min(booked, lastSend);
  for (const w of [...sleepers]) w();
  pump();
}

/** Tests: an empty lane, no pause, a new guest. */
export function resetIbLane() {
  waiting.length = 0;
  booked = 0;
  lastSend = 0;
  pausedUntil = 0;
  memberSid = null;
  renewing = null;
  epoch++;
  clearOwners();
}

/** The second the lane gave a task as it started it: its first request uses it (once, and only if nothing was booked since). */
interface Ticket {
  at?: number;
}

/**
 * A request goes out now: it books its own second, so the next start (the pump's or another `paced`) is a full second after
 * it. A ticket used late (its task first waited on a guest sign-in someone else started) would otherwise leave `booked` seconds
 * in the past, and the next call would go out in the same millisecond (O12.1).
 */
function sending() {
  lastSend = Date.now();
  booked = Math.max(booked, lastSend);
}

/** Waits for this request's own second (and any back-off), booked before the wait; the renewal's calls inside one task keep the pace too. */
async function paced(signal?: AbortSignal, ticket?: Ticket) {
  if (ticket?.at !== undefined) {
    const mine = booked === ticket.at;
    ticket.at = undefined;
    if (mine && !signal?.aborted && Date.now() >= pausedUntil) return sending();
  }
  for (;;) {
    if (signal?.aborted) throw abortError();
    const now = Date.now();
    const slot = Math.max(booked + IB_GAP_MS, pausedUntil, now);
    booked = slot;
    if (slot <= now) break;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        sleepers.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, slot - now);
      sleepers.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
    if (signal?.aborted) throw abortError();
    // woken early (Try now gave the second back) or paused meanwhile: book again
    const at = Date.now();
    if (at >= slot && at >= pausedUntil) break;
  }
  sending();
}

type Reply = Record<string, unknown>;

/** One POST to the app's own route, read through the error map (ENGINEERING §7). */
async function post(script: string, fields: Record<string, string>, signal?: AbortSignal, ticket?: Ticket): Promise<Reply> {
  await paced(signal, ticket);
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
    // past the route's own limits: this call failed, slowly. Not "slow down": the other feeds go on (DECISIONS 2026-12-07)
    throw fail("unreachable", undefined, timedOut);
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
  // Inkbunny too slow to answer or still empty after the route's one retry (the route's `slow`), or the platform's own
  // timeout: this call failed, and nobody asked us to slow down, so no feed pauses (DECISIONS 2026-12-07)
  if (result === "slow" || res.status === 504) throw fail("unreachable", undefined, true);
  // the route's busy (its own limits), and Inkbunny's own 429 and 5xx passed through: every feed pauses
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

/**
 * The kept guest: in localStorage with when it was made, so a relaunch of the app (a new tab, a home-screen launch) doesn't
 * sign the guest in again (two calls before the first page). A guest sid is nobody's: nothing personal is kept. Older than
 * `IB_GUEST_MAX_MS` it is made anew; sessionStorage is read too (where it was kept before, and a browser without localStorage).
 */
function readGuest(): string | null {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === "object") {
      const { sid, at } = v as { sid?: unknown; at?: unknown };
      const age = Date.now() - Number(at);
      if (typeof sid === "string" && IB_SID.test(sid) && age >= 0 && age < IB_GUEST_MAX_MS) return sid;
    }
  } catch {
    // no localStorage, or not ours: the tab's own, below
  }
  try {
    return sessionStorage.getItem(GUEST_KEY);
  } catch {
    return null;
  }
}
function saveGuest(sid: string | null) {
  let kept = false;
  try {
    if (sid) localStorage.setItem(GUEST_KEY, JSON.stringify({ sid, at: Date.now() }));
    else localStorage.removeItem(GUEST_KEY);
    kept = true;
  } catch {
    // no localStorage: the tab's sessionStorage
  }
  try {
    if (sid && !kept) sessionStorage.setItem(GUEST_KEY, sid);
    else sessionStorage.removeItem(GUEST_KEY);
  } catch {
    // a tab without storage keeps the sid in memory only
  }
}
let guestInMemory: string | null = null;

/** `p`, or an AbortError as soon as `signal` aborts; `p` itself carries on. */
function waitFor<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(abortError());
    signal.addEventListener("abort", stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/**
 * A new guest sid with Adult turned on (its own filter is ours to apply, ENGINEERING §4 "Ratings"). One at a time, shared by
 * every caller. It runs under no caller's signal: a screen left mid-sign-in (a switch of site) no longer throws away a guest
 * that was being made for the next one; each caller stops waiting on its own signal (`waitFor`).
 */
function renewGuest(ticket?: Ticket): Promise<string> {
  renewing ??= (async () => {
    const login = await post("login", { username: "guest", password: "" }, undefined, ticket);
    const sid = typeof login.sid === "string" && IB_SID.test(login.sid) ? login.sid : null;
    if (!sid || errorCode(login) !== null) throw fail("unreachable", errorCode(login) ?? undefined);
    const fields: Record<string, string> = { sid };
    for (const n of [2, 3, 4, 5]) fields[`tag[${n}]`] = "yes";
    const rating = await post("userrating", fields);
    if (errorCode(rating) !== null) throw fail("unreachable", errorCode(rating) ?? undefined);
    guestInMemory = sid;
    saveGuest(sid);
    return sid;
  })().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function sidNow(signal?: AbortSignal, ticket?: Ticket): Promise<{ sid: string; member: boolean }> {
  if (memberSid) return { sid: memberSid, member: true };
  const kept = guestInMemory ?? readGuest();
  return { sid: kept ?? (await waitFor(renewGuest(ticket), signal)), member: false };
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
      start: async (ticket) => {
        signal?.removeEventListener("abort", drop);
        if (signal?.aborted || task.epoch !== epoch) return reject(abortError());
        try {
          let who = await sidNow(signal, ticket);
          let r = await post(script, { ...fields, sid: who.sid }, signal, ticket);
          let code = errorCode(r);
          if ((code === 1 || code === 2) && !who.member) {
            // a stale guest: one renewal for everyone who met it, then this task tries once more. Only this dead sid is
            // forgotten: a record holding another (another tab's newer guest) stays
            if (guestInMemory === who.sid) guestInMemory = null;
            if (readGuest() === who.sid) saveGuest(null);
            // a guest made since this call was sent (two in flight, and the other's renewal has ended; or another tab's) is
            // tried as it is, not renewed again (O3.1); while a renewal runs, this call waits for it
            const newer = renewing ? null : (guestInMemory ?? readGuest());
            who = { sid: newer ?? (await waitFor(renewGuest(), signal)), member: false };
            if (task.epoch !== epoch) return reject(abortError());
            r = await post(script, { ...fields, sid: who.sid }, signal, ticket);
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
    pump();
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
  ibOwn(async (ticket) => void ((memberSid || guestInMemory || readGuest()) ? null : await renewGuest(ticket))).catch(() => {});
}

/**
 * One call of a sign-in or sign-out's own, through the lane (so it keeps the second between calls and
 * its place after the feeds' calls) and not dropped by the account change it makes. It gets no epoch
 * check: it is the thing that changes the epoch.
 */
function ibOwn<T>(run: (ticket: Ticket) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const task: Task = {
      rank: RANK.user,
      at: Date.now(),
      seq: seq++,
      epoch,
      own: true,
      start: async (ticket) => {
        signal?.removeEventListener("abort", drop);
        if (signal?.aborted) return reject(abortError());
        try {
          resolve(await run(ticket));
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
    pump();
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
  return ibOwn(async (ticket) => {
    const r = await post("login", { username, password }, signal, ticket);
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
  return ibOwn(async (ticket) => {
    await post("logout", { sid }, signal, ticket);
  }, signal);
}
