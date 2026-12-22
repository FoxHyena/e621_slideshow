/**
 * A search's words on another site (docs/inkbunny/DECISIONS.md 2026-12-21): what the site switch carries across from Search and Results. Pure.
 *
 * e621 tags and Both's box are one language (Both reads e621's own words, lib/query/mixed.ts). Inkbunny's is keywords: it gets the
 * plain words, a `_` as the space it stands for there, and nothing it can't read (a minus, `score:`, `~`, a `*`).
 */
import { ibWords, normMixed, splitMixed } from "./mixed";
import type { FeedSite } from "@/state/sources";

export function carryWords(text: string, from: FeedSite, to: FeedSite): string {
  return to === "ib" && from !== "ib" ? ibWords(splitMixed(text)) : normMixed(text);
}

/** The words that stay behind on the way to Inkbunny, as typed (`order:` too: the order chip is what carries an order). */
export function leftBehind(text: string, from: FeedSite, to: FeedSite): string[] {
  return to === "ib" && from !== "ib" ? splitMixed(text).filter((t) => t.kind !== "plain").map((t) => t.raw) : [];
}
