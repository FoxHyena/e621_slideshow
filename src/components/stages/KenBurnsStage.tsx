"use client";

import { useState, type CSSProperties } from "react";
import { mediaKind } from "@/lib/e621/types";
import { kenBurns, type KenBurns } from "@/lib/slideshow/layout";
import { Media } from "../Media";
import { PicturePlace, reducedMotion } from "@/player/PicturePlace";
import { displayUrl } from "@/lib/slideshow/media";
import { leavingOf, type StageProps } from "../Stage";
import { idSeed } from "@/lib/ib/ids";

const pose = (p: KenBurns["from"]) => `translate(${p.x}%, ${p.y}%) scale(${p.scale})`;

/**
 * Full-bleed slow pan and zoom across the slide's whole duration. Videos sit
 * still: moving a moving picture just reads as camera shake.
 */
export default function KenBurnsStage(props: StageProps) {
  const { post, playback, onReady, onError, currentReady, durationMs, running } = props;
  const previous = leavingOf(props);
  const motion = mediaKind(post) !== "video";
  const kb = kenBurns(idSeed(post.id));
  // The waiting slide follows the framing: when the stand-in is drawn the layer is opaque under it, held at the pose the pan
  // starts from (the pan, and the slide's time, start with the picture); it fades out over 240 ms. A slide that was
  // preloaded draws none, and fades in over 1200 ms as ever. Reduce motion: no fade at all.
  const calm = reducedMotion();
  const [seen, setSeen] = useState(post.id);
  const [placed, setPlaced] = useState(false);
  if (seen !== post.id) {
    setSeen(post.id);
    setPlaced(false);
  }
  const vars = { "--kb-from": pose(kb.from), "--kb-to": pose(kb.to) } as CSSProperties;

  return (
    <div className="absolute inset-0 overflow-hidden bg-player-black" data-testid="kenburns-stage">
      {previous && previous.id !== post.id && (
        // Frozen where its pan ended, fading out over the new slide's start.
        <div
          key={`prev-${previous.id}`}
          className="absolute inset-0"
          style={{
            opacity: currentReady ? 0 : 1,
            transition: calm ? "none" : "opacity 1200ms ease",
            transform: mediaKind(previous) === "video" ? undefined : pose(kenBurns(idSeed(previous.id)).to),
          }}
          aria-hidden
          data-testid="previous-layer"
        >
          <Media post={previous} playback={playback} still className="h-full w-full object-cover" />
        </div>
      )}
      <div
        key={String(post.id)}
        className={`absolute inset-0 ${motion ? "kenburns" : ""}`}
        style={{
          ...vars,
          opacity: currentReady || placed ? 1 : 0,
          transition: placed || calm ? "none" : "opacity 1200ms ease",
          animationDuration: `${durationMs}ms`,
          animationPlayState: running ? "running" : "paused",
        }}
      >
        <Media
          post={post}
          playback={playback}
          fade={false}
          className="h-full w-full object-cover"
          onReady={(d) => onReady(post.id, d)}
          onError={() => onError(post.id)}
        />
        {motion && (
          // inside the panning layer, so it is the picture's own box at every moment, held at the starting pose until the pan runs
          <PicturePlace post={post} real={displayUrl(post, playback.quality)} done={currentReady} late fill fadeIn={400} onShown={() => setPlaced(true)} />
        )}
      </div>
    </div>
  );
}
