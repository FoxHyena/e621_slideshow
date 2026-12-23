"use client";

/**
 * Dev mode's door (docs/pred-mode/DEV.md): seven taps on the app's mark in Settings, and For You shows how it ranked each post. Only
 * this is in the first load; the notes themselves (src/dev) are fetched once it's on.
 */
import { createContext, lazy, Suspense, useContext, type ComponentType } from "react";
import type { Post } from "@/lib/e621/types";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { storage } from "@/lib/storage";
import { toast } from "@/shell/toast";
import { createStore, useStore } from "./store";

/** null: never found. Then on or off, by its row in For You's ⋯. */
export const devStore = createStore<boolean | null>(storage.loadDev());
export const setDev = (on: boolean | null): void => {
  devStore.set(on);
  storage.saveDev(on);
};
export const useDev = (): boolean | null => useStore(devStore, (d) => d);

const TAPS = 7;
const APART_MS = 700;
let taps = 0;
let last = 0;
/** One tap on the mark or the version; the seventh in a row finds dev mode, or puts it away. */
export function devTap(now = Date.now()): void {
  taps = now - last < APART_MS ? taps + 1 : 1;
  last = now;
  if (taps < TAPS) return;
  taps = 0;
  const on = devStore.get() === null;
  setDev(on || null);
  toast(on ? "Dev mode is on. Open For You." : "Dev mode is off");
}

/** The notes couldn't be fetched: this page is from before an update, or offline. Said once, over the list. */
const NoNotes = () => (
  <section className="dev-top" data-testid="dev-failed">
    <button type="button" className="dev-head" onClick={() => location.reload()}>
      <span className="dev-line">
        <b>Dev mode</b>
        <span className="dev-sum">Didn’t load. Tap to reload the page</span>
      </span>
    </button>
  </section>
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each part keeps its own props
const part = <K extends "DevNote" | "DevPanel">(name: K) => lazy(() => import("@/dev").then((m) => ({ default: m[name] as ComponentType<any> }), () => ({ default: (name === "DevPanel" ? NoNotes : () => null) as ComponentType<any> })));
const DevNote = part("DevNote");
const DevPanel = part("DevPanel");

/** The list For You has on show, new each time it changes: what's outside it has no notes. */
export const DevList = createContext<{ q: SlideQueue } | null>(null);

interface Slot {
  post: Post;
  as: "card" | "tile" | "info";
  list?: SlideQueue | null;
}
/** A post's note: over its picture in the feed, a badge on its tile, or all of it in Post info (`list`: it's drawn outside For You). */
export function DevSlot(p: Slot) {
  // (only what's on goes on to follow the list: with dev mode off a card has nothing to draw again for)
  return useDev() ? <SlotOn {...p} /> : null;
}
function SlotOn({ post, as, list }: Slot) {
  const here = useContext(DevList);
  const q = list ?? here?.q;
  if (!q) return null;
  return (
    <Suspense>
      <DevNote post={post} as={as} q={q} />
    </Suspense>
  );
}

/** Over For You's list: what the model believes, whatever the post. */
export function DevTop({ onRank }: { onRank: () => void }) {
  const on = useDev();
  const here = useContext(DevList);
  if (!on || !here) return null;
  return (
    <Suspense>
      <DevPanel here={here} onRank={onRank} />
    </Suspense>
  );
}
