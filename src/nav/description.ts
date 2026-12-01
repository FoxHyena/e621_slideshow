/**
 * An Inkbunny description as plain text. Apart from `postLinks.ts` (first load): only the post page, the comic and the
 * viewer's Post info read one, and they are all lazy.
 */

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
