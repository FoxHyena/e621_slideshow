/**
 * Looks: how long one post was in front of you, and what you did with it (docs/pred-mode/GOAL.md §2 A).
 * Pure: the clock is given the time, so tests and the lab drive it.
 */
import type { Team } from "./interleave";

export type Surface = "feed" | "grid" | "viewer" | "play" | "page";
export type Media = "image" | "gif" | "video";
export type Did = "open" | "zoom" | "pause" | "back" | "skip" | "fav" | "artist" | "no";

/** One look. Short keys: up to LOOKS_MAX of them are stored. */
export interface Look {
  id: number;
  /** when it began, ms */
  at: number;
  s: Surface;
  m: Media;
  /** ms in front of you; absent where time says nothing (the grid, Play) */
  ms?: number;
  /** a video: seconds watched over its length, at most VIDEO_MAX */
  part?: number;
  did?: Did[];
  /** its place in the list */
  n?: number;
  /** what put it there: whose pick it was while two rankings are compared, a twin, a try, or none of For You's */
  by?: Source;
}
export type Source = Team | "twin" | "try";

export interface Front {
  id: number;
  s: Surface;
  m: Media;
  n?: number;
  by?: Source;
  /** a video's length, seconds */
  length?: number;
}

/** Less than this in front of you wasn't seen: a fling. */
export const FLUNG_MS = 300;
/** A still picture with no input for this long: you've put the phone down. */
export const IDLE_MS = 30_000;
export const VIDEO_MAX = 2;
/** Next pressed in Play this soon: skipped. Later, it's just moving on. */
export const SKIP_MS = 2500;
/** A grid tile wholly in view this long was seen. */
export const TILE_MS = 1000;

interface Open extends Front {
  at: number;
  ms: number;
  did: Did[];
}

/** Times one post at a time: whatever is in front, while the page is visible and nothing covers it. */
export class LookClock {
  private open: Open | null = null;
  /** counting since, or null while stopped */
  private since: number | null = null;
  private input: number;
  private visible = true;
  private covered = false;

  constructor(
    private emit: (l: Look) => void,
    now: number,
  ) {
    this.input = now;
  }

  /** What's in front now; null for nothing. The same post on the same surface carries on. */
  front(f: Front | null, now: number) {
    const o = this.open;
    if (o && f && o.id === f.id && o.s === f.s) {
      // its place, or a length that wasn't known yet
      Object.assign(o, f);
      return;
    }
    this.close(now);
    if (!f) return;
    this.open = { ...f, at: now, ms: 0, did: [] };
    this.input = now;
    this.start(now);
  }

  /** The person did something with the post in front. */
  did(what: Did, now: number, id?: number) {
    this.touched(now);
    const o = this.open;
    if (!o || (id !== undefined && id !== o.id)) return;
    if (what === "skip" && now - o.at > SKIP_MS) return;
    if (!o.did.includes(what)) o.did.push(what);
  }

  /** Any input: a scroll, a tap, a key. */
  touched(now: number) {
    this.settle(now);
    this.input = now;
    this.start(now);
  }

  setVisible(on: boolean, now: number) {
    this.settle(now);
    this.visible = on;
    if (on) this.input = now;
    this.start(now);
  }

  setCovered(on: boolean, now: number) {
    this.settle(now);
    this.covered = on;
    if (!on) this.input = now;
    this.start(now);
  }

  /** The post in front is done with (another came, or the screen went). */
  close(now: number) {
    this.settle(now);
    const o = this.open;
    this.open = null;
    this.tell(o);
  }

  /** The look so far, which may be all there is (the page is going): told again, longer, if it goes on (memory.ts keeps the last). */
  soFar(now: number) {
    this.settle(now);
    this.tell(this.open);
    this.start(now);
  }

  private tell(o: Open | null) {
    if (!o) return;
    const timed = o.s !== "play" && o.s !== "grid";
    // Play turns by itself: only what you did there says anything
    if (o.s === "play" && o.did.length === 0) return;
    if (timed && o.ms < FLUNG_MS && o.did.length === 0) return;
    const l: Look = { id: o.id, at: o.at, s: o.s, m: o.m };
    if (timed) l.ms = Math.round(o.ms);
    if (timed && o.m === "video" && o.length) l.part = Math.min(VIDEO_MAX, Math.round((o.ms / 1000 / o.length) * 100) / 100);
    if (o.did.length) l.did = [...o.did];
    if (o.n !== undefined) l.n = o.n;
    if (o.by) l.by = o.by;
    this.emit(l);
  }

  private start(now: number) {
    if (this.since === null && this.open && this.visible && !this.covered) this.since = now;
  }

  /** Add what has passed since the clock last ran, no further than a still picture's idle limit. */
  private settle(now: number) {
    const o = this.open;
    if (this.since === null) return;
    if (o) {
      const until = o.m === "video" || o.m === "gif" ? now : Math.min(now, this.input + IDLE_MS);
      o.ms += Math.max(0, until - this.since);
    }
    this.since = null;
  }
}

/** Which grid tiles were seen: wholly in view for TILE_MS. Each once; it never says how long. */
export class GridSeen {
  private since = new Map<number, number>();
  private told = new Set<number>();

  constructor(private emit: (id: number, at: number) => void) {}

  /** The tiles wholly in view now; none when the grid is gone, covered or hidden. */
  inView(ids: readonly number[], now: number) {
    for (const [id, at] of this.since) {
      if (now - at < TILE_MS || this.told.has(id)) continue;
      this.told.add(id);
      this.emit(id, at);
    }
    const next = new Map<number, number>();
    for (const id of ids) next.set(id, this.since.get(id) ?? now);
    this.since = next;
    // the grid went: a tile seen again later is seen again
    if (!ids.length) this.told.clear();
  }
}

/** From this share of your own looks up on the same surface and kind of media, a look is a long one. */
export const LONG_AT = 0.8;
export const OWN_MIN = 30;
/** Until there are OWN_MIN of yours: ms, or for a video the share watched. */
const DEFAULT_LONG: Record<"feed" | "viewer" | "page", number> = { feed: 6000, viewer: 9000, page: 9000 };
const DEFAULT_PART = 0.9;

/** A look's length on its own scale: a video by how much of it, the rest by time. Null where time says nothing. */
export const lengthOf = (l: Look): number | null => (l.ms === undefined ? null : l.m === "video" && l.part !== undefined ? l.part : l.ms);
const kindOf = (l: Look) => `${l.s}:${l.m}${l.m === "video" && l.part !== undefined ? ":part" : ""}`;

/** How long is long, per surface and media, from this person's own looks. */
export function longLimits(looks: readonly Look[]): (l: Look) => number {
  const by = new Map<string, number[]>();
  for (const l of looks) {
    const x = lengthOf(l);
    if (x === null) continue;
    const k = kindOf(l);
    const xs = by.get(k);
    if (xs) xs.push(x);
    else by.set(k, [x]);
  }
  const at = new Map<string, number>();
  for (const [k, xs] of by) {
    if (xs.length < OWN_MIN) continue;
    xs.sort((a, b) => a - b);
    at.set(k, xs[Math.min(xs.length - 1, Math.floor(xs.length * LONG_AT))]);
  }
  return (l) => at.get(kindOf(l)) ?? (l.m === "video" && l.part !== undefined ? DEFAULT_PART : DEFAULT_LONG[l.s === "viewer" || l.s === "page" ? l.s : "feed"]);
}

/** What a look says: liked it, passed on it, or nothing either way. */
export type Said = "long" | "pass" | null;
/** A pass is a short look with nothing done, in a feed where the next post was a choice. */
const PASS_AT = 0.25;
const ACTIVE: readonly Did[] = ["open", "zoom", "pause", "back", "fav", "artist"];

export function saysOf(l: Look, limit: (l: Look) => number): Said {
  if (l.did?.includes("no")) return "pass";
  if (l.did?.some((d) => ACTIVE.includes(d))) return "long";
  if (l.did?.includes("skip")) return "pass";
  const x = lengthOf(l);
  if (x === null) return null;
  // (at the limit counts: videos stop at VIDEO_MAX, so someone who replays most of them has it as their limit)
  if (x >= limit(l)) return "long";
  return l.s === "feed" && x < limit(l) * PASS_AT ? "pass" : null;
}
