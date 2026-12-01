"use client";

/** An Inkbunny artist's own avatar in place of the Bends mark (UX §0.3). In the Inkbunny chunk: the first load carries none of it. */
export function IbPhotoMark({ photo, seed, className, fresh, onBroken }: { photo: string; seed: string; className?: string; fresh: boolean; onBroken: () => void }) {
  return (
    <span className={`mark mark-photo ${className ?? ""}`} data-new={fresh || undefined} data-testid="avatar" data-seed={seed} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- through the Worker, no Next image optimization */}
      <img
        ref={(el) => {
          // one that failed before React could listen (a cached 404) falls back too
          if (el?.complete && el.naturalWidth === 0) onBroken();
        }}
        src={photo}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={onBroken}
      />
    </span>
  );
}
