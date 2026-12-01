"use client";

/**
 * The video bar (DESIGN.md "A video: the viewer, the bar, the slideshow"): Play (the viewer's only),
 * the time now, a track you can drag (the slideshow timer's track with a thumb), the length, and mute.
 * In the viewer it stands under the four buttons; in the slideshow, while it is paused on a video, in
 * the progress bar's place (no Play there: gold is that screen's only play button).
 * A drag that starts on it is its own: it never closes the viewer, turns a page or changes a slide.
 */
import { Pause, Play, RefreshCw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Shift with an arrow, or an arrow on the track, moves this far (the designer's number). */
export const SEEK_STEP_SEC = 5;
/** The thumb's centre runs from this far inside one end of the track to this far inside the other. */
const INSET = 7;

/** 0:05, 12:34, 1:02:03. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Move a video by `d` seconds, inside its length. */
export function seekBy(v: HTMLVideoElement | null | undefined, d: number): void {
  if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
  v.currentTime = Math.min(v.duration, Math.max(0, v.currentTime + d));
}

/** How much of the video has loaded from where it is: the end of the buffered range it is in. */
function loadedPart(v: HTMLVideoElement): number {
  if (!Number.isFinite(v.duration) || v.duration <= 0) return 0;
  let end = 0;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5) end = Math.max(end, v.buffered.end(i));
  return Math.min(1, end / v.duration);
}

interface VideoBarProps {
  /** The video it moves (looked for until it's there: the slide's element can come a frame later). */
  find: () => HTMLVideoElement | null;
  muted: boolean;
  onMute: () => void;
  /** A drag starts or ends: the viewer clears its other controls while you drag. */
  onScrub?: (on: boolean) => void;
  /** e621's length, until the file says its own. */
  length?: number | null;
  /** The viewer's Play at the bar's left end (Try again when the video failed). */
  play?: { playing: boolean; failed: boolean; onToggle: () => void };
  testId?: string;
}

export function VideoBar({ find, muted, onMute, onScrub, length, play, testId = "video-bar" }: VideoBarProps) {
  const [t, setT] = useState(0);
  const [len, setLen] = useState(length ?? 0);
  const [loaded, setLoaded] = useState(0);
  const [dragging, setDragging] = useState(false);
  /** where the pointer is over the track (a computer), 0 to 1 */
  const [hover, setHover] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const scrub = useRef<{ id: number; wasPlaying: boolean } | null>(null);
  const finder = useRef(find);
  const scrubbed = useRef(onScrub);
  useLayoutEffect(() => {
    finder.current = find;
    scrubbed.current = onScrub;
  });

  // Follow the video: its time (every frame while it plays, so the thumb glides), length and loaded part.
  useEffect(() => {
    let look = 0;
    let tick = 0;
    let tries = 0;
    let off = () => {};
    const attach = () => {
      const v = finder.current();
      if (!v) {
        // (a slide that failed into a picture has none: stop looking after about 10 s)
        if (++tries < 600) look = requestAnimationFrame(attach);
        return;
      }
      video.current = v;
      const read = () => {
        if (!scrub.current) setT(v.currentTime);
        if (Number.isFinite(v.duration) && v.duration > 0) setLen(v.duration);
        setLoaded(loadedPart(v));
      };
      const frame = () => {
        read();
        tick = v.paused ? 0 : requestAnimationFrame(frame);
      };
      const playing = () => {
        cancelAnimationFrame(tick);
        tick = requestAnimationFrame(frame);
      };
      const events = ["timeupdate", "durationchange", "loadedmetadata", "progress", "seeked", "pause", "emptied"] as const;
      for (const e of events) v.addEventListener(e, read);
      v.addEventListener("playing", playing);
      read();
      if (!v.paused) playing();
      off = () => {
        cancelAnimationFrame(tick);
        for (const e of events) v.removeEventListener(e, read);
        v.removeEventListener("playing", playing);
      };
    };
    look = requestAnimationFrame(attach);
    return () => {
      cancelAnimationFrame(look);
      off();
      // a bar that leaves mid-drag (the slideshow plays on, the viewer closes) gives the screen back
      if (scrub.current) scrubbed.current?.(false);
    };
  }, []);

  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return 0;
    return Math.min(1, Math.max(0, (clientX - r.left - INSET) / Math.max(1, r.width - 2 * INSET)));
  };
  const seekTo = (p: number) => {
    const v = video.current;
    const d = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : len;
    if (!v || !d) return;
    v.currentTime = p * d;
    setT(p * d);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    // one finger at a time: a second one on the bar doesn't take the drag over
    if (scrub.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const v = video.current;
    // it holds still under the finger, so the frame shown is the one under the thumb
    scrub.current = { id: e.pointerId, wasPlaying: !!v && !v.paused };
    v?.pause();
    setDragging(true);
    scrubbed.current?.(true);
    seekTo(at(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrub.current?.id === e.pointerId) {
      e.stopPropagation();
      seekTo(at(e.clientX));
    } else if (e.pointerType === "mouse") setHover(at(e.clientX));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = scrub.current;
    if (s?.id !== e.pointerId) return;
    e.stopPropagation();
    scrub.current = null;
    setDragging(false);
    scrubbed.current?.(false);
    if (s.wasPlaying) void video.current?.play().catch(() => {});
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const v = video.current;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") seekBy(v, -SEEK_STEP_SEC);
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") seekBy(v, SEEK_STEP_SEC);
    else if (e.key === "Home") seekTo(0);
    else if (e.key === "End") seekTo(1);
    else return;
    // the track's own: the viewer's arrows (a comic's page) and the slideshow's (the next slide) wait
    e.preventDefault();
    e.stopPropagation();
    if (v) setT(v.currentTime);
  };

  const p = len > 0 ? Math.min(1, t / len) : 0;
  const pill = dragging ? clock(t) : hover !== null ? clock(hover * len) : null;
  const style = { "--p": p, "--l": loaded, "--hp": hover ?? 0 } as React.CSSProperties;
  return (
    <div className="vbar" data-testid={testId}>
      {play && (
        <button
          type="button"
          className="art-circle vbar-play"
          aria-label={play.failed ? "Try again" : play.playing ? "Pause" : "Play"}
          data-failed={play.failed || undefined}
          onClick={play.onToggle}
          data-testid="video-play"
        >
          {play.failed ? <RefreshCw aria-hidden /> : play.playing ? <Pause aria-hidden className="solid" /> : <Play aria-hidden className="solid" data-play="" />}
        </button>
      )}
      <span className="vbar-t" data-testid="video-time">
        {clock(t)}
      </span>
      <div
        ref={track}
        className="vbar-scrub"
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(len)}
        aria-valuenow={Math.round(t)}
        aria-valuetext={`${clock(t)} of ${clock(len)}`}
        data-drag={dragging || undefined}
        data-hover={(!dragging && hover !== null) || undefined}
        style={style}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
        data-testid="video-track"
      >
        <span className="vbar-trk" aria-hidden>
          <i className="vbar-ld" />
          <i className="vbar-pl" />
        </span>
        {hover !== null && !dragging && <span className="vbar-hv" aria-hidden />}
        <span className="vbar-th" aria-hidden />
        <span className="count-pill vbar-pill" aria-hidden data-on={pill !== null || undefined} data-testid="video-pill">
          {pill}
        </span>
      </div>
      <span className="vbar-t vbar-len" data-testid="video-length">
        {clock(len)}
      </span>
      <button type="button" className="art-circle" aria-label={muted ? "Unmute" : "Mute"} aria-pressed={!muted} onClick={onMute} data-testid="video-mute">
        {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
      </button>
    </div>
  );
}
