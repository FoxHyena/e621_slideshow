"use client";

import { useEffect, useState } from "react";
import { ibCore } from "@/shell/lazy";
import { getIbFlags } from "@/state/ibFlags";
import { useStore } from "@/state/store";

/** The longest For You waits on the Inkbunny chunk and what the device kept (S3b). */
export const IB_SEEDS_WAIT_MS = 3000;

/**
 * True while For You should wait for what the Inkbunny favorites add to its profile (S3b, UX §17): only with Inkbunny on and a
 * member signed in, and only for what the device kept (a fresh read never holds the ranking, and none waits more than
 * `IB_SEEDS_WAIT_MS`). With Inkbunny off or signed out it is false at once and nothing of Inkbunny's is loaded. It is its own
 * file so that For You's own code names no Inkbunny module (ib-screens.test.ts, O6.9): this one touches no post.
 */
export function useIbSeedsWait(): boolean {
  const wants = useStore(getIbFlags().store, (f) => f.on && f.user !== null);
  const [done, setDone] = useState(false);
  // signed out or off: the next sign-in waits again
  const [was, setWas] = useState(wants);
  if (was !== wants) {
    setWas(wants);
    if (!wants) setDone(false);
  }
  useEffect(() => {
    if (!wants) return;
    let live = true;
    const end = () => live && setDone(true);
    const t = setTimeout(end, IB_SEEDS_WAIT_MS);
    ibCore()
      .then((m) => m.getIbSeeds().settled())
      .catch(() => {})
      .finally(end);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [wants]);
  return wants && !done;
}
