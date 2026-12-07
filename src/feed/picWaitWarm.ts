/**
 * Pictures fetched and decoded before they are shown (a comic's next pages in the viewer and the
 * reader, a comic page's tile under a finger): kept as Image objects, the last few used, so the
 * browser keeps their decoded pixels and a turned-to page is on screen in the first frame, with no
 * waiting place and no fade. A picture that fails is let go.
 */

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
