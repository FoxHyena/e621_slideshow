"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { Post } from "@/lib/e621/types";

/**
 * A picture's waiting place in the viewer and the slideshow (DESIGN.md "The viewer's waiting picture"; owner:
 * "B but blurred I think", "Yes, the same"): the picture's own shape, in the side's Well wearing the band until
 * the post's small file has come (e621's preview, Inkbunny's thumbnail); then that file fills it, blurred 20 and
 * cut at the shape's edge. No spinner: the real picture comes in over (the viewer) or this fades away (the slide).
 * `failed`: the picture will not come, so the well stays still. `done`: the picture is in, so this goes (a place
 * that is `done` when drawn is never drawn). `fade`: it fades out over 240 ms as it goes (the slide; the viewer's
 * real picture comes in over it instead). `late`: it is drawn only after 150 ms, so a picture that was nearly there
 * (a preloaded slide) never shows it.
 */
export function PicturePlace({ post, failed = false, done = false, fade = false, late = false }: { post: Post; failed?: boolean; done?: boolean; fade?: boolean; late?: boolean }) {
  const [small, setSmall] = useState(false);
  const [gone, setGone] = useState(done);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setGone(true), 300);
    return () => clearTimeout(t);
  }, [done]);
  if (gone) return null;
  const { width, height } = post.files.original;
  const preview = post.files.preview.jpg;
  return (
    <span
      className="viewer-well"
      data-testid="viewer-well"
      data-pic-wait={small || failed || done ? undefined : ""}
      data-pic-view=""
      data-done={done || undefined}
      data-fade={fade || undefined}
      data-late={late || undefined}
      style={{ "--r": width > 0 && height > 0 ? width / height : 1 } as CSSProperties}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the small file, as is */}
      {preview && !failed && <img className="viewer-small" src={preview} alt="" draggable={false} onLoad={() => setSmall(true)} data-testid="viewer-small" />}
    </span>
  );
}
