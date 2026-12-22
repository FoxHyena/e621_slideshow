"use client";

import { lazy, Suspense, type ComponentProps } from "react";
import type { Goo as Art } from "./Goo";

type Props = ComponentProps<typeof Art>;
/** Its place, empty: nothing moves when the drawing comes. */
const Place = ({ size = 112, className }: Props) => <svg className={`goo${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 120 120" aria-hidden focusable="false" />;
const Drawn = lazy(() => import("./Goo").then((m) => ({ default: m.Goo }), () => ({ default: Place })));

/** Goo for the empty, end and error states. Few screens show one, so the drawing isn't in the first load (2 KB). */
export const Goo = (p: Props) => (
  <Suspense fallback={<Place {...p} />}>
    <Drawn {...p} />
  </Suspense>
);
