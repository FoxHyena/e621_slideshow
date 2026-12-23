/**
 * Pred mode's door (docs/pred-mode/ENGINEERING.md "The lazy boundary"): the only part of it in the first load. The surfaces say
 * which post is in front and what was done with it; with the switch off nobody is listening and none of the rest is fetched.
 */
import { useEffect } from "react";
import type { Post } from "@/lib/e621/types";
import type { Did } from "@/lib/recommend/pred/looks";
import type { Kept } from "@/lib/recommend/pred/memory";
import type { Account, Pred } from "@/pred";
import type { Taste } from "@/pred/taste";
import { afterFirstPictures } from "@/shell/lazy";
import { getPrefs } from "./prefs";
import { getSession } from "./session";
import { createStore, useStore, type Store } from "./store";

/** Where a post can be in front. `auto`: the comic reader turning its own pages, which says as little as Play does. */
export type Layer = "feed" | "page" | "viewer" | "auto" | "play";
export interface InFront {
  post: Post;
  /** its place in the list */
  n?: number;
}
export interface Listener {
  changed(): void;
  /** `whole`: the post itself, for what is learned from wherever it was done (a save, a share) */
  did(what: Did, post: Pick<Post, "id">, whole?: Post): void;
}

/** What each layer has in front now, so a listener that comes late knows. `grid`: the tiles wholly in view. */
export const inFront: { [L in Layer]?: InFront } & { grid?: readonly Post[] } = {};
/** Posts whose dev mode note is open over them: that is read then, not the post. */
const noted = new Set<Post["id"]>();
export const isNoted = (id: Post["id"]) => noted.has(id);
export function useNoted(id: Post["id"], on: boolean): void {
  useEffect(() => {
    if (!on) return;
    noted.add(id);
    listener?.changed();
    return () => {
      noted.delete(id);
      listener?.changed();
    };
  }, [id, on]);
}
let listener: Listener | null = null;
/** Answers how to stop: a listener that was replaced since has nothing to stop. */
export function listen(l: Listener): () => void {
  listener = l;
  return () => {
    if (listener === l) listener = null;
  };
}

/** The post a surface has in front, for as long as it's mounted and showing. */
export function useInFront(layer: Layer, post: Post | null | undefined, n?: number): void {
  useEffect(() => {
    if (!post) return;
    const mine = { post, n };
    inFront[layer] = mine;
    listener?.changed();
    return () => {
      if (inFront[layer] !== mine) return;
      delete inFront[layer];
      listener?.changed();
    };
  }, [layer, post, n]);
}

/** The grid's: `posts` from `from` to `to` (not included) are wholly in view. */
export function useTilesInView(posts: readonly Post[], from: number, to: number): void {
  useEffect(() => {
    if (to <= from) return;
    const mine = posts.slice(from, to);
    inFront.grid = mine;
    listener?.changed();
    return () => {
      if (inFront.grid !== mine) return;
      delete inFront.grid;
      listener?.changed();
    };
  }, [posts, from, to]);
}

/** Saved or shared: it needn't be in front (a tile's menu). */
export const didKeep = (what: "save" | "share", post: Post): void => listener?.did(what, post, post);
export const did = (what: Exclude<Did, "save" | "share">, post: Pick<Post, "id"> | null | undefined): void => void (post && listener?.did(what, post));

/** `on`: the switch, for someone it can work for. `pred`: its code and what it keeps, once in. `failed`: it couldn't come. */
export interface PredState {
  on: boolean;
  pred: Pred | null;
  failed: boolean;
}
export const predStore = createStore<PredState>({ on: false, pred: null, failed: false });

const NOTHING = createStore<Kept | null>(null);
/** A part of what Pred mode has kept; `select` gets null while there is no log. */
export const useKept = <T,>(log: { store: Store<Kept> } | null | undefined, select: (k: Kept | null) => T): T => useStore((log?.store ?? NOTHING) as Store<Kept | null>, select);

/** Away from it for this long, a visit is over: the next one begins at the top, with posts you haven't seen. */
export const VISIT_MS = 30 * 60_000;

const NO_TASTE = createStore<Taste | null>(null);
/** Pred mode's own profile and fit, once there is one. */
export const useTaste = (pred: Pred | null): Taste | null => useStore(pred?.taste.store ?? NO_TASTE, (t) => t);

/** For You is waiting for it: fetch it now, not after the first pictures. */
let hurry = () => {};
export const needPred = (): void => hurry();

/** Whose Pred mode should be running, or null: the switch on, signed in to e621, and not by a share link. */
function wanted(): { key: string; account: Account } | null {
  const { user, creds, link, remember } = getSession().store.get();
  if (!getPrefs().store.get().search.pred || !creds || !user || link) return null;
  return { key: `${user.name}\n${user.id}\n${remember}\n${creds.apiKey}`, account: { name: user.name, id: user.id, creds, remember } };
}

/** Starts and stops it as the switch and the sign-in change (the Shell, once). */
export function runPred(): () => void {
  let key: string | null = null;
  let cancel = () => {};
  const check = () => {
    const w = wanted();
    if ((w?.key ?? null) === key) return;
    key = w?.key ?? null;
    cancel();
    void predStore.get().pred?.stop();
    predStore.set({ on: !!w, pred: null, failed: false });
    if (!w) return;
    let off = false;
    let asked = false;
    const start = () => {
      if (asked || off) return;
      asked = true;
      import("@/pred")
        .then((m) => m.startPred(w.account, () => !off))
        .then(
          (pred) => (off ? void pred.stop() : predStore.set({ on: true, pred, failed: false })),
          () => off || predStore.set({ on: true, pred: null, failed: true }),
        );
    };
    const stop = afterFirstPictures(start);
    hurry = start;
    cancel = () => {
      off = true;
      stop();
    };
  };
  check();
  const un = [getPrefs().store.subscribe(check), getSession().store.subscribe(check)];
  return () => {
    un.forEach((f) => f());
    cancel();
    void predStore.get().pred?.stop();
    predStore.set({ on: false, pred: null, failed: false });
  };
}
