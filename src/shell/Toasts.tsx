"use client";

/**
 * The Toaster, in its own chunk (src/shell/toast.ts): the Shell mounts it once the page is idle or
 * at the first toast. DESIGN.md "Toast": one at a time, a mark, the words, at most one way back;
 * 4 s, 6 s with an action.
 */
import { useEffect } from "react";
import * as sonner from "sonner";
import { TOAST_CLASSES, TOAST_ICONS } from "./toastLook";
import { toasterMounted } from "./toast";

export default function Toasts() {
  // after the Toaster's own effect has subscribed to Sonner's toasts
  useEffect(() => toasterMounted(sonner), []);
  return (
    <sonner.Toaster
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
