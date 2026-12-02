"use client";

import { Media } from "../Media";
import { reducedMotion } from "@/player/PicturePlace";
import { leavingOf, type StageProps } from "../Stage";

/** Full screen, honouring the Fit and Transition settings. */
export default function ClassicStage(props: StageProps) {
  const { post, playback, onReady, onError, currentReady } = props;
  const previous = leavingOf(props);
  // Reduce motion: the picture appears at once, so the waiting slide's stand-in can go at once with no dip.
  const calm = reducedMotion();
  // `m-auto` on 1:1 media centers it without clipping the left/top when it overflows.
  const layer =
    playback.fit === "original"
      ? "absolute inset-0 flex overflow-auto"
      : "absolute inset-0 flex items-center justify-center overflow-hidden";
  return (
    <div className="absolute inset-0 bg-player-black">
      {previous && previous.id !== post.id && playback.transition === "fade" && (
        // Keyed so each outgoing post mounts fully opaque, then fades out once the
        // new one is ready. Left visible, it would show around a narrower image.
        <div
          key={`prev-${previous.id}`}
          className={layer}
          style={{ opacity: currentReady ? 0 : 1, transition: calm ? "none" : "opacity 400ms ease" }}
          aria-hidden
          data-testid="previous-layer"
        >
          <Media post={previous} playback={playback} still />
        </div>
      )}
      <div className={layer}>
        <Media
          key={String(post.id)}
          post={post}
          playback={playback}
          fade={calm ? false : undefined}
          onReady={(d) => onReady(post.id, d)}
          onError={() => onError(post.id)}
        />
      </div>
    </div>
  );
}
