import type { PostId } from "@/lib/ib/ids";

/**
 * Scroll offsets per history entry, and the scroll lock for the player and sheets
 * (ENGINEERING.md §1). Offsets are kept in memory and copied to sessionStorage, so a reload (iOS
 * dropping the installed app in the background) still lands Back where the screen was.
 */

/** sessionStorage key: lives as long as the tab's history, whose entries the offsets belong to. */
export const OFFSETS_KEY = "e6ss:offsets";
/** the newest offsets kept across a reload */
const KEEP = 60;

function readOffsets(): Map<string, number> {
  try {
    const v = JSON.parse(sessionStorage.getItem(OFFSETS_KEY) ?? "[]") as unknown;
    if (Array.isArray(v)) return new Map(v.filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "number"));
  } catch {
    // none kept, or no storage
  }
  return new Map();
}
const offsets = typeof window === "undefined" ? new Map<string, number>() : readOffsets();
function keepOffsets(): void {
  try {
    sessionStorage.setItem(OFFSETS_KEY, JSON.stringify([...offsets].slice(-KEEP)));
  } catch {
    // full or blocked: offsets stay for this document
  }
}
let locked: { y: number; land: number; prev: Partial<CSSStyleDeclaration> } | null = null;

/** The document's scroll offset, or the offset it was locked at. Never 0 because of a lock. */
export function scrollY(): number {
  return locked ? locked.y : window.scrollY;
}

/** `el`: the screen's own scroller (slice 1); the document when omitted. */
export function saveOffset(key: string, el?: HTMLElement | null): void {
  // newest last, so the copy keeps the newest
  offsets.delete(key);
  offsets.set(key, el ? el.scrollTop : scrollY());
  keepOffsets();
}

/** The offset kept for `key` (0 when none): where the edge swipe shows the screen under the finger. */
export function offsetOf(key: string): number {
  return offsets.get(key) ?? 0;
}

let following: (() => void) | null = null;
/** How long a restore keeps up with a screen still filling in (a reload, a feed loading). */
const FOLLOW_MS = 3000;

export function restoreOffset(key: string, el?: HTMLElement | null): void {
  following?.();
  const y = offsets.get(key) ?? 0;
  if (el) el.scrollTop = y;
  else if (!locked) {
    window.scrollTo(0, y);
    if (window.scrollY < y - 1) followDown(y);
  }
}

/**
 * The screen is shorter than its offset (its posts are still coming, after a reload): scroll on as it
 * grows, until it gets there, the person touches the page, or FOLLOW_MS passes.
 */
function followDown(y: number): void {
  if (typeof ResizeObserver === "undefined") return;
  const again = () => {
    if (locked) return;
    window.scrollTo(0, y);
    if (window.scrollY >= y - 1) stop();
  };
  const ro = new ResizeObserver(again);
  const stops = ["touchstart", "wheel", "keydown", "pointerdown"] as const;
  const timer = setTimeout(() => stop(), FOLLOW_MS);
  const stop = () => {
    if (following !== stop) return;
    following = null;
    ro.disconnect();
    clearTimeout(timer);
    for (const t of stops) window.removeEventListener(t, stop, true);
  };
  following = stop;
  ro.observe(document.body);
  for (const t of stops) window.addEventListener(t, stop, { capture: true, passive: true });
}

/** The page's list has started over: to the top, and no place kept for `key` brings it back down. */
export function startAtTop(key: string): void {
  following?.();
  forgetOffset(key);
  if (locked) locked.land = 0;
  else window.scrollTo(0, 0);
}

export function forgetOffset(key: string): void {
  offsets.delete(key);
  keepOffsets();
}

export function isLocked(): boolean {
  return locked !== null;
}

/** Freeze the page where it is (body `position: fixed` at the current offset). */
export function lockScroll(): void {
  if (locked) return;
  const y = window.scrollY;
  const b = document.body.style;
  locked = { y, land: y, prev: { position: b.position, top: b.top, left: b.left, right: b.right } };
  b.position = "fixed";
  b.top = `-${y}px`;
  b.left = "0";
  b.right = "0";
}

export function unlockScroll(): void {
  if (!locked) return;
  const { land, prev } = locked;
  locked = null;
  Object.assign(document.body.style, prev);
  window.scrollTo(0, land);
  // (two frames: the list has read where it landed by then)
  requestAnimationFrame(() => requestAnimationFrame(() => waiting.splice(0).forEach((go) => go())));
}

const waiting: (() => void)[] = [];
/** Resolves once nothing (the player, a sheet) holds the page: a list under one is never swapped, as its place couldn't be kept. */
export const whenUnlocked = (): Promise<void> => (locked ? new Promise((go) => waiting.push(go)) : Promise.resolve());

/** While locked, change where the page lands when it unlocks (the player closing onto a post). */
export function setLockedY(y: number): void {
  if (locked) locked.land = Math.max(0, Math.round(y));
}

/** Where a screen's list would put a post in the middle of the view, by history entry. */
const revealers = new Map<string, (postId: PostId) => number | null>();

export function registerRevealer(key: string, fn: (postId: PostId) => number | null): () => void {
  revealers.set(key, fn);
  return () => {
    if (revealers.get(key) === fn) revealers.delete(key);
  };
}

/** The scroll offset that centres `postId` on the screen of entry `key`, if it's in its list. */
export function revealY(key: string, postId: PostId): number | null {
  return revealers.get(key)?.(postId) ?? null;
}
