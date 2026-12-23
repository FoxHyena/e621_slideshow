import type { E6Id, PostId } from "@/lib/ib/ids";

export type Rating = "s" | "q" | "e";

/** A rendition's image URLs. Both are null when e621 hides the post from this viewer. */
export interface PostImage {
  width: number;
  height: number;
  jpg: string | null;
  webp: string | null;
}

/** e621's `files` group (the posts API format since 2026-11-18). */
export interface PostFiles {
  meta: {
    md5: string;
    ext: string;
    size: number;
    /** seconds, videos only */
    duration: number | null;
    has_sample: boolean;
  };
  /** `url` is null when e621 hides the post from this viewer */
  original: { width: number; height: number; url: string | null };
  preview: PostImage;
  /** falls back to the original file when the post has no sample */
  sample: PostImage;
  /** videos only */
  video?: {
    has?: boolean;
    variants?: { mp4?: { url: string | null } };
    samples?: Record<string, { url: string | null }>;
  };
}

export interface PostStats {
  score: { up: number; down: number; total: number };
  fav_count: number;
  is_favorited: boolean;
}

export type TagCategoryName =
  | "general"
  | "artist"
  | "contributor"
  | "copyright"
  | "character"
  | "species"
  | "invalid"
  | "meta"
  | "lore";

/** A post as `/posts.json` and `/favorites.json` return it with `mode=extended`; only the fields we read. */
export interface Post {
  id: PostId;
  created_at: string;
  files: PostFiles;
  stats: PostStats;
  /** grouped by category; `mode=extended` only (the default `basic` mode sends a flat list) */
  tags: Partial<Record<TagCategoryName, string[]>>;
  rating: Rating;
  uploader_id?: number;
  uploader_name?: string;
  pools?: number[];
  sources?: string[];
  /** DText */
  description?: string;
  flags?: { deleted?: boolean; pending?: boolean; flagged?: boolean };
  /** the post this is an alternate version of, or a sequel to */
  relationships?: { parent_id?: number | null };
  /** an Inkbunny post's own fields (src/lib/ib/adapt.ts, PLAN P5); e621 posts have none */
  ib?: IbPostExtra;
  /**
   * A post in a Both feed that is on both sites: the other site's post, so one heart favorites both (S4b, owner 2026-11-30).
   * Set only by the merged feed; `id` is the other site's id, `faved`/`favs` its state there.
   */
  both?: { id: PostId; faved: boolean; favs: number };
}

/** What an Inkbunny post carries beyond the e621 shape (PLAN P5, ENGINEERING §5). */
export interface IbPostExtra {
  sub: number;
  /** 0-based page of the submission */
  page: number;
  pageCount: number;
  title: string;
  /** the full file, read only by zoom and Save (P12); `files.original` is the screen file */
  full: { width: number; height: number; url: string | null };
  /** Inkbunny's own time strings, microseconds kept (P7) */
  created: string;
  updated: string | null;
  /** the artist's avatar through the Worker */
  icon: string | null;
  /** why there's no picture: for guests only (signing in would show it), friends only, or hidden */
  blocked?: "guest" | "friends" | "hidden";
  /** BBCode, shown as plain text (never Inkbunny's parsed HTML) */
  description?: string;
  /** this page's file hashes (lowercase hex), for the e621 lookup and twin check (PLAN P9, P10); absent when Inkbunny sent none */
  md5?: IbHashes;
  /** the e621 post this page's file matched, once bridged (PLAN P10, S3): kept for S4's mixed feed, whose heart favorites both sites */
  e6Id?: E6Id;
  /** what e621 says of that post, so the heart (which does e621 on a bridged post) shows its state and count (S3a) */
  e6Stats?: { faved: boolean; favs: number; /** the e621 account that read `faved` (its username, or null signed out) */ reader?: string | null };
  /** the time the submission entered the signed-in inbox (`unread_datetime`, microseconds, UTC): what Following's New is measured by (PLAN P7) */
  inbox?: string;
  /** an inbox post whose file changed after it was posted: New again, labelled "Updated" (UX §7) */
  again?: boolean;
  /** Inkbunny types the submission as a Comic (`type_name`): its card's well says "Comic · 12 pages" */
  comic?: boolean;
  /** every page, the first post of a submission only (page 0 included, without its own `pages`) */
  pages?: Post[];
}

/** The four hashes Inkbunny keeps per file. Only the ones it sent are present. */
export interface IbHashes {
  full?: string;
  initial?: string;
  large?: string;
  small?: string;
}

/** An e621 pool: a "series" is a comic, its pages in `post_ids` order (DESIGN.md "A comic"). */
export interface Pool {
  id: number;
  name: string;
  category: "series" | "collection";
  post_ids: number[];
  updated_at?: string;
  /** e621's DText */
  description?: string;
}

export interface AutocompleteTag {
  id: number;
  name: string;
  post_count: number;
  category: number;
  antecedent_name: string | null;
}

export interface CurrentUser {
  id: number | null;
  name: string;
  blacklisted_tags?: string;
  tag_query_limit?: number;
}

/** `/users/<id>.json`; only the fields we read. */
export interface UserProfile {
  id: number;
  name: string;
  favorite_count: number;
}

/** `/tags.json` row. `category` is numeric; see TAG_CATEGORIES. */
export interface TagInfo {
  name: string;
  post_count: number;
  category: number;
}

/** Rows per /tag_implications.json page (e621's most). */
export const IMPLICATIONS_PAGE = 320;

/** `/tag_implications.json` row, the fields used. */
export interface TagImplication {
  antecedent_name: string;
  consequent_name: string;
  /** the consequent and every tag it implies in turn */
  descendant_names?: string[];
}

export const TAG_CATEGORIES: Record<number, TagCategoryName> = {
  0: "general",
  1: "artist",
  2: "contributor",
  3: "copyright",
  4: "character",
  5: "species",
  6: "invalid",
  7: "meta",
  8: "lore",
};

/**
 * e621's tag colours as the app shows them (DESIGN.md "Tag category colours"): lifted to read on the
 * app's Well, the same values as globals.css's `--color-tag-*`. (Until the drift audit, 2026-11-28,
 * these were e621's raw ones, so suggestions and the blacklist box differed from tag lists.)
 */
export const TAG_CATEGORY_COLORS: Record<TagCategoryName, string> = {
  general: "#b4c7d9",
  artist: "#f2ac08",
  contributor: "#c8c8c8",
  copyright: "#ee7bee",
  character: "#00c900",
  species: "#f3946b",
  invalid: "#ff8f8f",
  meta: "#ffffff",
  lore: "#5fdb5f",
};

export function allTags(post: Pick<Post, "tags">): string[] {
  return Object.values(post.tags).flatMap((t) => t ?? []);
}

export type MediaKind = "image" | "gif" | "video" | "other";

export function mediaKind(post: Post): MediaKind {
  const ext = post.files.meta.ext;
  if (ext === "webm" || ext === "mp4") return "video";
  if (ext === "gif") return "gif";
  if (ext === "jpg" || ext === "png" || ext === "webp") return "image";
  return "other";
}

/** A row of GET /tag_subscriptions.json (e621ng TagSubscriptionBlueprint). */
export interface TagSubscription {
  id: number;
  tag_id: number;
  tag_name: string;
  category: number;
  created_at: string;
}

/** POST /tag_subscriptions.json: the rows added, and each tag skipped with e621's reason. */
export interface SubscribeResult {
  added: TagSubscription[];
  skipped: { name: string; reason: string }[];
}

/**
 * A row of GET /saved_searches.json. The hidden "subscriptions" anchor (`is_subscription`) holds
 * the "new since last visit" marker for followed tags (e621ng SavedSearchBlueprint).
 */
export interface SavedSearchRow {
  id: number;
  name: string;
  query: string;
  is_tracked: boolean;
  is_subscription: boolean;
  /** posts above this id are new */
  last_seen_post_id: number | null;
  /** followed tags (the anchor only) */
  tag_count?: number | null;
  /** posts above the marker, capped at 100 by e621; null when e621 didn't count */
  new_count?: number | null;
}
