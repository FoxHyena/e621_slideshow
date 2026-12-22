import { bigStorage } from "@/lib/bigStorage";
import { getArtistsByUrl, type ArtistRow as E621ArtistRow } from "@/lib/e621/artists";
import { isAbort } from "@/lib/e621/client";

/**
 * Inkbunny artist → e621 artist (PLAN P11, O11.1). One request per artist, by the link e621 keeps on
 * the artist (`/artists.json?search[url_matches]=*inkbunny.net/<name>*`), cached for a week in
 * `bigStorage`, misses included. A miss gives a same-name suggestion that the user must confirm: it is
 * never a confirmed match. Fails closed: a row that shows no Inkbunny link is never a match.
 */

export const ARTIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** how long "e621 couldn't be asked" is remembered, so a 429 isn't retried by every card */
export const UNAVAILABLE_MS = 60_000;
/** artists kept in bigStorage, oldest out (ENGINEERING §6) */
export const ARTIST_CACHE_CAP = 500;
/** rows asked for; a full page means the pattern may have found others ahead of the real one */
export const ARTIST_PAGE = 100;

const PREFIX = "e6ss:v1:ib-artist-bridge:";
export const ARTIST_INDEX_KEY = "e6ss:v1:ib-artist-bridge-index";
export const ARTIST_LOCK = "e6ss:ib-artist-bridge";

/** The part of an e621 artist row this reads: the e621 client's own row type. */
export type ArtistRow = E621ArtistRow;

/** Asks e621 for artists whose links match a wildcard pattern, `limit` rows: the e621 client's call, in its lane. */
export type ArtistSearch = (pattern: string, opts: { limit: number; signal?: AbortSignal }) => Promise<ArtistRow[]>;

/** The real search: `/artists.json` by `url_matches`, anonymous, in the e621 lane's background level. */
export const e621ArtistSearch: ArtistSearch = (pattern, opts) => getArtistsByUrl(pattern, { ...opts, lane: "bg" });

export interface ArtistCandidate {
  id: number;
  name: string;
}

export type ArtistBridge =
  /** e621 lists this artist with the Inkbunny link: a confirmed match */
  | { kind: "match"; name: string; id: number }
  /**
   * no single artist is known to be this one; the same-name tag might be, and the user must confirm before it
   * is used. `candidates`: several e621 artists link to this Inkbunny name and none is named like it.
   */
  | { kind: "guess"; name: string; needsConfirm: true; candidates?: ArtistCandidate[] }
  /** not a name Inkbunny allows, so nothing was asked */
  | { kind: "invalid" }
  /** e621 couldn't be asked (an error): nothing cached, ask again after a minute */
  | { kind: "unavailable" };

/** Inkbunny's artist names: letters, digits, `_` and `-`. Anything else would widen or break the search. */
const NAME = /^[A-Za-z0-9_-]{1,40}$/;
export const validIbName = (name: string): boolean => NAME.test(name);

/** The wildcard pattern for a (valid) name; null for one that isn't, so a `*`, `/`, `?` or `&` never reaches e621. */
export const urlPattern = (name: string): string | null => (validIbName(name) ? `*inkbunny.net/${name}*` : null);

/** An e621 tag name: no whitespace, comma or `*`, and no leading `-`, `~` or `:` (it goes into queries and blacklists). */
export const validE6TagName = (s: unknown): s is string => typeof s === "string" && /^[^\s,*]+$/.test(s) && !/^[-~:]/.test(s);

const posInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const validCandidate = (c: unknown): c is ArtistCandidate => !!c && typeof c === "object" && posInt((c as ArtistCandidate).id) && validE6TagName((c as ArtistCandidate).name);

interface Cached {
  at: number;
  /** `hit` null: asked, and no single artist is this one; `candidates`: several link to it (an ambiguous miss, cached too) */
  data: { hit: ArtistCandidate | null; candidates?: ArtistCandidate[] };
}

/** A cached value read back: anything not of this shape, or older than a week, is a miss. */
function readCached(v: unknown, now: number): Cached | null {
  const c = v as Cached | null | undefined;
  if (!c || typeof c !== "object" || typeof c.at !== "number" || !c.data || typeof c.data !== "object") return null;
  const { hit, candidates } = c.data;
  if (hit !== null && !validCandidate(hit)) return null;
  if (candidates !== undefined && !(Array.isArray(candidates) && candidates.length <= 20 && candidates.every(validCandidate))) return null;
  const age = now - c.at;
  return age >= 0 && age < ARTIST_TTL_MS ? c : null;
}

/** The link's path's first segment, host `inkbunny.net` (any `www.`), case-insensitive. */
function linkIsFor(url: string, name: string): boolean {
  const m = /^(?:https?:)?\/\/(?:www\.)?inkbunny\.net\/([^/?#\s]+)/i.exec(url.trim());
  return !!m && m[1].toLowerCase() === name.toLowerCase();
}

/** The live links of an artist row: e621's normalized form when it has one (lowercase host, one trailing slash), else the raw one. */
function linksOf(a: ArtistRow): string[] {
  const urls = Array.isArray(a.urls) ? a.urls : [];
  return urls.filter((u) => u && u.is_active !== false).map((u) => u.normalized_url || u.url).filter((u): u is string => typeof u === "string" && !!u);
}

type Pick = { row: ArtistRow } | { ambiguous: ArtistRow[] } | null;
const lower = (s: string) => s.toLowerCase();
const stripArtist = (s: string) => lower(s).replace(/_\(artist\)$/, "");

/**
 * The row whose link is really this artist's. A wildcard also finds `inkbunny.net/shouk2`, so each row's
 * links are checked; a row with no live link never counts (fail closed), nor does an inactive artist.
 * With several rows linking to the name: the one named exactly like the Inkbunny artist, else the one
 * named so but for a trailing `_(artist)`; still more than one → ambiguous, with the candidates.
 */
function pick(rows: ArtistRow[], name: string): Pick {
  const linked = rows.filter((a) => a && a.is_active !== false && posInt(a.id) && validE6TagName(a.name) && linksOf(a).some((u) => linkIsFor(u, name)));
  if (linked.length === 0) return null;
  if (linked.length === 1) return { row: linked[0] };
  const exact = linked.filter((a) => lower(a.name) === lower(name));
  if (exact.length === 1) return { row: exact[0] };
  const stripped = linked.filter((a) => stripArtist(a.name) === lower(name));
  if (exact.length === 0 && stripped.length === 1) return { row: stripped[0] };
  return { ambiguous: linked.slice(0, 20) };
}

const guess = (name: string, candidates?: ArtistCandidate[]): ArtistBridge => ({ kind: "guess", name: lower(name), needsConfirm: true, ...(candidates?.length ? { candidates } : {}) });
const fromData = (d: Cached["data"], name: string): ArtistBridge => (d.hit ? { kind: "match", id: d.hit.id, name: d.hit.name } : guess(name, d.candidates));

// ---- the cache: a memory layer (so a second card needn't wait for the disk), bigStorage, and its index ----
const memory = new Map<string, Cached>();
let writes: Promise<unknown> = Promise.resolve();

/** How long to wait for another tab's lock, and for a disk read, before going on without them. */
export const LOCK_WAIT_MS = 5000;
export const DISK_WAIT_MS = 2000;

/**
 * Runs `fn` alone across tabs when the browser has Web Locks, else alone in this tab. A lock that
 * can't be had (the API throws, or isn't granted within `LOCK_WAIT_MS`) means `fn` runs here without it;
 * `fn` itself failing is its own error and doesn't run it again.
 */
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  let locks: LockManager | undefined;
  try {
    locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  } catch {
    locks = undefined; // e.g. a SecurityError in a sandboxed frame
  }
  if (!locks?.request) return fn();
  let started = false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), LOCK_WAIT_MS);
  try {
    return (await locks.request(ARTIST_LOCK, { signal: ctl.signal }, () => {
      started = true;
      clearTimeout(timer);
      return fn();
    })) as T;
  } catch (e) {
    if (started) throw e;
    return fn();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stores an entry and its place in the index (oldest first, `ARTIST_CACHE_CAP` long at most; the oldest
 * go, once the index is written). An entry that can't be written isn't indexed. An index that can't be
 * read evicts nothing and isn't rewritten (rewriting it would orphan the entries it lists); one that isn't
 * a list is started afresh, again without evicting.
 */
function queue(run: () => Promise<void>): Promise<void> {
  const task = () => exclusive(run);
  const next = writes.then(task, task);
  writes = next.catch(() => undefined);
  return next.catch(() => undefined);
}

/** A disk call inside a write, bounded: a hung one is a failed write (undefined), so it can't block the writes behind it. */
const io = <T>(p: Promise<T>) => within(p, DISK_WAIT_MS);

function remember(key: string, entry: Cached): Promise<void> {
  return queue(async () => {
    // an index that can't be read means neither the entry nor the index is written: the entry would be orphaned
    const r = (await io(bigStorage.getChecked<unknown>(ARTIST_INDEX_KEY))) ?? { ok: false as const };
    if (!r.ok || !(await io(bigStorage.set(key, entry)))) return;
    const known = Array.isArray(r.value) ? r.value.filter((k): k is string => typeof k === "string" && k.startsWith(PREFIX) && k !== key) : [];
    const list = r.value === undefined || Array.isArray(r.value);
    const index = list ? [...known, key] : [key];
    const dropped = list ? index.splice(0, Math.max(0, index.length - ARTIST_CACHE_CAP)) : [];
    if (!(await io(bigStorage.set(ARTIST_INDEX_KEY, index)))) return;
    for (const k of dropped) await io(bigStorage.del(k));
  });
}

/**
 * Deletes an entry that was seen expired or ill-shaped, and takes it out of the index. Inside the lock the
 * key is read again: another tab may have written a fresh one since, and that one stays.
 */
function forget(key: string, now: number): Promise<void> {
  return queue(async () => {
    const raw = await io(bigStorage.get<unknown>(key));
    if (raw !== undefined && readCached(raw, now) !== null) return;
    if (raw !== undefined) await io(bigStorage.del(key));
    const r = await io(bigStorage.getChecked<unknown>(ARTIST_INDEX_KEY));
    if (r?.ok && Array.isArray(r.value) && r.value.includes(key)) await io(bigStorage.set(ARTIST_INDEX_KEY, r.value.filter((k) => k !== key)));
  });
}

/** Tests: resolves when the cache writes started so far are done. */
export const artistCacheIdle = (): Promise<void> => writes.then(() => undefined);

/** One place that puts an entry in memory, so the cap holds however it got there. */
function put(key: string, entry: Cached) {
  memory.delete(key);
  memory.set(key, entry);
  while (memory.size > ARTIST_CACHE_CAP) memory.delete(memory.keys().next().value as string);
}

function keep(key: string, entry: Cached) {
  put(key, entry);
  void remember(key, entry); // not waited for: the answer doesn't depend on the disk
}

/** `p`, or undefined if it hasn't answered in `ms` (a blocked IndexedDB never does). */
function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      () => (clearTimeout(timer), resolve(undefined)),
    );
  });
}

async function lookup(key: string, now: number, signal: AbortSignal): Promise<Cached | null> {
  const mem = memory.get(key);
  if (mem && readCached(mem, now)) return mem;
  memory.delete(key);
  if (signal.aborted) return null;
  const raw = await within(bigStorage.get<unknown>(key), DISK_WAIT_MS); // a hang is a miss
  if (raw === undefined) return null;
  const c = readCached(raw, now);
  if (c) put(key, c);
  else void forget(key, now); // expired, or not of this shape
  return c;
}

// ---- one ask per artist at a time, shared by whoever wants it ----
interface Shared {
  promise: Promise<ArtistBridge>;
  ctl: AbortController;
  waiters: number;
  done: boolean;
}
const inFlight = new Map<string, Shared>();
const unavailableUntil = new Map<string, number>();
const UNAVAILABLE_CAP = 200;
/** Remembers "couldn't ask" for a minute; expired marks go, and the map stays small. */
function markUnavailable(key: string, at: number) {
  for (const [k, until] of unavailableUntil) if (until <= at) unavailableUntil.delete(k);
  unavailableUntil.delete(key);
  unavailableUntil.set(key, at + UNAVAILABLE_MS);
  while (unavailableUntil.size > UNAVAILABLE_CAP) unavailableUntil.delete(unavailableUntil.keys().next().value as string);
}

/** Tests: forget what's in flight, in memory and what failed. */
export function resetArtistBridge() {
  for (const s of inFlight.values()) s.ctl.abort();
  inFlight.clear();
  unavailableUntil.clear();
  memory.clear();
  writes = Promise.resolve();
}

export interface ArtistBridgeOptions {
  signal?: AbortSignal;
  /** tests: the clock */
  now?: () => number;
  /** ask even when e621 couldn't be asked a moment ago: someone picked a side, or tapped Try again */
  again?: boolean;
}

const abortError = () => new DOMException("The request was cancelled", "AbortError");

async function ask(name: string, search: ArtistSearch, key: string, now: () => number, signal: AbortSignal): Promise<ArtistBridge> {
  try {
    if (signal.aborted) throw abortError();
    const run = async (pattern: string) => {
      const rows: unknown = await search(pattern, { limit: ARTIST_PAGE, signal });
      if (!Array.isArray(rows)) throw new Error("not a list of artists");
      return rows as ArtistRow[];
    };
    const rows = await run(`*inkbunny.net/${name}*`);
    let found = pick(rows, name);
    // a full page may hold other artists ahead of the real one; so does a lone row that isn't named like the artist
    const sameName = found && "row" in found && lower(found.row.name) === lower(name);
    if (rows.length >= ARTIST_PAGE && !sameName) {
      for (const pattern of [`*inkbunny.net/${name}`, `*inkbunny.net/${name}/`]) {
        const precise = pick(await run(pattern), name);
        if (precise) {
          found = precise;
          break;
        }
      }
    }
    const data: Cached["data"] = !found ? { hit: null } : "row" in found ? { hit: { id: found.row.id, name: found.row.name } } : { hit: null, candidates: found.ambiguous.map((a) => ({ id: a.id, name: a.name })) };
    keep(key, { at: now(), data });
    return fromData(data, name);
  } catch {
    if (signal.aborted) throw abortError(); // whoever wanted the answer has gone
    // anything else, an AbortError from the e621 client's own timeout included, is e621 not answering
    markUnavailable(key, now());
    return { kind: "unavailable" };
  }
}

function start(name: string, search: ArtistSearch, key: string, now: () => number): Shared {
  const ctl = new AbortController();
  const shared: Shared = { ctl, waiters: 0, done: false, promise: undefined as never };
  shared.promise = (async () => {
    const cached = await lookup(key, now(), ctl.signal);
    return cached ? fromData(cached.data, name) : ask(name, search, key, now, ctl.signal);
  })();
  const settle = () => {
    shared.done = true;
    if (inFlight.get(key) === shared) inFlight.delete(key);
  };
  shared.promise.then(settle, settle);
  inFlight.set(key, shared);
  return shared;
}

/** Waits for the shared ask, leaving on this caller's own abort; the ask itself stops only when every waiter has left. */
async function wait(shared: Shared, signal?: AbortSignal): Promise<ArtistBridge> {
  if (signal?.aborted) throw abortError();
  shared.waiters++;
  let onAbort: (() => void) | undefined;
  const left = new Promise<never>((_, reject) => signal?.addEventListener("abort", (onAbort = () => reject(abortError())), { once: true }));
  try {
    return await Promise.race([shared.promise, left]);
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (--shared.waiters === 0 && !shared.done) shared.ctl.abort();
  }
}

/**
 * Looks one Inkbunny artist up on e621. A week's cache, hits and misses alike, is read first (a value of
 * the wrong shape is a miss); one ask per artist is in flight at a time, and it stops only when every
 * caller waiting on it has aborted; an error or an abort is never cached, and an error is not retried for
 * a minute. A caller's own abort throws (AbortError); an e621 error (an AbortError from the client's own
 * timeout too), or a reply that isn't a list, gives `unavailable`.
 */
export async function bridgeArtist(
  name: string,
  search: ArtistSearch = e621ArtistSearch,
  opts: ArtistBridgeOptions = {},
): Promise<ArtistBridge> {
  if (!validIbName(name)) return { kind: "invalid" };
  const now = opts.now ?? Date.now;
  const key = PREFIX + lower(name);
  for (let attempt = 0; ; attempt++) {
    if (opts.signal?.aborted) throw abortError();
    const until = unavailableUntil.get(key);
    if (until !== undefined) {
      if (until > now() && !opts.again) return { kind: "unavailable" };
      unavailableUntil.delete(key);
    }
    try {
      return await wait(inFlight.get(key) ?? start(name, search, key, now), opts.signal);
    } catch (e) {
      // the shared ask was stopped by others leaving while this caller stayed: look again, don't start a crowd
      if (!isAbort(e) || opts.signal?.aborted || attempt >= 2) throw e;
    }
  }
}
