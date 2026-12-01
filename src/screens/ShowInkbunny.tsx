"use client";

/**
 * The row under an Inkbunny link opened cold with Inkbunny off (docs/inkbunny/UX.md §13): "Show Inkbunny
 * in the app". On turns Inkbunny on in place, with the toast "Inkbunny turned on · Undo", without leaving
 * the post. The chunk loads first (a link opened cold already has it); if it can't, the switch slides
 * back and a footnote says so (§1). The row shows only for a screen that opened with Inkbunny off, and
 * stays (now on) so the switch can flip it back; Undo does the same.
 */
import { Layers } from "lucide-react";
import { useState } from "react";
import { SwitchRow } from "@/components/v6";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { actionLook } from "@/shell/toastLook";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";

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

export function ShowInkbunny() {
  const flags = getIbFlags();
  const on = useStore(flags.store, (f) => f.on);
  const [cold] = useState(() => !flags.store.get().on);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!cold) return null;

  const turnOn = async () => {
    setFailed(false);
    setBusy(true);
    const r = await turnInkbunnyOn(ibCore, (v) => getPrefs().setIbOn(v), toast);
    setBusy(false);
    setFailed(r === "failed");
  };

  return (
    <div className="list-group post-links" data-testid="ib-show-row">
      <SwitchRow
        icon={
          <span className="row-well" aria-hidden>
            <Layers />
          </span>
        }
        title="Show Inkbunny in the app"
        line={failed ? CANT_LOAD_INKBUNNY : "Its posts, artists and search join your feeds."}
        on={on || busy}
        disabled={busy}
        set={(v) => (v ? void turnOn() : getPrefs().setIbOn(false))}
        testId="ib-show-switch"
      />
    </div>
  );
}
