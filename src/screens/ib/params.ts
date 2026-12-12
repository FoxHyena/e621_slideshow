/**
 * What the Inkbunny screens keep in their URLs (docs/inkbunny/UX.md §3, §5): the artist page's segment,
 * the Media chip and the order chip. Pure, so a test reads them. A value that isn't recognised is the
 * default, so a hand-edited link still opens.
 */
import type { IbFeedSpec, IbOrder } from "@/lib/ib/feeds";
import { DEFAULT_SEARCH, type SearchSettings } from "@/lib/settings";

export type Media = SearchSettings["media"];
export type Segment = "gallery" | "scraps" | "favs";

export const SEGMENT_LABEL: Record<Segment, string> = { gallery: "Gallery", scraps: "Scraps", favs: "Favorites" };
export const ORDER_LABEL: Record<IbOrder, string> = { new: "Newest", pop: "Popular" };
export const DAYS_LABEL: Record<number, string> = { 1: "Today", 7: "Week", 30: "Month" };

export interface IbView {
  media: Media;
  order: IbOrder;
}
export interface IbArtistView extends IbView {
  segment: Segment;
}

const ALL: Media = DEFAULT_SEARCH.media;

function readMedia(q: URLSearchParams): Media {
  const m = q.get("m");
  if (m === null || !/^[igv]*$/.test(m)) return ALL;
  // like e621's: none is the default, never an empty feed
  return m ? { image: m.includes("i"), gif: m.includes("g"), video: m.includes("v") } : ALL;
}
const writeMedia = (q: URLSearchParams, media: Media) => {
  const m = `${media.image ? "i" : ""}${media.gif ? "g" : ""}${media.video ? "v" : ""}`;
  if (m && m !== "igv") q.set("m", m);
};
const readOrder = (q: URLSearchParams): IbOrder => (q.get("o") === "pop" ? "pop" : "new");

export function decodeArtist(params: string): IbArtistView {
  const q = new URLSearchParams(params);
  const s = q.get("s");
  const segment: Segment = s === "scraps" || s === "favs" ? s : "gallery";
  // Favorites are in the order they were favorited: no order chip there (UX §4)
  return { segment, media: readMedia(q), order: segment === "favs" ? "new" : readOrder(q) };
}

export function encodeArtist(v: IbArtistView): string {
  const q = new URLSearchParams();
  if (v.segment !== "gallery") q.set("s", v.segment);
  writeMedia(q, v.media);
  if (v.order === "pop" && v.segment !== "favs") q.set("o", "pop");
  return q.toString();
}

export function artistSpec(name: string, v: IbArtistView): IbFeedSpec {
  if (v.segment === "favs") return { kind: "favs", name };
  return { kind: "artist", name, scraps: v.segment === "scraps", order: v.order };
}

export interface IbResultsView extends IbView {
  text: string;
}

export function decodeIbResults(params: string): IbResultsView {
  const q = new URLSearchParams(params);
  return { text: (q.get("text") ?? "").trim().replace(/\s+/g, " ").slice(0, 256), media: readMedia(q), order: readOrder(q) };
}

/** `site=ib&text=…` first, as `resultsScreen` writes it, then the chips that aren't the default. */
export function encodeIbResults(v: IbResultsView): string {
  const q = new URLSearchParams({ site: "ib", text: v.text.trim().replace(/\s+/g, " ") });
  writeMedia(q, v.media);
  if (v.order === "pop") q.set("o", "pop");
  return q.toString();
}

/** `site=both&text=…` first (`bothResultsScreen`), then the chips that aren't the default (S6: Search on Both reads the same two chips). */
export function encodeBothResults(v: IbResultsView): string {
  const q = new URLSearchParams({ site: "both", text: v.text.trim().replace(/\s+/g, " ") });
  writeMedia(q, v.media);
  if (v.order === "pop") q.set("o", "pop");
  return q.toString();
}

/** The order chip's words on Both: no score order, and Inkbunny's "Popular" is "Most favorited" (the one count both sites have). */
export const BOTH_ORDER_LABEL: Record<IbOrder, string> = { new: "Newest", pop: "Most favorited" };

/** The segment's words for "nothing here" and the count line. */
export const NOUN: Record<Segment, [one: string, many: string]> = {
  gallery: ["submission", "submissions"],
  scraps: ["scrap", "scraps"],
  favs: ["favorite", "favorites"],
};

/** "1.2k submissions", "1 scrap"; null until the count is known. */
export function countLine(total: number | null, segment: Segment): string | null {
  if (total === null) return null;
  const n = total >= 1000 ? `${(Math.floor(total / 100) / 10).toFixed(1).replace(/\.0$/, "")}k` : String(total);
  return `${n} ${NOUN[segment][total === 1 ? 0 : 1]}`;
}

/** Why an Inkbunny feed shows nothing, in real counts (the e621 sentence names e621; this one counts ratings too). */
export function ibNoMatch(filtersOn: number, stats: { blacklisted: number; hidden: number; rated?: number; snoozed?: number }): string {
  const parts: string[] = [];
  if (filtersOn > 0) parts.push(`${["No", "One", "Two", "Three"][filtersOn] ?? filtersOn} ${filtersOn === 1 ? "filter is" : "filters are"} on`);
  const posts = (n: number) => `${n} ${n === 1 ? "post is" : "posts are"}`;
  if (stats.rated) parts.push(`${posts(stats.rated)} left out by your ratings`);
  if (stats.blacklisted) parts.push(`${posts(stats.blacklisted)} hidden by your blacklist`);
  if (stats.snoozed) parts.push(stats.snoozed === 1 ? "1 post is hidden because its artist is snoozed" : `${stats.snoozed} posts are hidden because their artists are snoozed`);
  if (stats.hidden) parts.push(`${stats.hidden} ${stats.hidden === 1 ? "post needs" : "posts need"} you signed in to Inkbunny`);
  if (parts.length === 0) return "Nothing on Inkbunny matches this search.";
  // two read "a and b"; three or more take the Oxford comma
  const s = parts.length === 1 ? parts[0] : parts.length === 2 ? `${parts[0]} and ${parts[1]}` : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

/**
 * What an empty artist feed says. "guests" and "friends" are about the artist's own work, so only their
 * Gallery and Scraps can say them: in Favorites the counts are other artists' posts, and the counted
 * "match" sentence is the answer there ("N posts need you signed in to Inkbunny").
 */
export function emptyKind(segment: Segment, stats: { blacklisted: number; hidden: number; rated?: number }, unavailable: number, mediaOn: boolean): "guests" | "match" | "friends" | "quiet" {
  const own = segment !== "favs";
  if (own && stats.hidden > 0 && stats.blacklisted + (stats.rated ?? 0) === 0 && !mediaOn) return "guests";
  if (stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 || mediaOn) return "match";
  if (own && unavailable > 0) return "friends";
  return "quiet";
}

/** Popular's heading by span. */
export const POPULAR_HEAD: Record<number, string> = { 1: "today", 7: "this week", 30: "this month" };
