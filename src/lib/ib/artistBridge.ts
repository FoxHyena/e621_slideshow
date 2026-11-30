import { bigStorage } from "@/lib/bigStorage";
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
const INDEX_KEY = "e6ss:v1:ib-artist-bridge-index";

/** The part of an e621 artist row this reads (`getArtistsByUrl`'s rows in the e621 client). */
export interface ArtistRow {
  id: number;
  name: string;
  is_active?: boolean;
  urls: { url: string; normalized_url?: string; is_active?: boolean }[];
}

/** Asks e621 for artists whose links match a wildcard pattern, `limit` rows: the e621 client's call, in its lane. */
export type ArtistSearch = (pattern: string, opts: { limit: number; signal?: AbortSignal }) => Promise<ArtistRow[]>;

export type ArtistBridge =
  /** e621 lists this artist with the Inkbunny link: a confirmed match */
  | { kind: "match"; name: string; id: number }
  /** no link found; a same-name artist might be the same person: the user must confirm before it is used */
  | { kind: "guess"; name: string; needsConfirm: true }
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

interface Cached {
  at: number;
  /** null: asked, and e621 has no such artist */
  data: { hit: { id: number; name: string } | null };
}

/** A cached value read back: anything not of this shape is a miss. */
function readCached(v: unknown, now: number): Cached | null {
  const c = v as Cached | null | undefined;
  if (!c || typeof c !== "object" || typeof c.at !== "number" || !c.data || typeof c.data !== "object") return null;
  const hit = c.data.hit;
  if (hit !== null && !(hit && typeof hit === "object" && typeof hit.id === "number" && Number.isFinite(hit.id) && validE6TagName(hit.name))) return null;
  const age = now - c.at;
  return age >= 0 && age < ARTIST_TTL_MS ? c : null;
}

/** The link's path's first segment, host `inkbunny.net` (any `www.`), case-insensitive. */
function linkIsFor(url: string, name: string): boolean {
  const m = /^(?:https?:)?\/\/(?:www\.)?inkbunny\.net\/([^/?#\s]+)/i.exec(url.trim());
  return !!m && m[1].toLowerCase() === name.toLowerCase();
}

/** The links of an artist row: e621's normalized form when it has one (lowercase host, one trailing slash), else the raw one. */
function linksOf(a: ArtistRow): string[] {
  const urls = Array.isArray(a.urls) ? a.urls : [];
  return urls.map((u) => u?.normalized_url || u?.url).filter((u): u is string => typeof u === "string" && !!u);
}

/**
 * The row whose link is really this artist's. A wildcard also finds `inkbunny.net/shouk2`, so each row's
 * links are checked; a row with no readable links never counts (fail closed). With several rows linking
 * to the name, the one named like the Inkbunny artist wins; with none named so, there is no match.
 */
function pick(rows: ArtistRow[], name: string): ArtistRow | null {
  const linked = rows.filter((a) => a && typeof a.id === "number" && validE6TagName(a.name) && linksOf(a).some((u) => linkIsFor(u, name)));
  if (linked.length === 1) return linked[0];
  return linked.find((a) => a.name.toLowerCase() === name.toLowerCase()) ?? null;
}

const guess = (name: string): ArtistBridge => ({ kind: "guess", name: name.toLowerCase(), needsConfirm: true });
const fromHit = (hit: { id: number; name: string } | null, name: string): ArtistBridge => (hit ? { kind: "match", id: hit.id, name: hit.name } : guess(name));

// ---- the cache's index: oldest first, capped; writes go one at a time so the list isn't lost ----
let writes: Promise<unknown> = Promise.resolve();
function remember(key: string, entry: Cached): Promise<void> {
  const run = async () => {
    const raw = await bigStorage.get<unknown>(INDEX_KEY);
    const index = (Array.isArray(raw) ? raw : []).filter((k): k is string => typeof k === "string" && k !== key);
    index.push(key);
    const dropped = index.splice(0, Math.max(0, index.length - ARTIST_CACHE_CAP));
    await bigStorage.set(key, entry);
    await bigStorage.set(INDEX_KEY, index);
    for (const k of dropped) await bigStorage.del(k);
  };
  const next = writes.then(run, run);
  writes = next.catch(() => undefined);
  return next.catch(() => undefined);
}

// ---- one ask per artist at a time, and a short memory of "couldn't ask" ----
const inFlight = new Map<string, Promise<ArtistBridge>>();
const unavailableUntil = new Map<string, number>();

/** Tests: forget what's in flight and what failed. */
export function resetArtistBridge() {
  inFlight.clear();
  unavailableUntil.clear();
  writes = Promise.resolve();
}

export interface ArtistBridgeOptions {
  signal?: AbortSignal;
  /** tests: the clock */
  now?: () => number;
}

async function ask(name: string, search: ArtistSearch, key: string, now: () => number, signal?: AbortSignal): Promise<ArtistBridge> {
  try {
    const run = async (pattern: string) => {
      const rows: unknown = await search(pattern, { limit: ARTIST_PAGE, signal });
      if (!Array.isArray(rows)) throw new Error("not a list of artists");
      return rows as ArtistRow[];
    };
    let rows = await run(`*inkbunny.net/${name}*`);
    let row = pick(rows, name);
    // a full page may hold other artists ahead of the real one: ask exactly for this name's link before calling it a miss
    for (const pattern of rows.length >= ARTIST_PAGE && !row ? [`*inkbunny.net/${name}`, `*inkbunny.net/${name}/`] : []) {
      rows = await run(pattern);
      row = pick(rows, name);
      if (row) break;
    }
    const hit = row ? { id: row.id, name: row.name } : null;
    await remember(key, { at: now(), data: { hit } });
    return fromHit(hit, name);
  } catch (e) {
    if (isAbort(e)) throw e;
    unavailableUntil.set(key, now() + UNAVAILABLE_MS);
    return { kind: "unavailable" };
  }
}

/**
 * Looks one Inkbunny artist up on e621. A week's cache, hits and misses alike, is read first (a value of
 * the wrong shape is a miss); one ask per artist is in flight at a time; an error or an abort is never
 * cached, and an error is not retried for a minute. An abort throws (AbortError); an e621 error, or a
 * reply that isn't a list, gives `unavailable`.
 */
export async function bridgeArtist(name: string, search: ArtistSearch, opts: ArtistBridgeOptions = {}): Promise<ArtistBridge> {
  if (!validIbName(name)) return { kind: "invalid" };
  const now = opts.now ?? Date.now;
  const key = PREFIX + name.toLowerCase();

  const shared = inFlight.get(key);
  if (shared) {
    try {
      return await shared;
    } catch (e) {
      if (!isAbort(e) || opts.signal?.aborted) throw e; // the first caller left; this one is still here: ask on
    }
  }
  if ((unavailableUntil.get(key) ?? 0) > now()) return { kind: "unavailable" };

  const task = (async () => {
    const cached = readCached(await bigStorage.get<unknown>(key), now());
    return cached ? fromHit(cached.data.hit, name) : ask(name, search, key, now, opts.signal);
  })();
  inFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (inFlight.get(key) === task) inFlight.delete(key);
  }
}
