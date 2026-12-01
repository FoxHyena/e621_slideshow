"use client";

import { lazy, Suspense, type ComponentProps, type ReactNode } from "react";

/**
 * The site switch (S5) comes in its own chunk once the page is idle, like the goo's drawing code (the JS budget): the bar and the
 * sidebar keep its room from the first paint, so nothing moves when it arrives.
 */
const SiteSwitch = lazy(() => new Promise<typeof import("./SiteSwitch")>((go) => (window.requestIdleCallback ? (f: () => void) => window.requestIdleCallback(f, { timeout: 300 }) : setTimeout)(() => go(import("./SiteSwitch")))));

/** `fallback`: what stands there until the chunk arrives (the sidebar's row, which the switch replaces: no shift). */
export const LazySiteSwitch = ({ fallback = null, ...p }: ComponentProps<typeof SiteSwitch> & { fallback?: ReactNode }) => (
  <Suspense fallback={fallback}>
    <SiteSwitch {...p} />
  </Suspense>
);
