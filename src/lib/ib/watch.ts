/**
 * Watch and unwatch on Inkbunny from the app (owner-locked: DESIGN.md "Watch on an Inkbunny artist's page";
 * QUESTIONS Q11). In the Inkbunny chunk. The change shows at once (`ibWatches.set`) and is taken back if the
 * website says no, as the hearts do; there is no pending look. One write at a time (`webQueue`).
 *
 * Words are the designer's: "Watching pastelbat" with the artist's picture and Undo; "Unwatched pastelbat"
 * with Undo; "Couldn't watch pastelbat" / "Inkbunny didn't answer. Nothing was changed."; "Sign in again to
 * watch" with Sign in (a key); "Inkbunny asked us to slow down" / "Try again in a minute.". A robot check or a
 * changed site ends in Reading only (the page goes back to the small "Watch on Inkbunny ↗" pill).
 */
import { KeyRound } from "lucide-react";
import { createElement } from "react";
import Avatar from "@/components/Avatar";
import { getNav } from "@/nav/history";
import { IB_SIGN_IN_SHEET } from "@/nav/routes";
import { toast } from "@/shell/toast";
import { act, actionLook, named } from "@/shell/toastLook";
import { getIbSession } from "@/state/ib";
import { getIbWatches } from "@/state/ibWatches";
import { IbError, ibCall, isIbAbort } from "./client";
import { knownArtistId } from "./artistIds";
import { userId } from "./feeds";
import { readingToast } from "./heart";
import { webQueue } from "./webQueue";
import type { WebMember } from "./web";

const label = (name: string) => name.replaceAll("_", " ");
/** Ids found by name this visit (the watch list carries the ids of those you watch; anyone else is looked up once). */
const ids = new Map<string, string>();
/** Each name's latest watch or unwatch from the app: an older one still in flight leaves the list and the toasts to it (Undo). */
const latest = new Map<string, number>();
let seq = 0;

/** An artist's Inkbunny user id: from the watch list, else one `username_autosuggest` (exact name only); null if none. */
export async function artistId(name: string, call: typeof ibCall = ibCall): Promise<string | null> {
  const key = name.toLowerCase();
  const known = getIbWatches().idOf(name) ?? ids.get(key) ?? knownArtistId(name);
  if (known) return known;
  const id = await userId(name, call, { lane: "user" });
  if (id) ids.set(key, id);
  return id;
}

export type WatchOutcome = { ok: true; members?: WebMember[] } | { ok: false };

export interface WatchOpts {
  /** the artist's picture (a URL through the Worker), for the toast's mark */
  icon?: string | null;
  /** a watch from the artist page's button: Inkbunny's suggestions come back with it */
  suggest?: boolean;
  /** Undo's own write: no toast for it when it works (the toast it undid goes) */
  undoing?: boolean;
  /** what Undo does besides the write (the page closes its suggestions) */
  onUndo?: () => void;
}

/** The toast's id for an artist: each new word replaces the last (Watching → Unwatched → Couldn't…). */
const tid = (name: string) => `ib-watch:${name.toLowerCase()}`;

function failure(name: string, add: boolean, e: unknown): void {
  const id = tid(name);
  const verb = add ? "watch" : "unwatch";
  const plain = { id, action: undefined, duration: 4000 };
  if (e instanceof IbError && e.kind === "busy") return void toast.error("Inkbunny asked us to slow down", { ...plain, description: "Try again in a minute." });
  if (typeof navigator !== "undefined" && navigator.onLine === false) return void toast.error("You're offline", { ...plain, description: "Nothing was changed." });
  toast.error(named(`Couldn't ${verb} ${label(name)}`, label(name)), { ...plain, description: "Inkbunny didn't answer. Nothing was changed." });
}

/**
 * Watch (`add`) or unwatch `name` as the signed-in member. Resolves `{ ok }`; a watch that asked for them
 * also carries Inkbunny's suggestions (`members`, maybe empty). Never rejects.
 */
export async function ibWatch(name: string, add: boolean, opts: WatchOpts = {}): Promise<WatchOutcome> {
  const watches = getIbWatches();
  const session = getIbSession();
  const id = tid(name);
  const icon = createElement(Avatar, { seed: name.toLowerCase(), photo: opts.icon ?? null });
  const key = name.toLowerCase();
  const mine = ++seq;
  latest.set(key, mine);
  const stale = () => latest.get(key) !== mine;
  // the submissions read this visit carry the id: most watches write at once, with no lookup in the lane first
  const known = watches.idOf(name) ?? ids.get(key) ?? knownArtistId(name);
  // an id the list held stays known after an unwatch takes it out (Undo watches again without a lookup)
  if (known) ids.set(key, known);
  watches.set({ name, id: known }, add);
  const back = () => {
    if (!stale()) watches.set({ name, id: known }, !add);
  };
  if (!opts.undoing) {
    toast(named(`${add ? "Watching" : "Unwatched"} ${label(name)}`, label(name)), {
      id,
      icon,
      action: act("Undo", () => {
        opts.onUndo?.();
        void ibWatch(name, !add, { icon: opts.icon, undoing: true });
      }),
      ...actionLook(),
    });
  }
  try {
    // the list's id is read before the change above took the artist out of it
    const uid = known ?? (await artistId(name));
    if (!uid) {
      back();
      if (!stale()) failure(name, add, null);
      return { ok: false };
    }
    if (add && !stale()) watches.set({ name, id: uid }, true);
    const r = await webQueue.watch(name, uid, add, !!opts.suggest && add);
    switch (r.result) {
      case "ok":
        return { ok: true, ...(r.members ? { members: r.members } : {}) };
      case "refused":
        back();
        if (!stale()) failure(name, add, null);
        return { ok: false };
      case "signed-out":
        // the website session is gone: the page goes back to its small pill, and the toast offers the sign-in
        back();
        session.readingOnly(null);
        toast.error(`Sign in again to ${add ? "watch" : "unwatch"}`, {
          id,
          icon: undefined,
          ...actionLook(),
          action: act("Sign in", () => getNav().openSheet(IB_SIGN_IN_SHEET), KeyRound),
        });
        return { ok: false };
      default:
        // robot, changed, off: the website can't be written to from here; the app never works around it
        back();
        session.readingOnly(r.result);
        readingToast(r.result, id);
        return { ok: false };
    }
  } catch (e) {
    // the account changed under it: nothing of the old one is put back or said
    if (isIbAbort(e)) return { ok: false };
    back();
    if (!stale()) failure(name, add, e);
    return { ok: false };
  }
}
