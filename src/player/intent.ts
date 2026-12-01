import type { PostId } from "@/lib/ib/ids";

/**
 * How the next player opens (UX §5 "Player"): playing from ▶ and "Play from this post", paused from
 * a tap on a picture or a tile. Read once by the player that opens next; a reload or a link plays.
 */
let nextPaused = false;

export function openPaused(paused: boolean): void {
  nextPaused = paused;
}

export function takePaused(): boolean {
  const p = nextPaused;
  nextPaused = false;
  return p;
}

/**
 * A video opened from its card (DESIGN.md "A video: the viewer, the bar, the slideshow"): the viewer
 * carries on from the moment the card had reached, with sound as the card's mute says. The viewer
 * that opens that post reads it as it starts (a state initializer, which Strict Mode runs twice, so
 * reading doesn't spend it) and lets it go once it's up.
 */
let handed: { id: PostId; time: number; muted: boolean; at: number } | null = null;
/** A hand-off no viewer took this soon after its tap is stale (a later link or tile starts afresh). */
const HAND_MS = 5000;

export function handVideo(id: PostId, time: number, muted: boolean): void {
  handed = { id, time, muted, at: Date.now() };
}

export function videoHanded(id: PostId): { time: number; muted: boolean } | null {
  return handed && handed.id === id && Date.now() - handed.at < HAND_MS ? { time: handed.time, muted: handed.muted } : null;
}

export function dropVideoHand(id: PostId): void {
  if (handed?.id === id) handed = null;
}
