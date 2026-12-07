/**
 * Focus on navigation (UX §9.2): a push moves focus to the new screen's heading; Back
 * returns it to whatever opened the screen, or to the heading if that's gone.
 */
import { useEffect, useRef, type RefObject } from "react";
import type { Nav } from "./history";
import { navMotionDone } from "./transition";

const openers = new Map<string, Element>();

/** Remember the focused element for every entry we push, before the old screen hides. */
export function trackOpeners(nav: Nav): () => void {
  return nav.store.subscribe(() => {
    const next = nav.store.get();
    if (next.cause === "push") {
      const el = document.activeElement;
      if (el && el !== document.body) openers.set(next.stack[next.index].key, el);
    }
    for (const k of openers.keys()) if (!next.stack.some((e) => e.key === k)) openers.delete(k);
  });
}

function heading(screen: HTMLElement | null): HTMLElement | null {
  return screen?.querySelector<HTMLElement>("h1[tabindex='-1']") ?? null;
}

/** After a push: focus the new screen's heading. */
export function focusScreen(screen: HTMLElement | null): void {
  // The screen put focus somewhere itself (Search's field, autofocused to raise the keyboard).
  if (screen?.contains(document.activeElement)) return;
  const h = heading(screen);
  if (h || !screen) return h?.focus({ preventScroll: true });
  // A screen whose code is still loading (lazy): focus its heading when it lands, unless the
  // user has moved focus meanwhile.
  const before = document.activeElement;
  const mo = new MutationObserver(() => {
    const h = heading(screen);
    if (!h) return;
    stop();
    if (document.activeElement === before || document.activeElement === document.body) h.focus({ preventScroll: true });
  });
  const t = setTimeout(() => stop(), 5000);
  const stop = () => {
    mo.disconnect();
    clearTimeout(t);
  };
  mo.observe(screen, { childList: true, subtree: true });
}

/** After a Back from `leftKey`: restore its opener, else the heading of the screen now shown. */
export function restoreFocus(leftKey: string, screen: HTMLElement | null): void {
  // Kept (not deleted): Forward then Back again restores the same opener.
  const el = openers.get(leftKey);
  if (el instanceof HTMLElement && el.isConnected && screen?.contains(el)) el.focus({ preventScroll: true });
  else focusScreen(screen);
}

/**
 * A field that wants focus as its screen opens (Search's, to raise the keyboard): at once when nothing
 * is moving, so it still counts as part of the tap; after a push's slide otherwise, so iOS doesn't pan
 * the page to where the field stood mid-slide (the strip of nothing under the app, owner 2026-12-07).
 * Once, as the screen opens (as `autoFocus` on mount was): a screen hidden in <Activity> runs its
 * effects again when it is shown, and a Back onto it leaves focus to the shell (restoreFocus).
 */
export function useNavAutofocus(ref: RefObject<HTMLElement | null>, on: boolean | undefined): void {
  // kept while <Activity> hides the screen, as its state is
  const done = useRef(false);
  useEffect(() => {
    if (!on || done.current) return;
    const go = () => {
      const el = ref.current;
      if (!el?.isConnected) return;
      done.current = true;
      if (document.activeElement !== el) el.focus({ preventScroll: true });
    };
    const moving = navMotionDone();
    if (!moving) return go();
    let live = true;
    void moving.then(() => live && go());
    return () => {
      live = false;
    };
  }, [on, ref]);
}
