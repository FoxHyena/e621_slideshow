/**
 * A comic's pages as they come in (src/feed/comics.tsx `usePages`), and where a turn lands among them
 * (src/player/Viewer.tsx). Kept apart from React so the rules can be tested on their own.
 *
 * A long comic's pages are asked 100 at a time; each hundred is shown as soon as it answers, so the
 * viewer can turn before the last one is in. A page whose hundred is still on its way is "waiting": a
 * turn stops at it rather than skip it (it could be one your blacklist hides, or one e621 won't send).
 */
import type { Post } from "@/lib/e621/types";

/** A page's post: null when e621 didn't send it (deleted, or hidden from you), undefined while not known. */
export type Page = Post | null | undefined;

/**
 * The list with one batch's answer in it. `got` is the batch's posts by number; null when its ask
 * failed, which keeps what the list had (an earlier ask's pages, or "not known"). A post e621 didn't
 * send, or sent deleted, is null.
 */
export function mergeBatch(list: readonly Page[], ids: readonly number[], batch: number, size: number, got: ReadonlyMap<number, Post> | null): Page[] {
  const next = ids.length === list.length ? list.slice() : ids.map((_, i) => list[i]);
  if (!got) return next;
  const end = Math.min(ids.length, (batch + 1) * size);
  for (let i = batch * size; i < end; i++) {
    const p = got.get(ids[i]);
    next[i] = p && !p.flags?.deleted ? p : null;
  }
  return next;
}

/** Page `i` is on its way: its batch is out and no earlier ask knew it. */
export const pageWaiting = (list: readonly Page[] | null, waiting: ReadonlySet<number> | undefined, i: number, size: number): boolean =>
  !!waiting?.has(Math.floor(i / size)) && list?.[i] === undefined;

/** No page that way: the first or the last one a turn can land on. */
export const END = -1;
/** The next page that way is still on its way: the turn waits for it. */
export const WAIT = -2;

/**
 * Where a turn from `at` going `d` (+1 on, -1 back) lands among `n` pages: the first page `land`
 * says yes to, past the ones it says no to; END past either end; WAIT at one it says "wait" to.
 */
export function stepFrom(n: number, at: number, d: 1 | -1, land: (i: number) => boolean | "wait"): number {
  if (at < 0) return END;
  for (let i = at + d; i >= 0 && i < n; i += d) {
    const ok = land(i);
    if (ok === "wait") return WAIT;
    if (ok) return i;
  }
  return END;
}

/**
 * The pages to have ready around `at`: the next two each way it can turn to, and a third ahead in
 * the way the last turn went (`ahead`, 0 when none), nearest first.
 */
export function aroundOf(n: number, at: number, ahead: 1 | -1 | 0, land: (i: number) => boolean | "wait"): number[] {
  const walk = (d: 1 | -1, k: number) => {
    const got: number[] = [];
    for (let from = at; got.length < k; ) {
      const i = stepFrom(n, from, d, land);
      if (i < 0) break;
      got.push((from = i));
    }
    return got;
  };
  const on = walk(1, ahead === 1 ? 3 : 2);
  const back = walk(-1, ahead === -1 ? 3 : 2);
  const out: number[] = [];
  for (let k = 0; k < Math.max(on.length, back.length); k++) out.push(...on.slice(k, k + 1), ...back.slice(k, k + 1));
  return out;
}

/**
 * How long the rest of a turn takes once the finger lets go: the rest of the way at the finger's own
 * speed or faster (an ease-out starts at about twice its average speed), no longer than a full turn
 * (`full` ms for `span` px) and no shorter than `min`. `v` is px per ms; 0 for a key or a button.
 */
export function settleMs(rest: number, span: number, v: number, full: number, min = 140): number {
  if (span <= 0) return 0;
  const byShare = (full * Math.abs(rest)) / span;
  const bySpeed = Math.abs(v) > 0 ? (2 * Math.abs(rest)) / Math.abs(v) : Infinity;
  return Math.round(Math.max(min, Math.min(full, byShare, bySpeed)));
}

/**
 * Whether a sideways drag that let go `dx` px from where it began, moving `v` px per ms, turns the
 * page: past `far` px; or flung that way (at least `fling` px per ms, past `near` px). A finger
 * flung back toward where it began never turns.
 */
export function turnsOn(dx: number, v: number, far: number, near: number, fling: number): boolean {
  if (dx !== 0 && v !== 0 && Math.sign(v) !== Math.sign(dx) && Math.abs(v) >= fling) return false;
  if (Math.abs(dx) > far) return true;
  return Math.abs(dx) >= near && Math.abs(v) >= fling && Math.sign(v) === Math.sign(dx);
}

/** How far back a finger's way counts toward its speed as it lets go (a few moves at 60 or 120 a second). */
const SPEED_WINDOW_MS = 60;

/**
 * How fast (px per ms, signed) a finger was going sideways as it let go at `up`, from the points it
 * passed (`seen`, oldest first): over its last 60 ms. Held still that long first: 0.
 */
export function releaseSpeed(seen: readonly { x: number; t: number }[], up: { x: number; t: number }): number {
  let from: { x: number; t: number } | undefined;
  for (const p of seen) {
    if (up.t - p.t <= SPEED_WINDOW_MS) {
      from = p;
      break;
    }
  }
  if (!from) return 0;
  return (up.x - from.x) / Math.max(1, up.t - from.t);
}
