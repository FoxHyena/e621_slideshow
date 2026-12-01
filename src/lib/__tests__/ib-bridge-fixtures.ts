import type { Post } from "@/lib/e621/types";
import { adaptSubmission, type IbFileRaw } from "@/lib/ib/adapt";
import { e6Id } from "@/lib/ib/ids";
import { file, submission } from "./ib-fixtures";

/** Synthetic hashes: 32 hex digits made from a number and a kind (no real files). */
export const hex = (n: number, kind = "f") => (kind.charCodeAt(0).toString(16).padStart(2, "0") + n.toString(16).padStart(30, "0")).slice(0, 32);

/** An Inkbunny file carrying the four hashes; `initial`, `large`, `small` default to the full one (no difference). */
export function hashedFile(n: number, over: Partial<IbFileRaw> = {}): IbFileRaw {
  const full = hex(n, "f");
  return file(n, { full_file_md5: full, initial_file_md5: full, large_file_md5: full, small_file_md5: full, ...over });
}

/** An Inkbunny post (page 0 of submission `sub`) with `pages` single-hash files; page p has hash `hex(sub * 100 + p)`. */
export function ibPost(sub: number, pages = 1, over: Partial<IbFileRaw> = {}): Post {
  const files = Array.from({ length: pages }, (_, p) => hashedFile(p, { full_file_md5: hex(sub * 100 + p), initial_file_md5: hex(sub * 100 + p), large_file_md5: hex(sub * 100 + p), small_file_md5: hex(sub * 100 + p), ...(p === 0 ? over : {}) }));
  return adaptSubmission(submission(sub, { files }))!;
}

/** An e621 post with the given md5 and tags. */
export function e6Post(id: number, md5: string, tags: Post["tags"] = { general: ["fox"] }, over: Partial<Post> = {}): Post {
  return {
    id: e6Id(id),
    created_at: "2026-11-01T00:00:00.000Z",
    rating: "s",
    files: {
      meta: { md5, ext: "png", size: 1000, duration: null, has_sample: false },
      original: { width: 800, height: 600, url: "https://static.invalid/o.png" },
      sample: { width: 800, height: 600, jpg: null, webp: null },
      preview: { width: 150, height: 112, jpg: null, webp: null },
    },
    stats: { score: { up: 1, down: 0, total: 1 }, fav_count: 1, is_favorited: false },
    tags,
    ...over,
  };
}
