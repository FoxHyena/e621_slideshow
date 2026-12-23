import type { Post, TagCategoryName } from "../e621/types";

/** Artist tags that aren't a person. */
export const NOT_ARTISTS = new Set(["conditional_dnp", "sound_warning", "epilepsy_warning", "avoid_posting", "third-party_edit"]);
/** Artist tags that name no one (e621's placeholders), never suggested. */
export const NOBODY = new Set(["unknown_artist", "anonymous_artist", "unknown_artist_signature", "third-party_edit", "sketch_artist", "artist_request"]);
/** The order tags show in on a card (the artist tag is in the artist line, not here). */
/** The kinds a card's tag row shows, in its order. */
export const TAG_ORDER: TagCategoryName[] = ["copyright", "character", "species", "general", "lore", "meta"];

export function artists(post: Pick<Post, "tags"> & Partial<Pick<Post, "ib" | "uploader_name">>): string[] {
  const all = (post.tags.artist ?? []).filter((t) => !NOT_ARTISTS.has(t));
  // an Inkbunny post that joined its e621 twin carries e621's artist tags too (for the blacklist): only the Inkbunny artist is credited
  const own = post.ib?.e6Id && post.uploader_name ? post.uploader_name.toLowerCase() : null;
  return own ? all.filter((t) => t.toLowerCase() === own) : all;
}

/**
 * An artist as the app names them: e621's tag with spaces for underscores, an Inkbunny artist in the username's own case
 * ("Fox_Painter" → "Fox Painter"; the tag is lower-cased for lookups, the post keeps the name as Inkbunny spells it).
 */
export function artistLabel(post: Pick<Post, "ib" | "uploader_name">, tag: string): string {
  const own = post.ib && post.uploader_name && post.uploader_name.toLowerCase() === tag.toLowerCase() ? post.uploader_name : tag;
  return own.replaceAll("_", " ");
}

/** "3h", "2d": how long ago, in the largest whole unit. */
export function ago(iso: string, now: number): string {
  const sec = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(sec)) return "";
  const steps: [number, string][] = [
    [60, "s"],
    [60, "m"],
    [24, "h"],
    [30, "d"],
    [12, "mo"],
  ];
  let v = sec;
  for (const [n, unit] of steps) {
    if (v < n) return `${Math.floor(v)}${unit}`;
    v /= n;
  }
  return `${Math.floor(v)}y`;
}

export function compact(n: number): string {
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** A card's tag row: by kind in e621's order; `first` (For You's picks, in their order) lead it. The artist is in the bar, never here. */
export function cardTags(post: Pick<Post, "tags">, first: readonly string[] = []): (readonly [TagCategoryName, string])[] {
  const all = TAG_ORDER.flatMap((c) => (post.tags[c] ?? []).map((t) => [c, t] as const));
  if (!first.length) return all;
  const lead = first.flatMap((t) => all.filter(([, x]) => x === t).slice(0, 1));
  return [...lead, ...all.filter(([, x]) => !first.includes(x))];
}

/** The follow toast's second line: "2 skipped: saffron hare, harbor seal"; past two, "5 skipped: saffron hare, harbor seal and 3 more". */
export function skippedLine(names: string[]): string {
  const shown = names
    .slice(0, 2)
    .map((n) => n.replaceAll("_", " "))
    .join(", ");
  return `${names.length} skipped: ${shown}${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;
}

/** The toast when a list couldn't be read again: what was on show stays. */
export const couldNotRefresh = (why: string): string => `Couldn't refresh: ${why}`;
