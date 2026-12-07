import { isIbAbort, IbError } from "./client";
import { webQueue } from "./webQueue";
import { getNav } from "@/nav/history";
import { IB_SIGN_IN_SHEET } from "@/nav/routes";
import { toast } from "@/shell/toast";
import { actionLook } from "@/shell/toastLook";
import { holdHeart } from "./heartWire";
import { heartLanded } from "./submission";
import { signInAgain } from "./toastAct";
import type { IbHeartOutcome } from "@/state/favs";
import { getIbSession, type ReadingOnly } from "@/state/ib";

/**
 * The Inkbunny heart (docs/inkbunny/UX.md §9, ENGINEERING §7, decision 4): one favorite or un-favorite
 * through the website session, in the chunk. `state/favs.ts` (first load) calls it through `ibCore()` and
 * rolls its overlay back on anything but "ok". A successful heart shows no toast (Inkbunny favorites are public and
 * its users know it); every other answer says why, in the words of UX §9 and §12.
 * The outcomes are `IbHeartOutcome`'s (state/favs.ts).
 */

/** UX §2's line for each way the account ends up in Reading only (without the sign-in toast's "Signed in."). */
export const READING_LINE: Record<ReadingOnly, string> = {
  refused: "Inkbunny's website didn't accept the sign-in, so hearts open Inkbunny until you sign in again.",
  robot: "Inkbunny asked for a robot check, which this app doesn't get past, so hearts open Inkbunny until you sign in again.",
  changed: "Inkbunny's website changed, so hearts open Inkbunny for now.",
  off: "Favoriting from this app is off for now, so hearts open Inkbunny.",
};

/** The Reading only cause whose line this visit has shown, so a tap shows it once (UX §9). */
let shown: ReadingOnly | null = null;

/** `id`: the toast it replaces (a watch's "Watching …", taken back). */
export function readingToast(cause: ReadingOnly, id?: string): void {
  shown = cause;
  const look = actionLook();
  toast(READING_LINE[cause], {
    ...(id ? { id, icon: undefined } : {}),
    ...look,
    classNames: { ...look.classNames, toast: "toast6-long" },
    duration: 9000,
    action: signInAgain(),
  });
}

/**
 * A tap on a heart that opens Inkbunny instead (Reading only): the caller has already opened the post;
 * the first tap of a visit, if this visit knows the cause, also says it, with the way to sign in again.
 */
export function readingOnlyTap(): void {
  const cause = getIbSession().store.get().reading;
  if (cause && shown !== cause) readingToast(cause);
}

/** The words for a heart that could not be sent (UX §12's heart column). */
export function heartFailure(e: unknown): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "You're offline";
  if (e instanceof IbError) {
    if (e.kind === "busy") return "Inkbunny asked us to slow down. Try again in a minute.";
    if (e.kind === "bug") return "Something went wrong";
  }
  return "Couldn't reach Inkbunny";
}

/** Favorite (`add`) or un-favorite the submission as the signed-in member. */
export async function ibHeart(submission: number, add: boolean): Promise<IbHeartOutcome> {
  const session = getIbSession();
  try {
    const r = await webQueue.fav(submission, add);
    switch (r.result) {
      case "ok":
        // what is kept of the submission shows the heart at once (a feed reusing it, the comic page, the viewer)
        heartLanded(submission, add);
        return "ok";
      case "friends-only":
        toast.error("Only the artist's friends can favorite this");
        return "failed";
      case "refused":
        toast.error("Inkbunny didn't accept that favorite");
        return "failed";
      case "signed-out":
        // the website session is gone (Inkbunny's own idea, or too old to unseal): the sign-in gets another
        session.readingOnly(null);
        return "sign-in";
      default:
        // robot, changed, off: the website can't be hearted from here; the app never works around it
        session.readingOnly(r.result);
        readingToast(r.result);
        return "failed";
    }
  } catch (e) {
    if (isIbAbort(e)) return "stale";
    toast.error(heartFailure(e));
    return "failed";
  }
}

/**
 * The toast that offers the sign-in a heart needs (UX §2, §9): "Sign in" opens Inkbunny's sheet and tells `favs` (first load)
 * which heart to do once it gets a website session. Here, in the chunk, so the first load carries none of its words.
 */
export function heartSignInOffer(again: boolean, retry: () => void): void {
  toast.error(again ? "Sign in to Inkbunny again to favorite" : "Sign in to Inkbunny to favorite", {
    ...actionLook(),
    action: {
      label: "Sign in",
      onClick: () => {
        holdHeart(retry);
        getNav().openSheet(IB_SIGN_IN_SHEET);
      },
    },
  });
}

/** A long line is two (DESIGN "Toast": the message, then a footnote in Link Blue), so a phone doesn't cut the way back (S4 round 1). */
export function heartNote(m: string): void {
  const half = m.indexOf(": ");
  toast.error(m.slice(0, half), { description: m.charAt(half + 2).toUpperCase() + m.slice(half + 3) });
}
