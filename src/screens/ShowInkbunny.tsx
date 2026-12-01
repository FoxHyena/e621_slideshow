"use client";

/**
 * The row under an Inkbunny link opened cold with Inkbunny off (docs/inkbunny/UX.md §13): "Show Inkbunny
 * in the app". On turns Inkbunny on in place, with the toast "Inkbunny turned on · Undo", without leaving
 * the post. The chunk loads first (a link opened cold already has it); if it can't, the switch slides
 * back and a footnote says so (§1). The row shows only for a screen that opened with Inkbunny off, and
 * stays (now on) so the switch can flip it back; Undo does the same. Tapping a keyword or an artist on
 * such a page turns Inkbunny on first, the same way (§13): `ensureInkbunnyOn`.
 */
import { Layers } from "lucide-react";
import { useEffect, useState } from "react";
import { SwitchRow } from "@/components/v6";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { actionLook } from "@/shell/toastLook";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { createStore, useStore } from "@/state/store";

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
const state = createStore({ busy: false, failed: false });
/** The turn-on in flight: a second tap joins it. */
let turning: Promise<boolean> | null = null;
/** Rows on screen: with none, a failure has nowhere to say so but a toast. */
let rows = 0;

/**
 * Inkbunny is on, or is turned on now (the toast, Undo); false when its code won't load: the row's footnote
 * says so (a toast, when no row is on screen) and nothing else should happen. One turn-on at a time; a tap
 * during one waits for it.
 */
export function ensureInkbunnyOn(): Promise<boolean> {
  if (getIbFlags().store.get().on) return Promise.resolve(true);
  if (turning) return turning;
  state.set({ busy: true, failed: false });
  const run = turnInkbunnyOn(ibCore, (v) => getPrefs().setIbOn(v), toast).then((r) => {
    state.set({ busy: false, failed: r === "failed" });
    if (r === "failed" && rows === 0) toast(CANT_LOAD_INKBUNNY);
    return r === "on";
  });
  turning = run;
  void run.finally(() => {
    if (turning === run) turning = null;
  });
  return run;
}

export function ShowInkbunny() {
  const flags = getIbFlags();
  const on = useStore(flags.store, (f) => f.on);
  const { busy, failed } = useStore(state, (s) => s);
  const [cold] = useState(() => !flags.store.get().on);
  // an earlier failure's footnote isn't this row's; and while a row is up the footnote is enough
  useEffect(() => {
    if (!cold) return;
    rows++;
    state.set((x) => (x.failed ? { ...x, failed: false } : x));
    return () => void rows--;
  }, [cold]);
  if (!cold) return null;

  return (
    <div data-testid="ib-show-row">
      <div className="list-group post-links">
        <SwitchRow
          icon={
            <span className="row-well" aria-hidden>
              <Layers />
            </span>
          }
          title="Show Inkbunny in the app"
          line="Its posts, artists and search join your feeds."
          on={on || busy}
          disabled={busy}
          set={(v) => (v ? void ensureInkbunnyOn() : getPrefs().setIbOn(false))}
          testId="ib-show-switch"
        />
      </div>
      {/* outside the label, so a screen reader announces it when it appears */}
      <p className={failed ? "list-foot" : "sr-only"} aria-live="polite" data-testid="ib-show-foot">
        {failed ? CANT_LOAD_INKBUNNY : ""}
      </p>
    </div>
  );
}
