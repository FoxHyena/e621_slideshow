/**
 * Search on Both (docs/inkbunny/UX.md §5, §18; owner-locked 2026-12-01): one box, two sites. Pure and tiny, so the
 * first load can use it for a share link (routes.ts) while everything else of mixed search stays in the lazy chunk.
 *
 * - A plain word goes to both sites: e621 reads it as a tag, Inkbunny as a keyword.
 * - `-word` hides on both: e621 does it in its query, the app hides Inkbunny's posts by their keywords.
 * - Words only e621 has (`score:`, `rating:`, `fav:`, `~`, anything with a colon or a `*`) narrow e621's half only.
 * - A typed `order:` is not used: the Order chip sorts both halves.
 */

export type MixedKind = "plain" | "minus" | "e6" | "order";
export interface MixedToken {
  /** as typed, `-` and all */
  raw: string;
  kind: MixedKind;
  /** without a leading `-` (a minus word's own text) */
  word: string;
}

/** The text's words, each told what it is. Empty words (`-`, `~`) are dropped. Case is kept. */
export function splitMixed(text: string): MixedToken[] {
  const out: MixedToken[] = [];
  for (const raw of text.trim().split(/\s+/)) {
    if (!raw) continue;
    const neg = raw.startsWith("-");
    const word = neg ? raw.slice(1) : raw;
    if (!word || word === "~") continue;
    let kind: MixedKind;
    if (/^order:/i.test(word)) kind = "order";
    else if (word.startsWith("~") || word.includes(":") || word.includes("*")) kind = "e6";
    else kind = neg ? "minus" : "plain";
    out.push({ raw, kind, word });
  }
  return out;
}

/** What e621 is asked: every word but `order:` (the chip decides the order), as typed. */
export const e6Words = (tokens: MixedToken[]): string => tokens.filter((t) => t.kind !== "order").map((t) => t.raw).join(" ");

/** What Inkbunny is asked: the plain words only, a `_` as the space it stands for there (stInkBunny's own field sends spaces); a minus is applied to what comes back. */
export const ibWords = (tokens: MixedToken[]): string => tokens.filter((t) => t.kind === "plain").map((t) => t.word.replaceAll("_", " ").trim()).filter(Boolean).join(" ");

/** The text in one spelling: single spaces, none at the ends. */
export const normMixed = (text: string): string => text.trim().replace(/\s+/g, " ");

/**
 * A Both link for someone who has no Inkbunny (a build without it, or it turned off): e621's half, as ordinary e621
 * Results params (the tags, the Media chip, and Most favorited as e621's favorites order).
 */
export function e6ParamsOfBoth(params: string): string {
  const q = new URLSearchParams(params);
  const out = new URLSearchParams({ tags: normMixed(e6Words(splitMixed(q.get("text") ?? ""))) });
  const m = q.get("m");
  if (m !== null && /^[igv]*$/.test(m) && m) out.set("m", m);
  if (q.get("o") === "pop") out.set("order", "favcount");
  return out.toString();
}
