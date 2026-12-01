/**
 * Turning Inkbunny on from a screen that opened with it off (docs/inkbunny/UX.md §13, §1): no UI, so the post page, the
 * viewer's Post info and the "Show Inkbunny in the app" row share it without one pulling in the other.
 */
import { Check } from "lucide-react";
import { createElement } from "react";
import { calm } from "@/feed/motion";
import { RAIL_QUERY } from "@/shell/rail";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { act, actionLook } from "@/shell/toastLook";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { createStore } from "@/state/store";

export const CANT_LOAD_INKBUNNY = "Couldn't load Inkbunny. Check your connection and try again.";

/** How long the switch and its divider take to fade when Inkbunny goes off, before the tabs move back (DESIGN: 160 ms). */
export const LEAVE_MS = 160;

/**
 * Turn Inkbunny on once its code has loaded: "on", with the switch's arrival (the bar's tabs move over, the switch grows in) and a
 * toast, or "failed" when the code won't load, with nothing changed (UX §1: the switch slides back, a footnote says why).
 * Whatever turned it on (Settings, a link, a post, a keyword) gets the same arrival; the toast is the once-ever welcome the
 * first time, else "Inkbunny turned on" with Undo, and never both.
 */
export async function turnInkbunnyOn(
  load: () => Promise<unknown>,
  setOn: (on: boolean) => void,
  say: (message: string, opts: Record<string, unknown>) => void,
): Promise<"on" | "failed"> {
  try {
    // the switch's own code too, so it arrives with the tabs
    await Promise.all([load(), import("@/shell/SiteSwitch")]);
  } catch {
    return "failed";
  }
  stopLeaving();
  arrive();
  setOn(true);
  // the first time the switch arrives (once ever) it says so in place of "turned on" (S5, owner 2026-12-01): no Undo then, the
  // row's own switch turns it off again. Every later turn-on gets the ordinary toast.
  if (!told()) say("Inkbunny is on", { description: where(), icon: createElement(Check, { "data-tone": "ok" } as Record<string, string>), duration: 4000 });
  else say("Inkbunny turned on", { ...actionLook(), action: act("Undo", () => turnInkbunnyOff(setOn)) });
  return "on";
}

/** Where the switch is, as the welcome says it: the end of the tab bar on a phone, the top of the sidebar on a computer. */
function where(): string {
  return typeof matchMedia === "function" && matchMedia(RAIL_QUERY).matches ? "Change sides at the top of the sidebar" : "Change sides at the end of the bar";
}

/** Marks <html> for 2 s so the bar's arrival (or its tabs moving back) animates (globals.css `data-sw-arrive`); not on a cold load. */
function arrive() {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.swArrive = "";
  clearTimeout(arriveTimer);
  arriveTimer = setTimeout(() => delete el.dataset.swArrive, 2000);
}
let arriveTimer: ReturnType<typeof setTimeout> | undefined;

/** True while the switch is fading out on its way off (the row's own switch already shows "off"). */
export const fading = createStore(false);
let fadeTimer: ReturnType<typeof setTimeout> | undefined;

/** A turn-on during the fade keeps the switch: the fade is undone and the pending turn-off dropped. */
function stopLeaving() {
  if (fadeTimer === undefined) return;
  clearTimeout(fadeTimer);
  fadeTimer = undefined;
  fading.set(false);
  if (typeof document !== "undefined") delete document.documentElement.dataset.swLeave;
}

/**
 * Turn Inkbunny off the way the design draws it (INKBUNNY-SWITCH section 3): the divider and the switch fade out (160 ms), then the
 * tabs move back to 84 wide, and the app is on eLicks21; no toast. Reduced motion, or no switch on screen yet: just off.
 */
export function turnInkbunnyOff(setOn: (on: boolean) => void = (v) => getPrefs().setIbOn(v)): void {
  if (typeof document === "undefined") return setOn(false);
  if (fadeTimer !== undefined) return;
  if (calm() || !document.querySelector(".tube-div, .side-switch")) return setOn(false);
  const el = document.documentElement;
  el.dataset.swLeave = "";
  fading.set(true);
  fadeTimer = setTimeout(() => {
    fadeTimer = undefined;
    delete el.dataset.swLeave;
    fading.set(false);
    arrive();
    setOn(false);
  }, LEAVE_MS);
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
export function ensureInkbunnyOn(): Promise<boolean> {
  // turned off a moment ago and fading: this is a change of mind, not a second turn-on
  if (fadeTimer !== undefined) {
    stopLeaving();
    return Promise.resolve(true);
  }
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
