import type { IbHashes, Post, PostImage, Rating } from "@/lib/e621/types";
import { ibKey } from "./ids";
import { IB_WORKER } from "./worker";

/**
 * Inkbunny's submissions as the app's posts (docs/inkbunny/PLAN.md P5). Every value Inkbunny sends is
 * a string (`rating_id: "0"`, `favorite: "t"`), so each is parsed here and nowhere else.
 */

/** One file (page) of a submission, as `api_submissions` sends it: only the fields read. */
export interface IbFileRaw {
  file_url_screen?: string | null;
  file_url_full?: string | null;
  screen_size_x?: string | null;
  screen_size_y?: string | null;
  full_size_x?: string | null;
  full_size_y?: string | null;
  mimetype?: string | null;
  submission_file_order?: string | null;
  full_file_md5?: string | null;
  initial_file_md5?: string | null;
  large_file_md5?: string | null;
  small_file_md5?: string | null;
  thumbnail_url_huge_noncustom?: string | null;
  thumb_huge_noncustom_x?: string | null;
  thumb_huge_noncustom_y?: string | null;
  thumbnail_url_large_noncustom?: string | null;
  thumb_large_noncustom_x?: string | null;
  thumb_large_noncustom_y?: string | null;
  thumbnail_url_huge?: string | null;
  thumb_huge_x?: string | null;
  thumb_huge_y?: string | null;
}

/** A submission from `api_submissions`: only the fields read. */
export interface IbSubmissionRaw {
  submission_id: string;
  username: string;
  /** the artist's user id (Watch writes with it: `artistIds.ts`) */
  user_id?: string | number | null;
  title?: string | null;
  /** "Comic", "Picture/Pinup", "Sketch" … */
  type_name?: string | null;
  create_datetime: string;
  last_file_update_datetime?: string | null;
  rating_id: string;
  favorite?: string | null;
  favorites_count?: string | null;
  hidden?: string | null;
  friends_only?: string | null;
  guest_block?: string | null;
  pagecount?: string | null;
  description?: string | null;
  keywords?: { keyword_name?: string | null }[] | null;
  files?: IbFileRaw[] | null;
  user_icon_url_medium?: string | null;
  user_icon_url_large?: string | null;
  user_icon_url_small?: string | null;
}

const RATINGS: Record<string, Rating> = { "0": "s", "1": "q", "2": "e" };

/** File types the app can show, by Inkbunny's mimetype; Flash, audio and writing become "other" (filtered as today). */
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/pjpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/**
 * A picture URL through the Worker: Inkbunny names a regional mirror (`va.`, `sf.`, `tx1.`), so only
 * the path is kept, and only one the Worker serves (`worker/src/index.ts`); anything else is null.
 */
export function ibImage(url: string | null | undefined): string | null {
  if (!url || !IB_WORKER) return null;
  const m = /^https:\/\/(?:[a-z0-9-]+\.)*ib\.metapix\.net\/((?:files|thumbnails|usericons)\/[\w./-]+)$/i.exec(url);
  if (!m || m[1].split("/").includes("..")) return null;
  return `${IB_WORKER}/img/${m[1]}`;
}

const int = (s: string | null | undefined) => {
  const n = Number.parseInt(s ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const yes = (s: string | null | undefined) => s === "t" || s === "yes" || s === "true";

/** `2026-11-29 22:51:15.375861+00` → ISO (milliseconds); null when it isn't one. */
export function isoTime(raw: string): string | null {
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?([+-]\d\d)(?::?(\d\d))?$/.exec(raw.trim());
  if (!m) return null;
  const ms = (m[3] ?? "").slice(0, 3).padEnd(3, "0");
  const d = new Date(`${m[1]}T${m[2]}.${ms}${m[4]}:${m[5] ?? "00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The four hashes Inkbunny keeps per file (PLAN P9, P10): lowercased, empty ones left out; undefined when it sent none. */
function hashesOf(file: IbFileRaw | undefined): IbHashes | undefined {
  const h = (s: string | null | undefined) => (typeof s === "string" && /^[0-9a-f]{32}$/i.test(s.trim()) ? s.trim().toLowerCase() : undefined);
  const [full, initial, large, small] = [h(file?.full_file_md5), h(file?.initial_file_md5), h(file?.large_file_md5), h(file?.small_file_md5)];
  const out: IbHashes = { ...(full ? { full } : {}), ...(initial ? { initial } : {}), ...(large ? { large } : {}), ...(small ? { small } : {}) };
  return Object.keys(out).length ? out : undefined;
}

const image = (url: string | null, w: number, h: number): PostImage => ({ width: w, height: h, jpg: url, webp: null });

/** A page of a submission as a post. `pages` is filled by `adaptSubmission` on page 0. */
function adaptPage(sub: IbSubmissionRaw, file: IbFileRaw | undefined, page: number, pageCount: number): Post {
  const id = int(sub.submission_id);
  // `guest_block` and `friends_only` say who the artist shows it to, not whether this viewer may see it: a member
  // gets a guest-blocked submission's files with `guest_block` still "t" (3996334, live). So they block only when
  // Inkbunny sent no file. `hidden` is Inkbunny's own filter for the viewer (the member's settings; a guest without Adult on gets "t"
  // from Inkbunny's defaults), so it blocks as before, and always: `adaptPage` nulls every picture URL when `why` is set.
  const given = !!(file?.file_url_full || file?.file_url_screen);
  // friends-only beats the guest block: signing in wouldn't show it
  const why = !given && yes(sub.friends_only) ? "friends" : yes(sub.hidden) ? "hidden" : !given && yes(sub.guest_block) ? "guest" : null;
  const blocked = why !== null;
  const ext = EXT[(file?.mimetype ?? "").toLowerCase()] ?? "other";
  const video = ext === "mp4" || ext === "webm";
  // A video's "screen" and "preview" URLs name files Inkbunny never made (404, seen live on 3995381): only the
  // full file plays. A picture's screen file is the smaller one the player shows.
  const screen = blocked ? null : ibImage(video ? file?.file_url_full || file?.file_url_screen : file?.file_url_screen || file?.file_url_full);
  const full = blocked ? null : ibImage(file?.file_url_full || file?.file_url_screen);
  const [sw, sh] = [int(file?.screen_size_x), int(file?.screen_size_y)];
  const [fw, fh] = [int(file?.full_size_x), int(file?.full_size_y)];
  // the screen file stands in for the original (the player's "original" and the preloader pull it, P12)
  const [w, h] = sw && sh ? [sw, sh] : [fw, fh];
  const thumb = blocked
    ? null
    : (ibImage(file?.thumbnail_url_huge_noncustom) ?? ibImage(file?.thumbnail_url_huge) ?? ibImage(file?.thumbnail_url_large_noncustom));
  const [tw, th] = file?.thumbnail_url_huge_noncustom
    ? [int(file.thumb_huge_noncustom_x), int(file.thumb_huge_noncustom_y)]
    : file?.thumbnail_url_huge
      ? [int(file.thumb_huge_x), int(file.thumb_huge_y)]
      : [int(file?.thumb_large_noncustom_x), int(file?.thumb_large_noncustom_y)];
  const created = sub.create_datetime;
  const md5 = hashesOf(file);
  const keywords = (Array.isArray(sub.keywords) ? sub.keywords : [])
    .map((k) => (typeof k?.keyword_name === "string" ? k.keyword_name.trim().toLowerCase().replace(/\s+/g, "_") : ""))
    .filter(Boolean);
  return {
    id: ibKey(id, page),
    created_at: isoTime(created) ?? created,
    rating: RATINGS[sub.rating_id] ?? "e",
    files: {
      meta: { md5: file?.full_file_md5 ?? "", ext, size: 0, duration: null, has_sample: !!screen && screen !== full },
      original: { width: w, height: h, url: screen },
      // a video's sample is a still (cards use it as the poster); a picture's is the screen file itself
      sample: video ? image(thumb, tw, th) : image(screen, w, h),
      preview: image(thumb ?? (video ? null : screen), tw || w, th || h),
    },
    stats: { score: { up: 0, down: 0, total: 0 }, fav_count: int(sub.favorites_count), is_favorited: yes(sub.favorite) },
    tags: { artist: [sub.username.toLowerCase()], general: keywords },
    uploader_name: sub.username,
    ib: {
      sub: id,
      page,
      pageCount,
      title: sub.title ?? "",
      full: { width: fw || w, height: fh || h, url: full },
      created,
      updated: sub.last_file_update_datetime ?? null,
      icon: ibImage(sub.user_icon_url_large ?? sub.user_icon_url_medium ?? sub.user_icon_url_small),
      ...(why ? { blocked: why } : {}),
      ...(sub.description ? { description: sub.description } : {}),
      ...(/^comic$/i.test((sub.type_name ?? "").trim()) ? { comic: true } : {}),
      ...(md5 ? { md5 } : {}),
    },
  };
}

/**
 * A submission as one post (its first page), carrying every page in `ib.pages` (ENGINEERING §5: the
 * feed shows one card per submission; the player steps through the pages). Null when it isn't one.
 */
export function adaptSubmission(sub: IbSubmissionRaw): Post | null {
  if (!/^[1-9]\d{0,9}$/.test(sub.submission_id) || !sub.username) return null;
  const files = [...(sub.files ?? [])].sort((a, b) => int(a.submission_file_order) - int(b.submission_file_order)).slice(0, 10_000);
  const count = Math.max(files.length, 1);
  const pages = (files.length ? files : [undefined]).map((f, i) => adaptPage(sub, f, i, count));
  const first = pages[0];
  return count > 1 ? { ...first, ib: { ...first.ib!, pages } } : first;
}
