/**
 * What the first load knows about Inkbunny without its chunk (docs/inkbunny/ENGINEERING.md §2): the
 * heart buttons, the gates and the theme read it. Built synchronously on first use from the Sources
 * switch (prefs) and a kept sign-in's name (`ib-creds`), so a cold load knows "signed in" before its
 * first paint; afterwards the Inkbunny session store (src/state/ib.ts, in the chunk) writes it.
 *
 * It is also the sink every Inkbunny `<img>` / `<video>` reports to (§4): three failures in a row and
 * the chunk is told, so it can pause paging and find out why.
 */
import { siteOf, type PostId } from "@/lib/ib/ids";
import { IB_WORKER } from "@/lib/ib/worker";
import { storage } from "@/lib/storage";
import { getPrefs } from "./prefs";
import { createStore, type Store } from "./store";

export interface IbFlags {
  /** Inkbunny shows: this build has it and the Sources switch is on */
  on: boolean;
  /** A member sign-in is held (on or off: "Signed in as x · Sign out" shows either way, UX §1) */
  user: string | null;
  /** The heart works ("ok"), or every heart opens the post on Inkbunny ("open": Reading only, UX §2) */
  hearts: "ok" | "open";
}

/** Failures in a row before the chunk is told (§4). */
export const PICTURE_TROUBLE = 3;

interface Flags {
  store: Store<IbFlags>;
  /** The session store's word: signed in as `user`, or signed out (null). */
  setUser(user: string | null): void;
  setHearts(hearts: IbFlags["hearts"]): void;
  /** A sign-in finished: the account and whether hearts work, together; then the listeners hear how it ended (S2c). */
  signedIn(user: string, hearts: IbFlags["hearts"]): void;
  /** Told after each sign-in how it ended; returns the unsubscribe. */
  onSignIn(fn: (hearts: IbFlags["hearts"]) => void): () => void;
  /** An Inkbunny picture loaded (true) or failed (false). */
  picture(ok: boolean): void;
  /** Called once per run of PICTURE_TROUBLE failures. Returns the unsubscribe. */
  onPictureTrouble(fn: () => void): () => void;
}

function createFlags(): Flags {
  const prefs = getPrefs().store;
  const kept = storage.loadIbCreds();
  // a kept sign-in with no website session is Reading only (UX §1): hearts open Inkbunny until a sign-in gets one
  const store = createStore<IbFlags>({ on: IB_WORKER !== null && prefs.get().ib.on, user: kept?.username ?? null, hearts: kept && !kept.session ? "open" : "ok" });
  // the Sources switch
  prefs.subscribe(() => {
    const on = IB_WORKER !== null && prefs.get().ib.on;
    if (on !== store.get().on) store.set((f) => ({ ...f, on }));
  });
  let failed = 0;
  const trouble = new Set<() => void>();
  const signIns = new Set<(hearts: IbFlags["hearts"]) => void>();
  return {
    store,
    signedIn(user, hearts) {
      store.set((f) => (f.user === user && f.hearts === hearts ? f : { ...f, user, hearts }));
      for (const fn of [...signIns]) fn(hearts);
    },
    onSignIn(fn) {
      signIns.add(fn);
      return () => signIns.delete(fn);
    },
    setUser(u) {
      if (u !== store.get().user) store.set((f) => ({ ...f, user: u }));
    },
    setHearts(hearts) {
      if (hearts !== store.get().hearts) store.set((f) => ({ ...f, hearts }));
    },
    picture(ok) {
      if (ok) failed = 0;
      else if (++failed === PICTURE_TROUBLE) for (const fn of [...trouble]) fn();
    },
    onPictureTrouble(fn) {
      trouble.add(fn);
      return () => trouble.delete(fn);
    },
  };
}

/** A post's picture loaded or failed: Inkbunny's are counted (§4), e621's aren't. */
export function pictureLoaded(id: PostId, ok: boolean): void {
  if (siteOf(id) === "ib") getIbFlags().picture(ok);
}

let instance: Flags | null = null;
export function getIbFlags(): Flags {
  if (!instance) instance = createFlags();
  return instance;
}
/** Tests only. */
export function resetIbFlags(): void {
  instance = null;
}
