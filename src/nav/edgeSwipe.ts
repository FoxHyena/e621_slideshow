/**
 * Installed-app left-edge swipe → Back (UX §3, DESIGN.md Motion "Edge swipe back"). Browsers do this
 * themselves; a home-screen app (display-mode: standalone) has no browser chrome, so we do it here,
 * the way iOS does in its own apps: the screen follows the finger, the one under it shows through,
 * dimmed and a third of the way left, and letting go past a third of the width (or with a flick)
 * finishes the Back, else it springs back. The player and the viewer slide off the same way, over
 * the screen they sit on. A sheet just closes once the finger has gone far enough.
 *
 * The swipe is caught by a 20 px strip down the left edge (`.edge-strip`), above everything, with
 * `touch-action: pan-y` and its own non-passive touchmove: a sideways move is claimed from its first
 * frame, so the page can't scroll under the finger, and an up-or-down one still scrolls the page.
 * Listeners on the window would make every scroll on the page wait for script. A tap on the strip
 * goes to whatever is under it.
 *
 * The strip claims only a first finger: while another touch is down it lets touches through (a pinch
 * whose second finger lands at the edge), and a second finger ends a swipe, which springs back. So do
 * a touchcancel, a turn of the device, and a navigation that comes from somewhere else mid-swipe.
 * While a sheet is open there is no strip (globals.css), so a sheet scrolls from its left edge too;
 * passive listeners on the window still close it once a finger has come 64 from the edge.
 */

const EDGE_PX = 20;
/** A sheet (nothing to drag) closes once the finger has come this far. */
const TRIGGER_PX = 64;
/** Movement before the swipe is a swipe. */
const SLOP_PX = 6;
/** Let go past this share of the width and it goes back. */
export const COMMIT_SHARE = 0.35;
/** px/ms: a flick this fast goes back (or stays) whatever the distance. */
export const FLING = 0.5;
/** The screen under starts this share of the width to the left, like iOS. */
const PARALLAX = 0.3;
/** The screen under starts this dark (the dim's opacity). */
const DIM = 0.22;
const EASE = "cubic-bezier(.32,.72,0,1)";

export function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** What a swipe from the edge moves: a screen (and the one under it, if it's still in the page), or nothing but a trigger. */
export type EdgeTarget =
  | {
      kind: "drag";
      /** the screen (or the player) that follows the finger */
      top: HTMLElement;
      /** the screen Back lands on, hidden until now; null when it isn't in the page (after a reload) or already shows (under the player) */
      under: HTMLElement | null;
      /** the document offset `under` was left at */
      underY: number;
      /**
       * The element on show now, when `top` can be swapped for another mid-swipe (the viewer draws a fresh
       * one for each page of a comic, and a page can turn under the finger): the swipe moves that one.
       */
      follow?: () => HTMLElement | null;
    }
  | { kind: "trigger" };

export interface EdgeHost {
  /** what this swipe moves; null when there is nowhere to go back to */
  begin(): EdgeTarget | null;
  /** the motion is done: go back without a second one */
  back(): void;
}

/** Whether letting go `x` px across, moving at `v` px/ms (rightward is +), goes back. */
export function releaseGoesBack(x: number, v: number, width: number): boolean {
  if (v >= FLING) return true;
  if (v <= -FLING / 2) return false;
  return x >= width * COMMIT_SHARE;
}

/** px/ms over the last ~80 ms of samples ([time, x]). */
export function velocity(samples: readonly (readonly [number, number])[]): number {
  if (samples.length < 2) return 0;
  const [t1, x1] = samples[samples.length - 1];
  let i = samples.length - 2;
  while (i > 0 && t1 - samples[i][0] < 80) i--;
  const [t0, x0] = samples[i];
  return t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;
}

/**
 * Each element's own inline values from before any swipe touched it, kept until a cleanup puts them
 * back: a swipe cut short can't hand the styles it set to the next one as the originals.
 */
const pristine = new WeakMap<HTMLElement, Record<string, [string, string]>>();
/** The elements a drag has styled. */
type Saved = Set<HTMLElement>;
function setStyles(saved: Saved, el: HTMLElement, props: Record<string, string>, important = false): void {
  let own = pristine.get(el);
  if (!own) pristine.set(el, (own = {}));
  saved.add(el);
  for (const [k, v] of Object.entries(props)) {
    if (!(k in own)) own[k] = [el.style.getPropertyValue(k), el.style.getPropertyPriority(k)];
    el.style.setProperty(k, v, important ? "important" : "");
  }
}
function restoreStyles(saved: Saved): void {
  for (const el of saved) {
    const own = pristine.get(el);
    pristine.delete(el);
    for (const [k, [v, p]] of Object.entries(own ?? {})) {
      if (k === "display") continue; // see cleanup
      if (v) el.style.setProperty(k, v, p);
      else el.style.removeProperty(k);
    }
  }
}

/** Elements in `root` that are position: fixed (a top bar, Play): a transform above them would carry them off. */
function fixedIn(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("*")) if (getComputedStyle(el).position === "fixed") out.push(el);
  return out;
}

interface Drag {
  top: HTMLElement;
  under: HTMLElement | null;
  dim: HTMLElement;
  width: number;
  saved: Saved;
  x: number;
  /** keeps `under` shown while React re-hides it (a hidden <Activity> committing an update sets display: none again) */
  keep: MutationObserver | null;
  /** moves the swipe onto the element that replaced `top` (see EdgeTarget's `follow`) */
  swap: MutationObserver | null;
  /** the element on show now, when `top` can be replaced mid-swipe (EdgeTarget's `follow`) */
  follow?: () => HTMLElement | null;
  /** cleaned up: nothing more happens to it */
  done: boolean;
}

let settled: (() => void) | null = null;
/**
 * The shell has drawn a new screen. When it is the one Back landed on, put the dragged screens'
 * styles back, in the same frame (a layout effect), so nothing flashes between the swipe's end and
 * the new screen. A swipe whose screens a navigation from elsewhere has changed (the Back button, a
 * tab) is dropped the same way, and makes no Back of its own.
 */
export function settleEdge(): void {
  settled?.();
}

/** Returns a cleanup. Does nothing outside standalone mode. */
export function installEdgeSwipe(host: EdgeHost): () => void {
  if (!isStandalone()) return () => {};
  const strip = document.createElement("div");
  strip.className = "edge-strip";
  strip.setAttribute("aria-hidden", "true");
  document.body.appendChild(strip);

  type G = { id: number; x0: number; y0: number; mode: "wait" | "claimed" | "drag" | "trigger" | "off"; samples: [number, number][]; drag?: Drag; xs: number };
  let g: G | null = null;
  /** a finishing or springing motion: new touches wait */
  let busy = false;
  /** the drag on screen, from its first frame to its cleanup (under the finger, or finishing) */
  let live: Drag | null = null;
  let landing: (() => void) | null = null;

  const apply = (d: Drag, x: number) => {
    d.x = x;
    const p = Math.min(1, Math.max(0, x / d.width));
    d.top.style.transform = `translate3d(${x}px,0,0)`;
    if (d.under) d.under.style.transform = `translate3d(${-(1 - p) * PARALLAX * d.width}px,0,0)`;
    d.dim.style.opacity = String(DIM * (1 - p));
  };

  const cleanup = (d: Drag) => {
    if (d.done) return;
    d.done = true;
    if (live === d) live = null;
    d.keep?.disconnect();
    d.swap?.disconnect();
    restoreStyles(d.saved);
    delete d.top.dataset.edge;
    d.dim.remove();
    const u = d.under;
    // Still ours (a cancel, or Back landed somewhere else): hidden again, as <Activity> had it. When
    // Back landed on it, React has shown it and cleared the override already.
    if (u && u.style.getPropertyValue("display") === "flow-root") u.style.setProperty("display", "none", "important");
    if (u) u.scrollTop = 0;
  };

  /**
   * The element under the finger was replaced (a comic's page turned under it): the swipe carries the new
   * one from where the old one was, in the same frame, and the old one's styles go with it. Run by the
   * observer, and by settleEdge first: the shell's layout effect for the turn comes before the observer.
   */
  const retarget = (d: Drag): boolean => {
    if (d.done || d.top.isConnected || !d.follow) return false;
    const el = d.follow();
    if (!el || el === d.top) return false;
    const transition = d.top.style.transition;
    delete d.top.dataset.edge;
    d.top = el;
    setStyles(d.saved, el, { transform: "translate3d(0,0,0)", "will-change": "transform", "box-shadow": "-6px 0 24px rgba(0,0,0,.35)", transition });
    el.dataset.edge = "";
    apply(d, d.x);
    return true;
  };

  const start = (t: EdgeTarget & { kind: "drag" }): Drag => {
    // never two at once
    if (live) cleanup(live);
    const saved: Saved = new Set();
    const width = window.innerWidth;
    const { top, under, underY } = t;
    let keep: MutationObserver | null = null;
    const screen = top.classList.contains("screen");
    // The fixed things in the screen (its top bar, Play) stay where they are on the glass: once the
    // screen has a transform they'd be placed against it instead, so each is moved back by the difference.
    const fixed = screen ? fixedIn(top).map((el) => [el, el.getBoundingClientRect()] as const) : [];
    setStyles(saved, top, { transform: "translate3d(0,0,0)", "will-change": "transform", "box-shadow": "-6px 0 24px rgba(0,0,0,.35)", ...(screen ? { "z-index": "3" } : {}) });
    top.dataset.edge = "";
    for (const [el, r] of fixed) {
      const now = el.getBoundingClientRect();
      if (getComputedStyle(el).translate === "none") setStyles(saved, el, { translate: `${r.left - now.left}px ${r.top - now.top}px` });
    }
    if (under) {
      // Hidden by <Activity> (display: none !important): shown for the swipe, fixed over the window at
      // the offset it was left at, without touching the document's own scroll.
      setStyles(saved, under, { display: "flow-root" }, true);
      setStyles(saved, under, { position: "fixed", inset: "0", overflow: "hidden", "z-index": "1", transform: "none", "will-change": "transform", "pointer-events": "none" });
      under.scrollTop = underY;
      keep = new MutationObserver(() => {
        if (under.style.getPropertyValue("display") === "none") under.style.setProperty("display", "flow-root", "important");
      });
      keep.observe(under, { attributes: true, attributeFilter: ["style"] });
      const y = under.scrollTop;
      for (const el of fixedIn(under)) if (getComputedStyle(el).translate === "none") setStyles(saved, el, { translate: `0 ${y}px` });
    }
    const dim = document.createElement("div");
    dim.className = "edge-dim";
    // under the player (55) when it is the one sliding; else between the two screens
    dim.style.zIndex = screen ? "2" : "54";
    top.parentElement?.appendChild(dim);
    const d: Drag = { top, under, dim, width, saved, x: 0, keep, swap: null, done: false };
    live = d;
    const parent = top.parentElement;
    if (t.follow && parent) {
      d.follow = t.follow;
      d.swap = new MutationObserver(() => retarget(d));
      d.swap.observe(parent, { childList: true });
    }
    apply(d, 0);
    return d;
  };

  const finish = (d: Drag, back: boolean, v: number) => {
    busy = true;
    const x = d.x;
    const to = back ? d.width : 0;
    const left = Math.abs(to - x);
    // a flick carries on at its own speed; else iOS's own pace
    const ms = Math.round(Math.min(340, Math.max(160, Math.abs(v) > 0.3 ? left / Math.abs(v) : (left / d.width) * 420)));
    const tr = `transform ${ms}ms ${EASE}, opacity ${ms}ms ${EASE}`;
    setStyles(d.saved, d.top, { transition: tr });
    if (d.under) setStyles(d.saved, d.under, { transition: tr });
    d.dim.style.transition = tr;
    apply(d, to);
    setTimeout(() => {
      // dropped meanwhile: a navigation from elsewhere has moved on already
      if (d.done) return;
      d.top.style.transition = "";
      if (d.under) d.under.style.transition = "";
      if (!back) {
        cleanup(d);
        busy = false;
        return;
      }
      // Hold the finished picture until the shell has the screen under on show (settleEdge), or give up.
      const done = () => {
        if (landing !== done) return;
        landing = null;
        clearTimeout(timer);
        cleanup(d);
        busy = false;
      };
      const timer = setTimeout(done, 1500);
      landing = done;
      host.back();
    }, ms + 20);
  };

  /** Ends a gesture before its finger has let go: a drag springs back, anything else is forgotten. */
  const cancel = () => {
    const cur = g;
    g = null;
    if (cur?.mode === "drag" && cur.drag && !cur.drag.done) finish(cur.drag, false, 0);
  };
  /** Whether a drag's screens are no longer the ones on show: a navigation came from elsewhere. */
  const stale = (d: Drag) => {
    retarget(d);
    if (!d.top.isConnected || d.top.getClientRects().length === 0) return true;
    // React has shown the screen under (Back landed on it): neither our display nor <Activity>'s
    const shown = d.under?.style.getPropertyValue("display");
    return shown !== undefined && shown !== "flow-root" && shown !== "none";
  };
  const settle = () => {
    if (landing) return landing();
    const d = live;
    if (!d || !stale(d)) return;
    // at once, where it is: the screens it moved aren't the ones on show any more
    if (g?.drag === d) g.mode = "off";
    cleanup(d);
    busy = false;
  };
  settled = settle;

  const find = (e: TouchEvent) => (g ? [...e.changedTouches].find((t) => t.identifier === g!.id) : undefined);

  const down = (e: TouchEvent) => {
    const t = e.touches[0];
    g = !busy && e.touches.length === 1 && t.clientX <= EDGE_PX + 2 ? { id: t.identifier, x0: t.clientX, y0: t.clientY, mode: "wait", samples: [], xs: t.clientX } : null;
  };
  const move = (e: TouchEvent) => {
    const t = find(e);
    if (!g || !t || g.mode === "off") return;
    const dx = t.clientX - g.x0;
    const dy = t.clientY - g.y0;
    if (g.mode === "wait") {
      // the first move decides: up or down is the page's, sideways is ours from here on
      if (dx <= 0 || Math.abs(dy) > dx) {
        g.mode = "off";
        return;
      }
      g.mode = "claimed";
    }
    if (e.cancelable) e.preventDefault();
    if (g.mode === "claimed") {
      if (dx < SLOP_PX) return;
      const target = host.begin();
      if (!target) {
        g.mode = "off";
        return;
      }
      if (target.kind === "trigger") g.mode = "trigger";
      else {
        g.mode = "drag";
        g.drag = start(target);
        g.xs = t.clientX;
      }
    }
    if (g.mode === "trigger") {
      if (dx >= TRIGGER_PX) {
        g.mode = "off";
        host.back();
      }
      return;
    }
    if (g.mode === "drag" && g.drag) {
      const x = Math.max(0, t.clientX - g.xs);
      g.samples.push([e.timeStamp || performance.now(), x]);
      if (g.samples.length > 12) g.samples.shift();
      apply(g.drag, x);
    }
  };
  const up = (e: TouchEvent) => {
    const t = find(e);
    if (!g || !t) return;
    const cur = g;
    g = null;
    if (cur.mode !== "drag" || !cur.drag) return;
    const x = Math.max(0, t.clientX - cur.xs);
    const v = e.type === "touchcancel" ? 0 : velocity(cur.samples);
    finish(cur.drag, e.type !== "touchcancel" && releaseGoesBack(x, v, cur.drag.width), v);
  };
  // A tap on the strip is a tap on what's under it.
  const click = (e: MouseEvent) => {
    strip.style.pointerEvents = "none";
    const el = document.elementFromPoint(e.clientX, e.clientY);
    strip.style.pointerEvents = "";
    if (!el) return;
    const field = el.closest<HTMLElement>("input, textarea, select, [contenteditable]");
    field?.focus();
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, view: window }));
  };

  // Every touch, on the window, passive (no scroll waits on them). A finger that lands while another
  // is down ends a swipe; and while any touch is down the strip lets the next ones through to what is
  // under it, so a pinch's second finger at the edge reaches the viewer.
  let sheet: { id: number; x0: number; y0: number } | null = null;
  const anyDown = (e: TouchEvent) => {
    if (e.touches.length > 1) cancel();
    else delete strip.dataset.through; // (heals one a lost touchend left on)
    if (e.target !== strip) strip.dataset.through = "";
    // No strip (a sheet is open): a swipe from the edge still closes the sheet.
    const t = e.touches[0];
    sheet =
      !busy && e.touches.length === 1 && e.target !== strip && t.clientX <= EDGE_PX + 2 && strip.getClientRects().length === 0
        ? { id: t.identifier, x0: t.clientX, y0: t.clientY }
        : null;
  };
  const anyMove = (e: TouchEvent) => {
    const s = sheet;
    const t = s && [...e.changedTouches].find((c) => c.identifier === s.id);
    if (!s || !t) return;
    const dx = t.clientX - s.x0;
    const dy = Math.abs(t.clientY - s.y0);
    if (dx < -SLOP_PX || dy > Math.max(dx, SLOP_PX)) sheet = null;
    else if (dx >= TRIGGER_PX) {
      sheet = null;
      if (host.begin()?.kind === "trigger") host.back();
    }
  };
  const anyUp = (e: TouchEvent) => {
    if (e.type === "touchcancel") cancel();
    if (e.touches.length === 0) {
      delete strip.dataset.through;
      sheet = null;
    }
  };
  // a turn of the device: the swipe springs back rather than finish at a width that has gone
  const resize = () => {
    if (g?.drag && window.innerWidth !== g.drag.width) cancel();
  };

  const any = { capture: true, passive: true };
  window.addEventListener("touchstart", anyDown, any);
  window.addEventListener("touchmove", anyMove, any);
  window.addEventListener("touchend", anyUp, any);
  window.addEventListener("touchcancel", anyUp, any);
  window.addEventListener("resize", resize);
  strip.addEventListener("touchstart", down, { passive: true });
  strip.addEventListener("touchmove", move, { passive: false });
  strip.addEventListener("touchend", up, { passive: true });
  strip.addEventListener("touchcancel", up, { passive: true });
  strip.addEventListener("click", click);
  return () => {
    strip.remove();
    window.removeEventListener("touchstart", anyDown, any);
    window.removeEventListener("touchmove", anyMove, any);
    window.removeEventListener("touchend", anyUp, any);
    window.removeEventListener("touchcancel", anyUp, any);
    window.removeEventListener("resize", resize);
    landing?.();
    if (live) cleanup(live);
    if (settled === settle) settled = null;
  };
}
