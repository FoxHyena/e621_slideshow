/**
 * The picture viewer's Save (DESIGN.md "A post on its own"): on a phone the share sheet with the
 * picture file in it (Save Image is there); on a computer a download. e621's file host lets only
 * e621.net read its files, so the file comes through our own `/media/…` pass-through (next.config.ts),
 * with no credentials: e621's files are public. If that fails, nothing opens by itself (a phone
 * blocks a tab that isn't opened straight from a tap): the caller offers "Open" for the full picture.
 */
import type { Post } from "@/lib/e621/types";

const FILE = /^https:\/\/static1\.e621\.net\/data\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.(?:png|jpe?g|gif|webp|webm|mp4))$/;

/** The same-origin path for a post's full file (a picture or, since 2026-11-30, a video), or null when e621 gave none. */
export function mediaPath(post: Post): string | null {
  const m = post.files.original.url?.match(FILE);
  return m ? `/media/${m[1]}` : null;
}

/** The file's name when saved: the artist and the post number, so it's findable later. */
function fileName(post: Post, artist: string | null): string {
  const ext = post.files.meta.ext || "png";
  return `${artist ? `${artist}_` : ""}e621_${post.id}.${ext}`;
}

/** A phone or tablet: its share sheet is where Save Image lives. A computer downloads instead. */
const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

export type SaveResult = "shared" | "downloaded" | "cancelled" | "again" | "failed";

/** A fetched file, kept for a second tap: a share sheet needs a fresh tap if the fetch took long. */
let held: { id: number; file: File } | null = null;

export async function savePost(post: Post, artist: string | null): Promise<SaveResult> {
  const path = mediaPath(post);
  if (!path) return "failed";
  let file = held?.id === post.id ? held.file : null;
  if (!file) {
    try {
      const res = await fetch(path, { credentials: "omit" });
      if (!res.ok) return "failed";
      const blob = await res.blob();
      // (a host that names no type: by the file's own extension)
      const ext = post.files.meta.ext;
      file = new File([blob], fileName(post, artist), { type: blob.type || (ext === "webm" || ext === "mp4" ? `video/${ext}` : "image/png") });
    } catch {
      return "failed";
    }
  }
  if (touch() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      held = null;
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // the tap's permission ran out while the file came: keep it, and ask for one more tap
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        held = { id: post.id, file };
        return "again";
      }
      // anything else (the share sheet refused the file): another tap won't help; offer Open
      held = null;
      return "failed";
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  held = null;
  return "downloaded";
}
