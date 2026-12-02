"use client";

import { usePicWait } from "@/feed/picWait";

/** An Inkbunny artist's own avatar in place of the Bends mark (UX §0.3). In the Inkbunny chunk: the first load carries none of it. */
export function IbPhotoMark({ photo, seed, className, fresh, onBroken }: { photo: string; seed: string; className?: string; fresh: boolean; onBroken: () => void }) {
  // the disc wears the band while the file is on its way (DESIGN.md "A waiting picture wears the band")
  const { wait, well, img } = usePicWait(photo, undefined, onBroken);
  return (
    <span ref={well} className={`mark mark-photo ${className ?? ""}`} data-new={fresh || undefined} data-pic-wait={wait} data-testid="avatar" data-seed={seed} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- through the Worker, no Next image optimization */}
      <img
        {...img}
        ref={(el) => {
          img.ref(el);
          // one that failed before React could listen (a cached 404) falls back too
          if (el?.complete && el.naturalWidth === 0) onBroken();
        }}
        src={photo}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    </span>
  );
}
