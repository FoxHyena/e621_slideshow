/**
 * Push/Back motion (DESIGN.md Motion: 150 ms cross-fade + 8 px rise). Wraps a React commit
 * in a View Transition where supported; instant otherwise, under reduced motion, and for a
 * gesture Back (the finger already did the motion).
 */
import { flushSync } from "react-dom";

/** `switch` and `roll` are the site switch's (S5): the new colours uncovered by a circle from the switch, or rising from the bar. */
export type NavDirection = "push" | "back" | "tab" | "switch" | "roll" | "none";

let token = 0;

export function runTransition(dir: NavDirection, commit: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> } };
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (dir === "none" || !doc.startViewTransition || reduce || document.visibilityState !== "visible") {
    commit();
    return;
  }
  const root = document.documentElement;
  const mine = ++token;
  root.dataset.nav = dir;
  // the site before the change: a flip shows the tab bar's new colours at once (globals.css). Two
  // transitions in one task both read the first's old site; at worst a flip then cross-fades (cosmetic)
  root.dataset.siteWas = root.dataset.site ?? "e6";
  try {
    const vt = doc.startViewTransition(() => flushSync(commit));
    // A newer transition skips this one: `ready` rejects then too, and is nobody's error.
    vt.ready.catch(() => {});
    vt.finished
      .catch(() => {})
      .finally(() => {
        // Only the latest transition clears the flag; an earlier one finishing mustn't cut it short.
        if (token === mine) {
          delete root.dataset.nav;
          delete root.dataset.siteWas;
        }
      });
  } catch {
    delete root.dataset.nav;
    delete root.dataset.siteWas;
    commit();
  }
}
