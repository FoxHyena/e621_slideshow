"use client";

import { lazy, Suspense, type ComponentProps, type ReactNode } from "react";

/**
 * The site switch (S5) comes in its own chunk once the page is idle, like the goo's drawing code (the JS budget): the bar and the
 * sidebar keep its room from the first paint, so nothing moves when it arrives.
 */
let chunk: Promise<typeof import("./SiteSwitch")> | undefined;
const idle = () =>
  (chunk ??= new Promise<typeof import("./SiteSwitch")>((go, no) =>
    (window.requestIdleCallback ? (f: () => void) => window.requestIdleCallback(f, { timeout: 300 }) : setTimeout)(() => import("./SiteSwitch").then(go, no)),
  )).catch((e) => {
    // a failed chunk is tried again by the next mount, not kept
    chunk = undefined;
    throw e;
  });
const SiteSwitch = lazy(idle);

/** The switch's Goo Ink copy (in the goo's masked group), from the same chunk, at the same idle moment. */
const CapInk = lazy(() => idle().then((m) => ({ default: m.CapInk }), () => ({ default: (() => null) as unknown as typeof import("./SiteSwitch").CapInk })));
export const LazyCapInk = (p: ComponentProps<typeof CapInk>) => (
  <Suspense fallback={null}>
    <CapInk {...p} />
  </Suspense>
);

/** `fallback`: what stands there until the chunk arrives (the sidebar's row, which the switch replaces: no shift). */
export const LazySiteSwitch = ({ fallback = null, ...p }: ComponentProps<typeof SiteSwitch> & { fallback?: ReactNode }) => (
  <Suspense fallback={fallback}>
    <SiteSwitch {...p} />
  </Suspense>
);
