"use client";

/**
 * The Toaster, in its own chunk (src/shell/toast.ts): the Shell mounts it once the page is idle or
 * at the first toast. DESIGN.md "Toast": one at a time, a mark, the words, at most one way back;
 * 4 s, 6 s with an action.
 */
import { useEffect, useRef } from "react";
import * as sonner from "sonner";
import { TOAST_CLASSES, TOAST_ICONS } from "./toastLook";
import { toasterMounted } from "./toast";

/**
 * A toast hugs its longest line (DESIGN.md "Toast", Width). CSS leaves a box of wrapped words at its
 * full width, with empty room at the right, so the words are measured after layout and their box
 * set to the widest line.
 */
export function fitToasts(root: ParentNode) {
  for (const text of root.querySelectorAll<HTMLElement>(".toast6-text")) {
    text.style.flex = "";
    text.style.width = "";
    const box = text.getBoundingClientRect();
    if (!box.width) continue;
    let w = 0;
    for (const el of text.children) {
      const r = document.createRange();
      r.selectNodeContents(el);
      // lines past the second are clipped (line-clamp) but still have boxes: only the shown ones count
      const shown = el.getBoundingClientRect().bottom - 0.5;
      for (const q of r.getClientRects()) if (q.top < shown) w = Math.max(w, q.right - box.left);
    }
    const cs = getComputedStyle(text);
    // (a toast on its way in may be scaled: measure in its own pixels)
    const k = parseFloat(cs.width) / box.width;
    const pad = parseFloat(cs.paddingRight);
    if (w && w * k + pad < parseFloat(cs.width) - 0.5) {
      text.style.flex = "none";
      text.style.width = `${Math.ceil(w * k + pad)}px`;
    }
  }
}

export default function Toasts() {
  const ref = useRef<HTMLElement>(null);
  // after the Toaster's own effect has subscribed to Sonner's toasts
  useEffect(() => toasterMounted(sonner), []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    let live = true;
    const fit = () => {
      if (!live) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitToasts(el));
    };
    // a toast shows or its words change (our own width writes are attributes: not watched)
    const mo = new MutationObserver(fit);
    mo.observe(el, { childList: true, characterData: true, subtree: true });
    window.addEventListener("resize", fit);
    // the words' face arrives late (or a toast's first glyphs pull in another): measure again
    const fonts = document.fonts;
    fonts?.addEventListener("loadingdone", fit);
    void fonts?.ready.then(fit);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener("resize", fit);
      fonts?.removeEventListener("loadingdone", fit);
    };
  }, []);
  return (
    <sonner.Toaster
      ref={ref}
      position="bottom-center"
      theme="dark"
      duration={4000}
      visibleToasts={1}
      offset={{ bottom: "var(--toast-bottom)" }}
      mobileOffset={{ bottom: "var(--toast-bottom)" }}
      style={{ "--width": "min(600px, calc(100vw - 32px))" } as React.CSSProperties}
      icons={TOAST_ICONS}
      toastOptions={{ unstyled: true, classNames: TOAST_CLASSES }}
    />
  );
}
