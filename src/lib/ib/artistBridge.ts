import { bigStorage } from "@/lib/bigStorage";
import { isAbort } from "@/lib/e621/client";

/**
 * Inkbunny artist → e621 artist (PLAN P11, O11.1). One request per artist, by the link e621 keeps on
 * the artist (`/artists.json?search[url_matches]=*inkbunny.net/<name>*`), cached for a week in
 * `bigStorage`, misses included. A miss gives a same-name suggestion that the user must confirm: it is
 * never a confirmed match.
 */

export const ARTIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const KEY = "ib-bridge-artist:";

/** The part of an e621 artist row this reads (`getArtistsByUrl`'s rows in the e621 client). */
export interface ArtistRow {
  id: number;
  name: string;
  urls?: { url?: string; normalized_url?: string }[];
  url_string?: string;
}

/** Asks e621 for artists whose links match a wildcard pattern: the e621 client's call, in its lane. */
export type ArtistSearch = (pattern: string, signal?: AbortSignal) => Promise<ArtistRow[]>;

export type ArtistBridge =
  /** e621 lists this artist with the Inkbunny link: a confirmed match */
  | { kind: "match"; name: string; id: number }
  /** no link found; a same-name artist might be the same person: the user must confirm before it is used */
  | { kind: "guess"; name: string; needsConfirm: true }
  /** not a name Inkbunny allows, so nothing was asked */
  | { kind: "invalid" }
  /** e621 couldn't be asked (an error): nothing cached, ask again later */
  | { kind: "unavailable" };

/** Inkbunny's artist names: letters, digits, `_` and `-`. Anything else would widen or break the search. */
const NAME = /^[A-Za-z0-9_-]{1,40}$/;
export const validIbName = (name: string): boolean => NAME.test(name);

/** The wildcard pattern for a (valid) name; null for one that isn't, so a `*`, `/`, `?` or `&` never reaches e621. */
export const urlPattern = (name: string): string | null => (validIbName(name) ? `*inkbunny.net/${name}*` : null);

interface Cached {
  at: number;
  /** null: asked, and e621 has no such artist */
  hit: { id: number; name: string } | null;
}

/** The link's path's first segment, host `inkbunny.net` (any `www.`), case-insensitive. */
function linkIsFor(url: string, name: string): boolean {
  const m = /^(?:https?:)?\/\/(?:www\.)?inkbunny\.net\/([^/?#]+)/i.exec(url.trim());
  return !!m && m[1].toLowerCase() === name.toLowerCase();
}

/** The links of an artist row, whichever form e621 sent. */
function linksOf(a: ArtistRow): string[] {
  return [...(a.urls ?? []).flatMap((u) => [u.url, u.normalized_url]), ...(a.url_string?.split(/\s+/) ?? [])].filter((u): u is string => !!u);
}

/**
 * The row whose link is really this artist's: a wildcard also finds `inkbunny.net/shouk2`, so the
 * pattern's rows are checked. A row that lists no links at all is believed (e621 already filtered it).
 */
function pick(rows: ArtistRow[], name: string): ArtistRow | null {
  const real = rows.filter((a) => a && typeof a.id === "number" && typeof a.name === "string");
  return real.find((a) => linksOf(a).some((u) => linkIsFor(u, name))) ?? (real.length === 1 && linksOf(real[0]).length === 0 ? real[0] : null);
}

const guess = (name: string): ArtistBridge => ({ kind: "guess", name: name.toLowerCase(), needsConfirm: true });
const fromCache = (c: Cached, name: string): ArtistBridge => (c.hit ? { kind: "match", ...c.hit } : guess(name));

export interface ArtistBridgeOptions {
  signal?: AbortSignal;
  /** tests: the clock */
  now?: () => number;
}

/**
 * Looks one Inkbunny artist up on e621. A week's cache, hits and misses alike, is read first; an error
 * or an abort is never cached. An abort throws (AbortError); an e621 error gives `unavailable`.
 */
export async function bridgeArtist(name: string, search: ArtistSearch, opts: ArtistBridgeOptions = {}): Promise<ArtistBridge> {
  const pattern = urlPattern(name);
  if (!pattern) return { kind: "invalid" };
  const now = opts.now ?? Date.now;
  const key = KEY + name.toLowerCase();

  const cached = await bigStorage.get<Cached>(key);
  if (cached && typeof cached.at === "number" && now() - cached.at >= 0 && now() - cached.at < ARTIST_TTL_MS) return fromCache(cached, name);

  let rows: ArtistRow[];
  try {
    rows = await search(pattern, opts.signal);
  } catch (e) {
    if (isAbort(e)) throw e;
    return { kind: "unavailable" };
  }
  const row = pick(rows, name);
  const entry: Cached = { at: now(), hit: row ? { id: row.id, name: row.name } : null };
  await bigStorage.set(key, entry);
  return fromCache(entry, name);
}
