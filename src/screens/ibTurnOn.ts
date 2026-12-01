/**
 * Turning Inkbunny on from a screen that opened with it off (docs/inkbunny/UX.md §13, §1): no UI, so the post page, the
 * viewer's Post info and the "Show Inkbunny in the app" row share it without one pulling in the other.
 */
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { actionLook } from "@/shell/toastLook";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { createStore } from "@/state/store";

export const CANT_LOAD_INKBUNNY = "Couldn't load Inkbunny. Check your connection and try again.";

/**
 * Turn Inkbunny on once its code has loaded: "on", with the toast (Undo turns it off again), or "failed"
 * when the code won't load, with nothing changed (UX §1: the switch slides back, a footnote says why).
 */
export async function turnInkbunnyOn(
  load: () => Promise<unknown>,
  setOn: (on: boolean) => void,
  say: (message: string, opts: Record<string, unknown>) => void,
): Promise<"on" | "failed"> {
  try {
    await load();
  } catch {
    return "failed";
  }
  setOn(true);
  say("Inkbunny turned on", { ...actionLook(), action: { label: "Undo", onClick: () => setOn(false) } });
  return "on";
}

/** What the row shows while Inkbunny is being turned on, and after a load that failed. */
export const turnOnState = createStore({ busy: false, failed: false });
/** The turn-on in flight: a second tap joins it. */
let turning: Promise<boolean> | null = null;
/** Rows on screen: with none, a failure has nowhere to say so but a toast. */
export const rows = { count: 0 };

/**
 * Inkbunny is on, or is turned on now (the toast, Undo); false when its code won't load or storage refuses: the row's
 * footnote says so (a toast, when no row is on screen) and nothing else should happen. One turn-on at a time; a call
 * during one waits for it. `busy` always clears, and the returned promise never rejects.
 */
export function ensureInkbunnyOn(): Promise<boolean> {
  if (getIbFlags().store.get().on) return Promise.resolve(true);
  if (turning) return turning;
  turnOnState.set({ busy: true, failed: false });
  const run = (async () => {
    let r: "on" | "failed" = "failed";
    try {
      r = await turnInkbunnyOn(ibCore, (v) => getPrefs().setIbOn(v), toast);
    } catch {
      r = "failed";
    } finally {
      turnOnState.set({ busy: false, failed: r === "failed" });
    }
    if (r === "failed" && rows.count === 0) toast(CANT_LOAD_INKBUNNY);
    return r === "on";
  })();
  turning = run;
  void run.then(() => {
    if (turning === run) turning = null;
  });
  return run;
}
