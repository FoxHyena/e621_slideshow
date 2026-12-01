"use client";

import { lazy, Suspense, type ComponentProps } from "react";

/**
 * The site switch (S5) comes in its own chunk once the page is idle, like the goo's drawing code (the JS budget): the bar and the
 * sidebar keep its room from the first paint, so nothing moves when it arrives.
 */
const SiteSwitch = lazy(() => new Promise<typeof import("./SiteSwitch")>((go) => (window.requestIdleCallback ?? setTimeout)(() => go(import("./SiteSwitch")))));

export const LazySiteSwitch = (p: ComponentProps<typeof SiteSwitch>) => (
  <Suspense fallback={null}>
    <SiteSwitch {...p} />
  </Suspense>
);
