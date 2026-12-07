"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Post } from "@/lib/e621/types";

/** Reduce motion is on: a layer that fades in must appear at once, so the place can go at once with no dip. */
export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A picture's waiting place in the viewer and the slideshow (DESIGN.md "The viewer's waiting picture"; owner:
 * "B but blurred I think", "Yes, the same"): the picture's own shape, in the side's Well wearing the band until
 * the post's small file has come (e621's preview, Inkbunny's thumbnail); then that file fills it, blurred 20 and
 * cut at the shape's edge. No spinner. A post whose small file is the very file being waited for (an Inkbunny
 * post with no thumbnail) shows the Well alone.
 *
 * - `real`: the address of the picture being waited for.
 * - `failed`: it will not come, so the well stays still.
 * - `done`: it is in. The place waits `after` ms (the picture's own fade-in, so it is opaque), fades out over 240 ms
 *   and goes. A place that is `done` when drawn is never drawn.
 * - `late`: drawn only after 150 ms (in script, so a preloaded slide never fetches the small file), and then
 *   fading in over `fadeIn` ms, so the slide it covers crosses into it instead of cutting.
 * - `fill` (a slideshow style's framing, owner: "Yes, follow it"): the place fills its parent, which is already the
 *   picture's frame (Ken Burns' pose, a print, the plate) instead of the viewer's centred box. `tile` (Collage): the
 *   picture's own shape inside its tile (the tile is a size container; the place is the contain fit in it).
 * - `onShown`: called once, when the place is drawn (Prints and Reflections bring their scene up with it).
 * - `beside`: the place of a comic's page drawn beside the one on screen (src/player/Viewer.tsx `Beside`); its test
 *   ids are `viewer-beside-well` and `viewer-beside-small`, so the page's own place stays the one `viewer-well`.
 * Hidden from assistive tech: it is a picture's stand-in. Its test id (`viewer-well`) is the slide's too.
 */
export function PicturePlace({
  post,
  real,
  failed = false,
  done = false,
  after = 0,
  late = false,
  fadeIn = 0,
  fill = false,
  tile = false,
  beside = false,
  onShown,
}: {
  post: Post;
  real: string | null;
  failed?: boolean;
  done?: boolean;
  after?: number;
  late?: boolean;
  fadeIn?: number;
  fill?: boolean;
  tile?: boolean;
  beside?: boolean;
  onShown?: () => void;
}) {
  const [small, setSmall] = useState(false);
  const [shown, setShown] = useState(!late);
  const [gone, setGone] = useState(done);
  useEffect(() => {
    if (!late || done) return;
    const t = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(t);
  }, [late, done]);
  const shownCb = useRef(onShown);
  useEffect(() => {
    shownCb.current = onShown;
  });
  const visible = shown && !gone;
  useEffect(() => {
    if (visible) shownCb.current?.();
  }, [visible]);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setGone(true), after + 300);
    return () => clearTimeout(t);
  }, [done, after]);
  if (gone || !shown) return null;
  const { width, height } = post.files.original;
  const preview = post.files.preview.jpg;
  return (
    <span
      className={fill ? "viewer-well viewer-well-fill" : tile ? "viewer-well viewer-well-tile" : "viewer-well"}
      data-testid={beside ? "viewer-beside-well" : "viewer-well"}
      data-pic-wait={small || failed || done ? undefined : ""}
      data-pic-view=""
      data-done={done || undefined}
      data-late={late || undefined}
      aria-hidden
      style={{ "--r": width > 0 && height > 0 ? width / height : 1, "--place-after": `${after}ms`, "--place-in": `${fadeIn}ms` } as CSSProperties}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the small file, as is */}
      {preview && preview !== real && !failed && <img className="viewer-small" src={preview} alt="" draggable={false} onLoad={() => setSmall(true)} data-testid={beside ? "viewer-beside-small" : "viewer-small"} />}
    </span>
  );
}
