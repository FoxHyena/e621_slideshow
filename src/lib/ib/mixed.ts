import type { Post, AutocompleteTag, TagCategoryName } from "@/lib/e621/types";
import { TAG_CATEGORIES } from "@/lib/e621/types";
import { parseBlacklist, type BlacklistRule } from "@/lib/query/blacklist";
import { ibWords, type MixedToken } from "@/lib/query/mixed";
import type { PostId } from "./ids";
import type { ArtistSuggestion, KeywordSuggestion } from "./suggest";

/**
 * Search on Both's rules that need more than the first load (docs/inkbunny/UX.md §5, §18; owner-locked 2026-12-01). The
 * word splitting itself is `@/lib/query/mixed` (a share link needs it in the first load); this is the rest: the line
 * under the chips, what hides a post on Inkbunny, the order that takes turns, and the one suggestion list.
 */

// ---- the line under the chips ----------------------------------------------------------------------------

const list = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`);
/** At most this many words are named; the rest are counted ("and 2 more"), so a long query keeps the line short. */
const NAMED = 4;

/**
 * Which of your words only e621 understands, and what is not used, in one or two short lines (the designer's wording:
 * "score:>200 narrows e621 only. Inkbunny has no score."). Null when every word goes to both sites.
 */
export function mixedNote(tokens: MixedToken[]): string | null {
  const e6 = tokens.filter((t) => t.kind === "e6").map((t) => t.raw);
  const order = tokens.filter((t) => t.kind === "order").map((t) => t.raw);
  const noText = tokens.length > 0 && ibWords(tokens) === "";
  const out: string[] = [];
  if (e6.length) {
    const shown = e6.length > NAMED + 1 ? [...e6.slice(0, NAMED), `${e6.length - NAMED} more`] : e6;
    out.push(`${list(shown)} ${e6.length === 1 ? "narrows" : "narrow"} e621 only.`);
    out.push(e6.some((w) => /^-?score:/i.test(w)) ? "Inkbunny has no score." : `Inkbunny doesn't read ${e6.length === 1 ? "it" : "them"}.`);
  }
  if (order.length) out.push(`${list(order.length > NAMED + 1 ? [...order.slice(0, NAMED), `${order.length - NAMED} more`] : order)} ${order.length === 1 ? "isn't" : "aren't"} used on Both: the Order chip sorts both sites.`);
  // nothing for Inkbunny to look for (only minus and e621 words): its half is empty, which the line says rather than leaving the feed to look half-broken
  if (noText) out.push("Inkbunny needs a plain word to search.");
  return out.length ? out.join(" ") : null;
}

// ---- hiding on Inkbunny ----------------------------------------------------------------------------------

/**
 * `-word` hides on Inkbunny by keyword. Whether Inkbunny's own `api_search` takes a minus is not known (the saved API page in
 * the repo is not there to read, and the app never asks Inkbunny what it has not been told it may), so the plain words are the
 * search and the minus words are blacklist rules for that one feed: a post carrying the keyword is hidden, as a blacklist does.
 */
export function minusRules(tokens: MixedToken[]): BlacklistRule[] {
  // one rule a word: the blacklist hides a post that has every plain term of a line
  return parseBlacklist(tokens.filter((t) => t.kind === "minus").map((t) => t.word.replace(/^[-~]+/, "")).filter(Boolean).join("\n"));
}

// ---- the order that takes turns ---------------------------------------------------------------------------

/**
 * Merge keys for "Most favorited": the sites take turns, each in its own order, so the bigger one does not bury the
 * smaller (UX §5). Each post gets the next place of its own site, e621's the even ones and Inkbunny's the odd ones, and
 * the merge emits the largest key first. A site that has run out, or failed, simply leaves its places to the other.
 */
export function turnKeys(): { e6: (p: Post) => string; ib: (p: Post) => string } {
  const seen: [Map<PostId, number>, Map<PostId, number>] = [new Map(), new Map()];
  const key = (side: 0 | 1) => (p: Post) => {
    const m = seen[side];
    let n = m.get(p.id);
    if (n === undefined) {
      n = m.size;
      m.set(p.id, n);
    }
    // larger first, fixed width so strings compare as numbers
    return String(999_999_999 - (2 * n + side)).padStart(10, "0");
  };
  return { e6: key(0), ib: key(1) };
}

// ---- the one suggestion list ------------------------------------------------------------------------------

/** A word the sites know, as one row: both counts when both have it. */
export interface WordRow {
  kind: "word";
  /** what is inserted: lower case, spaces as underscores (a keyword like "red fox" is `red_fox`, which both sites read) */
  name: string;
  e6: { count: number; category: TagCategoryName; was: string | null } | null;
  ib: { count: number | null } | null;
}
/** An artist on one site: "artist on e621" / "artist on Inkbunny". */
export interface ArtistRow {
  kind: "artist";
  site: "e6" | "ib";
  name: string;
  icon: string | null;
}
export type MixedRow = WordRow | ArtistRow;

/** Rows kept of each kind: the six the designer drew are four words and two artists; a little more room for words. */
export const WORD_ROWS = 6;
/** The list shows seven rows before it scrolls: the artists keep their places, so the words give way to them */
const VISIBLE_ROWS = 7;
export const ARTISTS_PER_SITE = 1;

const slug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "_");

/**
 * e621's tags and Inkbunny's keywords for the word being typed, as one list (UX §5): a word both sites have is one row
 * with both counts, then the words only e621 has, then the words only Inkbunny has; e621's artists and Inkbunny's artists
 * come after, one of each in turn. Either side may be empty (it failed, or was not asked).
 */
export function mergeSuggestions(e6: AutocompleteTag[], keywords: KeywordSuggestion[], artists: ArtistSuggestion[]): MixedRow[] {
  const words = new Map<string, { row: WordRow; at: number }>();
  const e6Artists: ArtistRow[] = [];
  e6.forEach((t, i) => {
    const category = TAG_CATEGORIES[t.category] ?? "general";
    if (category === "artist") {
      e6Artists.push({ kind: "artist", site: "e6", name: t.name, icon: null });
      return;
    }
    if (!words.has(t.name)) words.set(t.name, { row: { kind: "word", name: t.name, e6: { count: t.post_count, category, was: t.antecedent_name }, ib: null }, at: i });
  });
  keywords.forEach((k, i) => {
    const name = slug(k.keyword);
    const have = words.get(name);
    if (have) have.row.ib = { count: k.count };
    else words.set(name, { row: { kind: "word", name, e6: null, ib: { count: k.count } }, at: i });
  });
  const rank = (r: WordRow) => (r.e6 && r.ib ? 0 : r.e6 ? 1 : 2);
  const rows: MixedRow[] = [...words.values()].sort((a, b) => rank(a.row) - rank(b.row) || a.at - b.at).slice(0, 100).map((w) => w.row);
  const ibArtists: ArtistRow[] = artists.map((a) => ({ kind: "artist", site: "ib", name: a.name, icon: a.icon }));
  const artistRows = Math.min(e6Artists.length, ARTISTS_PER_SITE) + Math.min(ibArtists.length, ARTISTS_PER_SITE);
  rows.length = Math.min(rows.length, Math.max(3, Math.min(WORD_ROWS, VISIBLE_ROWS - artistRows)));
  for (let i = 0; i < ARTISTS_PER_SITE; i++) {
    if (e6Artists[i]) rows.push(e6Artists[i]);
    if (ibArtists[i]) rows.push(ibArtists[i]);
  }
  return rows;
}
