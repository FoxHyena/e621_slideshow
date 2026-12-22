/**
 * The same page on the other site, for the site switch (docs/inkbunny/DECISIONS.md 2026-12-21, "The switch never contradicts the page"):
 * a search with its words, an artist, a post, a comic. In the Inkbunny chunk; the switch asks through `ibCore()`.
 *
 * Only what is known counts: a link e621 keeps, the same file, or your own yes. A name that merely matches is never taken for the
 * same artist (UX §17).
 */
import { getPools, searchPosts, type Credentials } from "@/lib/e621/client";
import { getArtistByName, getArtistsByUrl } from "@/lib/e621/artists";
import type { Post } from "@/lib/e621/types";
import { decodeResults, DEFAULT_FILTERS, encodeFilters, encodeResults } from "@/lib/feed/filters";
import { carryWords, leftBehind } from "@/lib/query/carry";
import { artistScreen, postScreen } from "@/nav/postLinks";
import { isBothResults, isIbResults, screenKey, type Screen } from "@/nav/routes";
import { decodeIbResults, encodeBothResults, encodeIbResults, type IbResultsView } from "@/screens/ib/params";
import type { FeedSite } from "@/state/sources";
import { artistLinkFor, saidIbNameOf, saidOtherwise } from "./artistLink";
import { lookupOnE621 } from "./bridge";
import { ibCall } from "./client";
import { cleanMd5, ibHashes } from "./hashes";
import { e6Number, siteOf, type PostId } from "./ids";
import { ibSubmission } from "./submission";
import { citedSubmissions, isCopyOf } from "./twins";

export type Crossing =
  /** the page on the other site; `note`: what it couldn't take along */
  | { kind: "to"; screen: Screen; note?: string }
  /** no version there, in words for the toast; `near`: the closest page that side has, offered and never opened by itself */
  | { kind: "none"; why: string; near?: { name: string; screen: Screen } };

export interface CrossDeps {
  creds: Credentials | null;
  signal: AbortSignal;
  /** an e621 post the app already holds, or undefined */
  loaded?: (id: number) => Post | undefined;
}

const NAME: Record<FeedSite, string> = { e6: "e621", ib: "Inkbunny", both: "Both" };

// ---- searches -------------------------------------------------------------------------------------------------

/** A search as every site can say it: its words, and the two chips all three have. `more`: e621 filters the other two don't have. */
function readSearch(params: string): { site: FeedSite; view: IbResultsView; more?: boolean; link?: boolean } {
  const site = isIbResults(params) ? "ib" : isBothResults(params) ? "both" : "e6";
  if (site !== "e6") return { site, view: decodeIbResults(params) };
  const { tags, filters, link } = decodeResults(params);
  const order = filters.order === "favcount" ? "pop" : "new";
  const kept = { ...DEFAULT_FILTERS, media: filters.media, order: filters.order === "favcount" ? filters.order : DEFAULT_FILTERS.order };
  return { site, view: { text: tags, media: filters.media, order }, more: encodeFilters(filters) !== encodeFilters(kept), link: link?.kind === "share" };
}

/** The same search on `to`. Null when no word of it means anything there. */
export function crossSearch(params: string, to: FeedSite): Crossing {
  const { site, view, more, link } = readSearch(params);
  const text = carryWords(view.text, site, to);
  if (!text) return { kind: "none", why: view.text ? `${NAME[to]} needs a plain word to search` : "No search to take along" };
  const next = { ...view, text };
  const out = to === "ib" ? encodeIbResults(next) : to === "both" ? encodeBothResults(next) : encodeResults({ tags: text, filters: { ...DEFAULT_FILTERS, media: view.media, order: view.order === "pop" ? "favcount" : "newest" }, link: null });
  // said, never dropped in silence
  const left = [...leftBehind(view.text, site, to), ...(more ? ["e621 filters"] : []), ...(link ? ["the link’s ratings"] : [])];
  return { kind: "to", screen: { kind: "results", params: out }, ...(left.length ? { note: leftNote(left) } : {}) };
}

/** "Left out: -gore, -comic and 3 more": two lines of a phone's toast. A minus that never ends a line (as "signed‑in"). */
export function leftNote(left: string[]): string {
  const say = left.map((w) => w.replace(/^-/, "\u2011"));
  return `Left out: ${say.length > 3 ? `${say.slice(0, 2).join(", ")} and ${say.length - 2} more` : say.join(", ")}`;
}

// ---- artists --------------------------------------------------------------------------------------------------

/** An Inkbunny artist's page in a link: `inkbunny.net/<name>`, not a submission or one of Inkbunny's own pages. */
const IB_ARTIST = /^(?:https?:\/\/)?(?:www\.)?inkbunny\.net\/([\w-]{1,40})\/?(?:[?#].*)?$/i;
export function ibNameIn(urls: readonly string[]): string | null {
  for (const u of urls) {
    const m = IB_ARTIST.exec(u.trim());
    if (m && !/\.php$/i.test(m[1]) && !/^[sj]$/i.test(m[1])) return m[1];
  }
  return null;
}

const words = (name: string) => name.replaceAll("_", " ");

async function crossArtist(name: string, to: "e6" | "ib", d: CrossDeps): Promise<Crossing> {
  if (to === "ib") {
    const said = saidIbNameOf(name);
    if (said) return { kind: "to", screen: artistScreen("ib", said) };
    const row = await getArtistByName(name, { signal: d.signal });
    const active = row?.urls.filter((u) => u.is_active !== false) ?? [];
    const ib = ibNameIn(active.flatMap((u) => [u.url, u.normalized_url ?? ""]));
    return ib && !saidOtherwise(ib, name) ? { kind: "to", screen: artistScreen("ib", ib) } : { kind: "none", why: `No Inkbunny page known for ${words(name)}` };
  }
  const link = await artistLinkFor(name, (pattern, opts) => getArtistsByUrl(pattern, { ...opts, lane: "user" }), { signal: d.signal, strict: true });
  if (link.kind === "match") return { kind: "to", screen: artistScreen("e6", link.name) };
  return { kind: "none", why: link.kind === "ask" ? "Answer the e621 question on this page first" : `No e621 artist known for ${name}` };
}

// ---- posts and comics ----------------------------------------------------------------------------------------

async function e6Post(id: number, d: CrossDeps): Promise<Post | null> {
  return d.loaded?.(id) ?? (await searchPosts(`id:${id}`, 1, 1, d.creds, d.signal))[0] ?? null;
}

/** The page of `sub` an e621 post's sources name (`/s/123-p2`; 0-based, 0 when the link names none), or null when none links to it. */
function citedPage(post: Post, sub: number): number | null {
  if (!citedSubmissions(post).includes(sub)) return null;
  const named = (post.sources ?? []).map((u) => new RegExp(`inkbunny\\.net/s/${sub}-p(\\d+)`, "i").exec(u)?.[1]).find(Boolean);
  return named ? Math.max(0, Number(named) - 1) : 0;
}

/** The Inkbunny submission an e621 post is a copy of, and the page: its own source link, else the same file. */
async function ibCopyOf(post: Post, d: CrossDeps): Promise<{ sub: number; page: number; pages: number } | null> {
  const md5 = cleanMd5(post.files?.meta?.md5);
  const at = (found: Post) => {
    const ib = found.ib!;
    const same = md5 === null ? -1 : (ib.pages?.findIndex((p) => ibHashes(p).includes(md5)) ?? -1);
    return { sub: ib.sub, pages: ib.pageCount, page: same >= 0 ? same : Math.min(citedPage(post, ib.sub) ?? 0, ib.pageCount - 1) };
  };
  for (const sub of citedSubmissions(post)) {
    const found = await ibSubmission(sub, { signal: d.signal });
    if (found?.ib) return at(found);
  }
  if (!md5) return null;
  // Inkbunny searches its files' MD5s when asked to look there alone
  const r = await ibCall<{ submissions?: { submission_id?: unknown }[] }>("search", { text: md5, md5: "yes", keywords: "no", title: "no", description: "no", submissions_per_page: "1" }, { signal: d.signal });
  const sub = Number(r.submissions?.[0]?.submission_id);
  const found = Number.isSafeInteger(sub) && sub > 0 ? await ibSubmission(sub, { signal: d.signal }) : null;
  return found?.ib && isCopyOf(post, found) ? at(found) : null;
}

/** The e621 copy of an Inkbunny page: the same file, else a post whose source is this page. */
async function e6CopyOf(sub: number, page: number, d: CrossDeps): Promise<PostId | null> {
  const post = await ibSubmission(sub, { signal: d.signal });
  const pg = post && (post.ib?.pages?.[page] ?? post);
  if (!pg) return null;
  if (pg.ib?.e6Id) return pg.ib.e6Id;
  const { matches, failed } = await lookupOnE621([pg], { creds: d.creds, signal: d.signal, lane: "user" });
  const same = matches.get(pg.id);
  if (same) return same.id;
  if (failed.size) throw new Error("e621 didn't answer");
  const cited = await searchPosts(`source:*inkbunny.net/s/${sub}*`, 1, 50, d.creds, d.signal);
  return cited.filter((p) => siteOf(p.id) === "e6" && citedPage(p, sub) === page).at(-1)?.id ?? null;
}

const notOn = (what: string, site: string): Crossing => ({ kind: "none", why: `No copy of this ${what} found on ${site}` });

async function crossPost(s: Extract<Screen, { kind: "post" | "comic" | "ibPost" | "ibComic" }>, d: CrossDeps): Promise<Crossing> {
  if (s.kind === "ibPost" || s.kind === "ibComic") {
    const comic = s.kind === "ibComic";
    const copy = await e6CopyOf(s.sub, comic ? 0 : s.page, d);
    if (copy === null) return notOn(comic ? "comic" : "post", "e621");
    if (comic) {
      const ids = (await e6Post(e6Number(copy), d))?.pools ?? [];
      // a pool that is a comic, not someone's collection
      const pool = ids.length ? (await getPools(ids, d.creds, "user", d.signal)).find((p) => p.category === "series") : undefined;
      if (pool) return { kind: "to", screen: { kind: "comic", id: pool.id } };
      return { kind: "to", screen: postScreen(copy), note: "No comic on e621: this is its first page" };
    }
    return { kind: "to", screen: postScreen(copy) };
  }
  const first = s.kind === "post" ? s.id : (await getPools([s.id], d.creds, "user", d.signal))[0]?.post_ids?.[0];
  const post = first ? await e6Post(first, d) : null;
  const copy = post && (await ibCopyOf(post, d));
  if (s.kind === "post") return copy ? { kind: "to", screen: { kind: "ibPost", sub: copy.sub, page: copy.page } } : notOn("post", "Inkbunny");
  return copy && copy.pages > 1 ? { kind: "to", screen: { kind: "ibComic", sub: copy.sub } } : notOn("comic", "Inkbunny");
}

// ---- there and back ------------------------------------------------------------------------------------------

/**
 * The page as each site has shown it, for as long as you go back and forth on it: the way back is the page you came from, with the
 * words Inkbunny couldn't take, and asks nobody.
 */
let trip: Partial<Record<FeedSite, { screen: Screen; note?: string }>> = {};
/** where the trip started: a third site is worked out from there, not from what was left on the second */
let origin: Screen | null = null;

/** Tests: no trip. */
export function resetCrossing(): void {
  trip = {};
  origin = null;
}

/** This page on `to`. `from` is the site it is on. Throws when a site didn't answer, or on the caller's abort. */
export async function crossTo(screen: Screen, from: FeedSite, to: FeedSite, d: CrossDeps): Promise<Crossing> {
  const here = trip[from]?.screen;
  if (!here || screenKey(here) !== screenKey(screen)) {
    trip = { [from]: { screen } };
    origin = screen;
  }
  const at = trip;
  const known = at[to];
  // an artist's link can change on the page itself (your Yes or No): only the page you started from is taken from memory
  if (known && (known.screen === origin || !("name" in known.screen))) return { kind: "to", ...known };
  const got = await cross(origin!, to, d);
  if (got.kind === "to" && trip === at) at[to] = { screen: got.screen, note: got.note };
  // no link now, so the way that led here once is no link either
  else if (trip === at && "name" in screen) resetCrossing();
  return got;
}

async function cross(s: Screen, to: FeedSite, d: CrossDeps): Promise<Crossing> {
  switch (s.kind) {
    case "root":
    case "results":
      return crossSearch(s.params, to);
    case "artist":
      return crossArtist(s.name, "ib", d);
    case "ibArtist":
      return crossArtist(s.name, "e6", d);
    case "post":
    case "comic":
    case "ibPost":
    case "ibComic":
      return crossPost(s, d);
    // Inkbunny's Search opened from one of its pages: the plain Search follows the switch, with what was typed
    case "search":
      return { kind: "to", screen: { kind: "search" } };
    case "tab":
      return { kind: "none", why: "For You is only for e621", near: { name: "Popular on Inkbunny", screen: { kind: "popular" } } };
    case "tune":
      return { kind: "none", why: "Tune is only for e621" };
    case "popular":
      return { kind: "none", why: "This Popular is only for Inkbunny" };
    default:
      return { kind: "none", why: `There's no ${NAME[to]} version of this page` };
  }
}
