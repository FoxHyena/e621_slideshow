/**
 * Pictures fetched and decoded before they are shown (a comic's next pages in the viewer and the
 * reader, a comic page's tile under a finger): kept as Image objects, the last few used, so the
 * browser keeps their decoded pixels and a turned-to page is on screen in the first frame, with no
 * waiting place and no fade. A picture that fails is let go.
 */
import { mediaKind, type Post } from "@/lib/e621/types";
import { displayUrl } from "@/lib/slideshow/media";

/** Pictures held at most: two pages each way and one more ahead, with a turn's worth to spare. */
const HELD = 8;

interface Held {
  img: HTMLImageElement;
  ready: boolean;
}
const held = new Map<string, Held>();

/**
 * Fetch and decode `src` and hold it. `soon`: the next page either way (fetched first); the rest
 * ask at low priority. Asking again for one already held makes it the last used.
 */
export function warm(src: string | null | undefined, soon = false): void {
  if (!src || typeof Image === "undefined") return;
  const had = held.get(src);
  if (had) {
    held.delete(src);
    held.set(src, had);
    return;
  }
  const img = new Image();
  img.decoding = "async";
  (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = soon ? "high" : "low";
  const h: Held = { img, ready: false };
  held.set(src, h);
  img.src = src;
  img.decode().then(
    () => void (h.ready = true),
    () => held.get(src) === h && held.delete(src),
  );
  for (const k of held.keys()) {
    if (held.size <= HELD) break;
    held.delete(k);
  }
}

/** `src` has been fetched and decoded here (and is still held): it shows in the first frame. */
export const isWarm = (src: string | null | undefined): boolean => !!src && held.get(src)?.ready === true;

/**
 * What a page shows before it is turned to: its screen picture, or a video's still. Never a video's
 * file: warmed through an Image, that would download the whole video for nothing.
 */
export const pageSrc = (p: Post): string | null => (mediaKind(p) === "video" ? (p.files.sample.jpg ?? p.files.preview.jpg ?? null) : displayUrl(p, "sample"));

/** A finger on a page's tile, Play or a slide's capsule: that page's screen picture (or a video's still) starts coming. */
export const warmPage = (p: Post | null | undefined): void => void (p && warm(pageSrc(p), true));

/** A press on a tile waits this long, still, before its page starts coming: a scroll that starts on a tile moves (or is taken by the browser) sooner. */
const PRESS_MS = 120;
/** Further than this and the press is a scroll. */
const PRESS_SLOP = 8;
let press: { x: number; y: number; timer: ReturnType<typeof setTimeout>; go: () => void } | null = null;
const letGo = () => {
  if (press) clearTimeout(press.timer);
  press = null;
};
type At = { clientX: number; clientY: number };

/**
 * A tile's pointer handlers: its page starts coming once a finger has rested on it 120 ms, or as it
 * lifts from a quicker tap; never for a scroll that starts on it (it moves, or the browser takes it).
 */
export function warmOnPress(get: () => Post | null | undefined) {
  return {
    onPointerDown(e: At) {
      letGo();
      const go = () => {
        letGo();
        warmPage(get());
      };
      press = { x: e.clientX, y: e.clientY, go, timer: setTimeout(go, PRESS_MS) };
    },
    onPointerMove(e: At) {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) letGo();
    },
    onPointerUp() {
      press?.go();
    },
    onPointerCancel: letGo,
  };
}
