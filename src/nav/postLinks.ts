/**
 * Where a post leads, by its site (docs/inkbunny/ENGINEERING.md "P6 call sites": Links, Share, Route
 * writers, Display). First load, so it stays small: every screen that opens, shares or names a post
 * goes through here, and none of them decides the site itself.
 */
import type { Post } from "@/lib/e621/types";
import { e6Number, ibArtistUrl, ibPageUrl, pageOf, siteOf, submissionOf, type PostId, type Site } from "@/lib/ib/ids";
import type { Screen } from "./routes";

const E621 = "https://e621.net";

export const siteName = (site: Site) => (site === "ib" ? "Inkbunny" : "e621");

/** A post's own page in this app: `/post/<n>`, or `/ib-post/<sub>[/<page>]`. */
export function postScreen(id: PostId): Screen {
  return siteOf(id) === "ib" ? { kind: "ibPost", sub: submissionOf(id), page: pageOf(id) } : { kind: "post", id: e6Number(id) };
}

/** Whether a screen is this post's own page (its panel is this post: opening it again does nothing). */
export function isPostScreen(s: Screen, id: PostId): boolean {
  if (siteOf(id) === "ib") return s.kind === "ibPost" && s.sub === submissionOf(id) && s.page === pageOf(id);
  return s.kind === "post" && s.id === e6Number(id);
}

/** An artist's page on the post's site. */
export function artistScreen(site: Site, name: string): Screen {
  return site === "ib" ? { kind: "ibArtist", name } : { kind: "artist", name };
}

/** A search on one site: e621 tags, or Inkbunny keywords (ENGINEERING §5). */
export function resultsScreen(site: Site, q: string): Screen {
  const params = site === "ib" ? new URLSearchParams({ site: "ib", text: q }) : new URLSearchParams({ tags: q });
  return { kind: "results", params: params.toString() };
}

/** The post on its own site (Open on e621 / Open on Inkbunny). */
export function sitePostUrl(id: PostId): string {
  return siteOf(id) === "ib" ? ibPageUrl(submissionOf(id)) : `${E621}/posts/${e6Number(id)}`;
}

/**
 * A build without Inkbunny shows "Inkbunny isn't available on this site yet" for the three `/ib-*` screens
 * (UX §13): where its way out leads (Inkbunny's own page; null where the name can't be one), or `undefined`
 * for any other screen, which is shown as usual.
 */
export function ibLinkOut(s: Screen): string | null | undefined {
  if (s.kind === "ibArtist") return ibArtistUrl(s.name);
  return s.kind === "ibPost" || s.kind === "ibComic" ? ibPageUrl(s.sub) : undefined;
}

/** An artist on their own site, or null where the name can't be one (Inkbunny's are `[\w-]+`). */
export function siteArtistUrl(site: Site, name: string): string | null {
  return site === "ib" ? ibArtistUrl(name) : `${E621}/posts?tags=${encodeURIComponent(name)}`;
}

/** The app's own link to a post, for Share and Copy link: `/post/<n>`, `/ib-post/<sub>[/<page>]` (1-based). */
export function postShareUrl(origin: string, id: PostId): string {
  if (siteOf(id) === "e6") return `${origin}/post/${e6Number(id)}`;
  const page = pageOf(id);
  return `${origin}/ib-post/${submissionOf(id)}${page ? `/${page + 1}` : ""}`;
}

/** A post's name where the app shows its id: `#4512345`, or `#3812345` and its page of a multi-page one. */
export function postLabel(post: Pick<Post, "id" | "ib">): string {
  if (siteOf(post.id) === "e6") return `#${e6Number(post.id)}`;
  const n = post.ib?.pageCount ?? 1;
  return `#${submissionOf(post.id)}${n > 1 ? ` · page ${pageOf(post.id) + 1} of ${n}` : ""}`;
}

/** The same without the `#`, where e621's names read `Post 4512345` (aria-labels, sheet titles). */
export const postRef = (post: Pick<Post, "id" | "ib">): string => postLabel(post).slice(1);

/** Inkbunny's BBCode tag names: only these are markup; any other `[bracketed words]` are the artist's own text. */
const BBCODE = "b|i|u|s|url|color|size|left|center|right|quote|q|name|icon|iconname|thumb|sup|sub|img";
/** A known tag, open or close, with an optional `=value` (a space may be in it, `[color=rgb(1, 2, 3)]`; bounded, so a hostile text can't make it slow). */
const TAG = new RegExp(`\\[\\/?(?:${BBCODE})(?:=[^\\]\\n]{0,200})?\\]`, "gi");
const IMG_OPEN = /\[img(?:=[^\]\n]{0,200})?\]/iy;
const IMG_START = /\[img/gi;
const IMG_CLOSE = /\[\/img\]/gi;

/**
 * `[img]…[/img]` pairs, whole (the address too), found by scanning `s` itself (never a lower-cased copy: a letter that changes
 * length when lower-cased, as "İ" does, would shift the offsets), so many unclosed `[img]` stay linear; an unclosed one is left
 * to the tag pass.
 */
function withoutImages(s: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    IMG_START.lastIndex = at;
    const start = IMG_START.exec(s);
    if (!start) break;
    const open = start.index;
    IMG_OPEN.lastIndex = open;
    const m = IMG_OPEN.exec(s);
    if (!m) {
      out += s.slice(at, open + 4);
      at = open + 4;
      continue;
    }
    IMG_CLOSE.lastIndex = open + m[0].length;
    const close = IMG_CLOSE.exec(s);
    // no closer anywhere after: no later `[img]` has one either
    if (!close) break;
    out += s.slice(at, open);
    at = close.index + close[0].length;
  }
  return out + s.slice(at);
}

/**
 * An Inkbunny description as plain text (UX §6): its BBCode tags are dropped and what they wrapped stays,
 * so `[b]hi[/b] [url=https://x]there[/url]` reads "hi there". Nothing becomes a link or markup, and an
 * artist's own brackets (`[WIP]`, `[Part 1 of 3]`) stay. The post page and the viewer's Post info share it.
 */
export function plainDescription(raw: string | null | undefined): string {
  return withoutImages((raw ?? "").replace(/\r\n?/g, "\n"))
    .replace(TAG, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * An Inkbunny ask's failure in the words a screen shows (UX §12): an `IbError` carries its own (`kind`, `message`); anything
 * else (the code not loading, an abort that outlived its retry) is "Couldn't reach Inkbunny". `off` has no Try again.
 */
export function ibFailure(e: unknown): { message: string; off: boolean } {
  const kind = (e as { kind?: unknown } | null)?.kind;
  if (typeof kind === "string" && e instanceof Error && e.message) return { message: e.message, off: kind === "off" };
  return { message: "Couldn't reach Inkbunny", off: false };
}
