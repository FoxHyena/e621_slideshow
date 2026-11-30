import type { IbHashes, Post } from "@/lib/e621/types";

/**
 * An Inkbunny file's hashes, for the e621 lookup (PLAN P10) and the twin rule (P9). Inkbunny keeps four
 * per file (full, initial, large, small); e621 may hold the initial upload or a later full file, so a
 * twin can match any of them.
 */
export const HASH_KINDS = ["full", "initial", "large", "small"] as const;
export type HashKind = (typeof HASH_KINDS)[number];

const HEX = /^[0-9a-f]{32}$/;

/** A hash usable in an `md5:` query: 32 lowercase hex digits, nothing that could add a term or a comma. */
export const cleanMd5 = (s: unknown): string | null => {
  const h = typeof s === "string" ? s.trim().toLowerCase() : "";
  return HEX.test(h) ? h : null;
};

function distinct(list: (string | null)[]): string[] {
  return [...new Set(list.filter((x): x is string => x !== null))];
}

/** The distinct hashes of the given kinds, in the order given. */
export const hashesOfKinds = (h: IbHashes | undefined, kinds: readonly HashKind[] = HASH_KINDS): string[] => distinct(kinds.map((k) => cleanMd5(h?.[k])));

/** Every distinct hash of one page's file, in the order full, initial, large, small. */
export const ibHashes = (post: Post): string[] => hashesOfKinds(post.ib?.md5);

/** The hashes of every page of a submission (the post itself when it has no `pages`). */
export function submissionHashes(post: Post): string[] {
  const pages = post.ib?.pages;
  return distinct((pages?.length ? pages : [post]).flatMap(ibHashes));
}
