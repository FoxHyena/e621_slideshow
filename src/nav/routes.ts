/**
 * URLs ⇄ routes (UX.md §2). Pure: no window access, so every rule here is unit-tested.
 */
import { e6Id, ibKey, idFrom, idNumber, pageOf, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";
import { IB_WORKER } from "@/lib/ib/worker";
import { e6ParamsOfBoth } from "@/lib/query/mixed";

/** This build has Inkbunny (docs/inkbunny/ENGINEERING.md §3): its routes parse only then. */
const IB_BUILD = IB_WORKER !== null;

/** The sign-in sheet's name (nav.openSheet): the shell shows it over any screen. */
export const SIGN_IN_SHEET = "sign-in";
/** Inkbunny's sign-in sheet (docs/inkbunny/UX.md §2): its own name, its own site's colours. */
export const IB_SIGN_IN_SHEET = "ib-sign-in";
/** The one-time "Inkbunny is here" sheet (src/screens/IbAnnounce.tsx): named here so the shell can tell a restored entry for it from one it can show. */
export const IB_ANNOUNCE_SHEET = "ib-announce";

/** The tabs' own screens. The bar shows four: Popular (Inkbunny's most favorited) takes For You's place on stInkBunny (`barTabs`, theme.ts). */
export type Tab = "following" | "for-you" | "popular" | "artists" | "settings";
export const TABS: Tab[] = ["following", "for-you", "popular", "artists", "settings"];

export const SETTINGS_SECTIONS = ["account", "content", "sources", "slideshow", "for-you", "app"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
const ALL_SECTIONS: readonly string[] = SETTINGS_SECTIONS;

export type Screen =
  | { kind: "tab"; tab: Exclude<Tab, "settings"> }
  | { kind: "settings"; section: SettingsSection | null }
  | { kind: "tune" }
  /** `/features`: "What's inside", the app's features as a list (UX.md "Features") */
  | { kind: "features" }
  /** `site`: Inkbunny's Search opened from one of its pages, whatever side is picked (`/search?site=ib`) */
  | { kind: "search"; site?: "ib" }
  | { kind: "results"; params: string }
  | { kind: "favorites"; params: string }
  /** `params`: the chips (the same filter params as Favorites), left out when none is set */
  | { kind: "artist"; name: string; params?: string }
  /** `/post/<number>`: one post on its own page (DESIGN.md "A post on its own") */
  | { kind: "post"; id: number }
  /** `/comic/<pool number>`: a comic's own page (DESIGN.md "A post on its own", Comics, part two) */
  | { kind: "comic"; id: number }
  | { kind: "root"; params: string }
  /** `/ib-artist/<name>`: an Inkbunny artist (docs/inkbunny/ENGINEERING.md §5); names are `[\w-]+` */
  | { kind: "ibArtist"; name: string; params?: string }
  /** `/ib-post/<sub>[/<page>]`: one page of an Inkbunny submission; `page` is 0-based, the URL's 1-based */
  | { kind: "ibPost"; sub: number; page: number }
  /** `/ib-comic/<sub>`: a multi-page submission as a comic */
  | { kind: "ibComic"; sub: number }
  | { kind: "notFound"; path: string };

export interface Route {
  screen: Screen;
  /** `?play=<postId>` (or `first` from a link), the player over the screen */
  play: string | null;
  /** `?view=<postId>`, the picture viewer over the screen (DESIGN.md "A post on its own") */
  view?: string | null;
  /**
   * `?read=<pool>-<postId>`, the comic reader over the screen (DESIGN.md "Comics, part two"): over
   * the comic's page, or over the player (with `play`, the slide it was opened from).
   * An Inkbunny submission reads as `?read=ib<sub>.<page>` (see `Read`).
   */
  read?: Read | null;
}

/**
 * The comic the reader plays and the page (a post id) it is on. An Inkbunny submission is its own comic:
 * `pool` is its submission's number made negative and `page` the page's key (`idFrom`), so a negative
 * `pool` says "Inkbunny" (src/feed/comics.tsx).
 */
export interface Read {
  pool: number;
  page: number;
}

/** An Inkbunny page as a `Read` (the reader opens at it). */
export const readOfIb = (id: PostId): Read => ({ pool: -submissionOf(id), page: idNumber(id) });

/** The Inkbunny page a `Read` names, or null (an e621 read, or a number that isn't a key of that submission). */
export function idFromRead(r: Read): PostId | null {
  const id = r.pool < 0 ? idFrom(r.page) : null;
  return id !== null && siteOf(id) === "ib" && -submissionOf(id) === r.pool ? id : null;
}

/** Split a path + search into a route. `params` keep their order, minus `play`. `ib`: this build has Inkbunny. */
export function parseRoute(pathname: string, search: string, ib = IB_BUILD): Route {
  const q = new URLSearchParams(search);
  const play = q.get("play");
  const view = q.get("view");
  const readParam = q.get("read") ?? "";
  const read = /^([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(readParam);
  const readIb = ib ? IB_PARAM.exec(readParam) : null;
  q.delete("play");
  q.delete("view");
  if (read || readIb) q.delete("read");
  const rest = q.toString();
  const path = pathname.replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  const screen = parseScreen(path, parts, rest, ib);
  // the reader stands over the player or over the screen itself
  if (read) return { screen, play: play || null, read: { pool: +read[1], page: +read[2] } };
  if (readIb) return { screen, play: play || null, read: readOfIb(ibKey(+readIb[1], +readIb[2])) };
  // the player wins if a URL somehow names both
  // only what paramId reads back, and an Inkbunny post only in a build with it
  const vid = paramId(view);
  const viewed = vid !== null && (ib || siteOf(vid) === "e6");
  return !play && viewed ? { screen, play: null, view } : { screen, play: play || null };
}

/** A whole number 1 … 9,999,999,999 written plainly (no sign, no leading zero). */
const NUM = "[1-9]\\d{0,9}";
/** An Inkbunny post in `play=` / `view=`: `ib<submission>.<0-based page>`. */
const IB_PARAM = new RegExp(`^ib(${NUM})\\.(0|[1-9]\\d{0,3})$`);
const E6_PARAM = new RegExp(`^${NUM}$`);

/** Inkbunny's results (`site=ib&text=…`, ENGINEERING §5), not e621's (`tags=…`). */
export function isIbResults(params: string): boolean {
  const q = new URLSearchParams(params);
  // no text is no search: that opens Search itself
  return q.get("site") === "ib" && !!q.get("text")?.trim() && q.get("tags") === null;
}

/** Search on Both's results (`site=both&text=…`, S6): one query, both sites. */
export function isBothResults(params: string): boolean {
  const q = new URLSearchParams(params);
  return q.get("site") === "both" && !!q.get("text")?.trim() && q.get("tags") === null;
}

/** A post's `play=` / `view=` value: e621's number, or `ib<sub>.<page>`. The only writer of the form. */
export function postParam(id: PostId): string {
  return siteOf(id) === "ib" ? `ib${submissionOf(id)}.${pageOf(id)}` : String(id);
}

/** A `play=` / `view=` value back into an id, or null (`first`, a malformed value). */
export function paramId(param: string | null | undefined): PostId | null {
  if (!param) return null;
  if (E6_PARAM.test(param)) return e6Id(Number(param));
  const m = IB_PARAM.exec(param);
  return m ? ibKey(Number(m[1]), Number(m[2])) : null;
}

function parseScreen(path: string, parts: string[], params: string, ib: boolean): Screen {
  // The three `/ib-*` links parse in every build: a build without Inkbunny shows "Inkbunny isn't available
  // on this site yet" for them (UX §13, the shell), not a page that isn't there. `play=`, `view=` and search
  // results stay e621's without it.
  const s = parseIbScreen(path, parts, params);
  if (s) return s;
  switch (parts[0]) {
    case undefined:
      return { kind: "root", params };
    case "following":
    case "artists":
      return parts.length === 1 ? { kind: "tab", tab: parts[0] } : notFound(path);
    case "for-you":
      if (parts.length === 1) return { kind: "tab", tab: "for-you" };
      return parts.length === 2 && parts[1] === "tune" ? { kind: "tune" } : notFound(path);
    case "settings": {
      if (parts.length === 1) return { kind: "settings", section: null };
      const section = parts[1] as SettingsSection;
      // Sources is Inkbunny's page: in a build without Inkbunny it isn't there
      return parts.length === 2 && ALL_SECTIONS.includes(section) && (section !== "sources" || ib) ? { kind: "settings", section } : notFound(path);
    }
    case "features":
      return parts.length === 1 ? { kind: "features" } : notFound(path);
    case "popular":
      return parts.length === 1 && ib ? { kind: "tab", tab: "popular" } : notFound(path);
    case "search": {
      if (parts.length !== 1) return notFound(path);
      const e6Results = new URLSearchParams(params).get("tags") !== null;
      if (e6Results || (ib && isIbResults(params))) return { kind: "results", params };
      // a link to Search on Both: with Inkbunny it is its own Results; a build without it opens e621's half (S6)
      if (isBothResults(params)) {
        const e6 = ib ? params : e6ParamsOfBoth(params);
        // no e621 word at all: not e621's whole feed
        if (!ib && !new URLSearchParams(e6).get("tags")) return { kind: "search" };
        return { kind: "results", params: e6 };
      }
      return ib && new URLSearchParams(params).get("site") === "ib" ? { kind: "search", site: "ib" } : { kind: "search" };
    }
    case "favorites":
      return parts.length === 1 ? { kind: "favorites", params } : notFound(path);
    case "artist": {
      if (parts.length !== 2) return notFound(path);
      let name: string;
      try {
        name = decodeURIComponent(parts[1]);
      } catch {
        return notFound(path);
      }
      if (!name) return notFound(path);
      return params ? { kind: "artist", name, params } : { kind: "artist", name };
    }
    case "post":
    case "comic":
      return parts.length === 2 && /^[1-9]\d{0,9}$/.test(parts[1]) ? { kind: parts[0], id: Number(parts[1]) } : notFound(path);
    // e621's own paths, for a link with e621.net swapped for this site (next.config.ts redirects them too, but
    // the service worker answers a returning visitor from its shell first): the first write puts ours in the bar
    case "posts":
      if (parts.length === 1) return { kind: "root", params: e621Search(params) };
      return parts.length === 2 && /^[1-9]\d{0,9}$/.test(parts[1]) ? { kind: "post", id: Number(parts[1]) } : notFound(path);
    case "pools":
      return parts.length === 2 && /^[1-9]\d{0,9}$/.test(parts[1]) ? { kind: "comic", id: Number(parts[1]) } : notFound(path);
    default:
      return notFound(path);
  }
}

const notFound = (path: string): Screen => ({ kind: "notFound", path });

/** An e621 search link's query as a launch link's (`tags=…` alone; e621's `page=` and the rest don't apply here). */
function e621Search(params: string): string {
  const tags = new URLSearchParams(params).get("tags")?.trim();
  return tags ? new URLSearchParams({ tags }).toString() : "";
}

/** The `/ib-*` screens, or null for any other path. */
function parseIbScreen(path: string, parts: string[], params: string): Screen | null {
  const num = (x: string | undefined) => (x !== undefined && E6_PARAM.test(x) ? Number(x) : null);
  switch (parts[0]) {
    case "ib-artist":
      return parts.length === 2 && /^[\w-]+$/.test(parts[1])
        ? params
          ? { kind: "ibArtist", name: parts[1], params }
          : { kind: "ibArtist", name: parts[1] }
        : notFound(path);
    case "ib-post": {
      const sub = num(parts[1]);
      if (sub === null || parts.length > 3) return notFound(path);
      if (parts.length === 2) return { kind: "ibPost", sub, page: 0 };
      const page = num(parts[2]);
      return page !== null && page <= 10_000 ? { kind: "ibPost", sub, page: page - 1 } : notFound(path);
    }
    case "ib-comic": {
      const sub = num(parts[1]);
      return sub !== null && parts.length === 2 ? { kind: "ibComic", sub } : notFound(path);
    }
    default:
      return null;
  }
}

export function screenPath(s: Screen): string {
  switch (s.kind) {
    case "tab":
      return `/${s.tab}`;
    case "settings":
      return s.section ? `/settings/${s.section}` : "/settings";
    case "tune":
      return "/for-you/tune";
    case "features":
      return "/features";
    case "search":
      return s.site ? `/search?site=${s.site}` : "/search";
    case "results":
      return `/search?${s.params}`;
    case "favorites":
      return s.params ? `/favorites?${s.params}` : "/favorites";
    case "artist":
      return `/artist/${encodeURIComponent(s.name)}${s.params ? `?${s.params}` : ""}`;
    case "post":
    case "comic":
      return `/${s.kind}/${s.id}`;
    case "root":
      return s.params ? `/?${s.params}` : "/";
    case "ibArtist":
      return `/ib-artist/${s.name}${s.params ? `?${s.params}` : ""}`;
    case "ibPost":
      return s.page ? `/ib-post/${s.sub}/${s.page + 1}` : `/ib-post/${s.sub}`;
    case "ibComic":
      return `/ib-comic/${s.sub}`;
    case "notFound":
      return s.path;
  }
}

export function routeUrl(r: Route): string {
  const base = screenPath(r.screen);
  const [k, v] = r.play ? ["play", r.play] : r.view ? ["view", r.view] : [null, null];
  let q = k && v ? `${k}=${encodeURIComponent(v)}` : "";
  if (r.read) {
    const ibRead = idFromRead(r.read);
    q += `${q && "&"}read=${ibRead ? postParam(ibRead) : `${r.read.pool}-${r.read.page}`}`;
  }
  return q ? `${base}${base.includes("?") ? "&" : "?"}${q}` : base;
}

/** The tab a screen belongs to when it is that tab's root, else null (a pushed screen). */
export function tabRoot(s: Screen): Tab | null {
  if (s.kind === "tab") return s.tab;
  if (s.kind === "settings" && s.section === null) return "settings";
  return null;
}

/** Which tab button lights up: the root's own tab, or the tab a pushed screen was opened from. */
export function activeTab(s: Screen, openedFrom: Tab | null): Tab {
  return tabRoot(s) ?? (s.kind === "settings" ? "settings" : s.kind === "tune" ? "for-you" : (openedFrom ?? "following"));
}

/**
 * Where Back goes when there's no in-app entry below (a pasted URL, a reload): UX §3.
 * Returns null at a tab root (nothing above it in the app).
 */
export function parentOf(r: Route, openedFrom: Tab | null): Route | null {
  // the reader closes onto the slide it was opened from
  if (r.read) return { screen: r.screen, play: r.play };
  if (r.play || r.view) return { screen: r.screen, play: null };
  const s = r.screen;
  switch (s.kind) {
    case "tab":
      return s.tab === "following" ? null : tab("following");
    case "settings":
      return s.section ? { screen: { kind: "settings", section: null }, play: null } : tab("following");
    case "tune":
      return tab("for-you");
    // search, results, favorites, artist, post, comic, features, notFound, root
    default:
      return tab(openedFrom ?? "following");
  }
}

export function tab(t: Tab): Route {
  return { screen: t === "settings" ? { kind: "settings", section: null } : { kind: "tab", tab: t }, play: null };
}

/** A key that names "the same screen" for keeping it mounted (ignores `play`). */
export function screenKey(s: Screen): string {
  return screenPath(s);
}
