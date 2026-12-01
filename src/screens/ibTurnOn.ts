/**
 * Turning Inkbunny on from a screen that opened with it off (docs/inkbunny/UX.md §13, §1): no UI, so the post page, the
 * viewer's Post info and the "Show Inkbunny in the app" row share it without one pulling in the other.
 */
import { Check } from "lucide-react";
import { createElement } from "react";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { act, actionLook } from "@/shell/toastLook";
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
  welcome = false,
): Promise<"on" | "failed"> {
  try {
    // the switch's own code too, so it arrives with the tabs
    await Promise.all([load(), welcome ? import("@/shell/SiteSwitch") : null]);
  } catch {
    return "failed";
  }
  if (welcome) arrive();
  setOn(true);
  // from Settings, the first time the switch arrives (once ever) it says so in place of "turned on" (S5, owner 2026-12-01): no
  // Undo then, the row's own switch turns it off again. Turned on from a link or a post, the ordinary toast.
  if (welcome && !told()) say("Inkbunny is on", { description: "Change sides at the end of the bar", icon: createElement(Check, { "data-tone": "ok" } as Record<string, string>), duration: 4000 });
  else say("Inkbunny turned on", { ...actionLook(), action: act("Undo", () => setOn(false)) });
  return "on";
}

/** Marks <html> for 1.2 s so the bar's arrival animates (globals.css `data-sw-arrive`); not on a cold load. */
function arrive() {
  const el = document.documentElement;
  el.dataset.swArrive = "";
  setTimeout(() => delete el.dataset.swArrive, 2000);
}

/** Whether the switch's welcome toast was said already (`switch-told`, kept on this device); saying it records it. */
function told(): boolean {
  try {
    if (localStorage.getItem("e6ss:v1:switch-told")) return true;
    localStorage.setItem("e6ss:v1:switch-told", "1");
  } catch {
    // storage refuses: the ordinary toast
    return true;
  }
  return false;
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
export function ensureInkbunnyOn(welcome = false): Promise<boolean> {
  if (getIbFlags().store.get().on) return Promise.resolve(true);
  if (turning) return turning;
  turnOnState.set({ busy: true, failed: false });
  const run = (async () => {
    let r: "on" | "failed" = "failed";
    try {
      r = await turnInkbunnyOn(ibCore, (v) => getPrefs().setIbOn(v), toast, welcome);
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
