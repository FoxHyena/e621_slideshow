import { ibCall, type IbCallOpts } from "./client";
import { ibImage } from "./adapt";

/**
 * Search's autocomplete on Inkbunny (UX §5): keywords with their counts from `api_search_autosuggest`,
 * artists with their avatars from `api_username_autosuggest`. Both go through the lane at `user`
 * priority (never more than a request a second, O12.1); the caller debounces, aborts and caches by term.
 */
export interface KeywordSuggestion {
  keyword: string;
  /** submissions using it, when Inkbunny says */
  count: number | null;
}
export interface ArtistSuggestion {
  name: string;
  /** the avatar through the Worker, or null (the Bends mark stands in) */
  icon: string | null;
}

/** Shortest text asked about, and the debounce before the ask (UX §5; the lane's second is on top). */
export const SUGGEST_MIN = 3;
export const SUGGEST_DEBOUNCE_MS = 250;
/** Rows kept of each kind. */
const KEYWORDS = 6;
const ARTISTS = 4;

type Reply = { results?: unknown } & Record<string, unknown>;
type Row = Record<string, unknown>;

const rows = (r: Reply): Row[] => (Array.isArray(r.results) ? r.results.filter((x): x is Row => !!x && typeof x === "object") : []);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** "1,234 submissions" or 1234 → 1234; no number → null */
const count = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : null;
  const m = /^\s*([\d,]+)\b/.exec(text(v));
  const n = m ? Number(m[1].replaceAll(",", "")) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};

/** Keyword rows of a `search_autosuggest` reply: the keyword, its count, no repeats, no odd text. */
export function parseKeywords(r: Reply): KeywordSuggestion[] {
  const seen = new Set<string>();
  const out: KeywordSuggestion[] = [];
  for (const row of rows(r)) {
    const keyword = text(row.value ?? row.keyword ?? row.singleword).replace(/\s+/g, " ");
    if (!keyword || keyword.length > 64 || seen.has(keyword.toLowerCase())) continue;
    seen.add(keyword.toLowerCase());
    out.push({ keyword, count: count(row.count ?? row.submissions_count ?? row.info) });
    if (out.length === KEYWORDS) break;
  }
  return out;
}

/** Artist rows of a `username_autosuggest` reply: a name Inkbunny allows (`[\w-]+`), its avatar if it is one of ours. */
export function parseArtists(r: Reply): ArtistSuggestion[] {
  const seen = new Set<string>();
  const out: ArtistSuggestion[] = [];
  for (const row of rows(r)) {
    const name = text(row.value);
    if (!/^[\w-]{1,64}$/.test(name) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, icon: ibImage(text(row.icon) || null) });
    if (out.length === ARTISTS) break;
  }
  return out;
}

/** Whether the text can be an artist's name (one word of Inkbunny's name characters). */
export const mayBeArtist = (term: string) => /^[\w-]{1,64}$/.test(term);

export async function suggestKeywords(term: string, opts: IbCallOpts = {}): Promise<KeywordSuggestion[]> {
  return parseKeywords(await ibCall<Reply>("search_autosuggest", { keyword: term }, { lane: "user", ...opts }));
}

export async function suggestArtists(term: string, opts: IbCallOpts = {}): Promise<ArtistSuggestion[]> {
  // `user`, as the keywords: the reader is typing, ahead of feed refills (`page`); the 2026-12-07 move to `page` is undone
  return parseArtists(await ibCall<Reply>("username_autosuggest", { username: term }, { lane: "user", ...opts }));
}
