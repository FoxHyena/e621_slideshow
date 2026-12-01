"use client";

/**
 * The row under an Inkbunny link opened cold with Inkbunny off (docs/inkbunny/UX.md §13): "Show Inkbunny
 * in the app". On turns Inkbunny on in place, with the toast "Inkbunny turned on · Undo", without leaving
 * the post. The chunk loads first (a link opened cold already has it); if it can't, the switch slides
 * back and a footnote says so (§1). The row shows only for a screen that opened with Inkbunny off, and
 * stays (now on) so the switch can flip it back; Undo does the same. The turn-on itself is ibTurnOn.ts.
 */
import { Layers } from "lucide-react";
import { useEffect, useState } from "react";
import { SwitchRow } from "@/components/v6";
import { getIbFlags } from "@/state/ibFlags";
import { useStore } from "@/state/store";
import { CANT_LOAD_INKBUNNY, ensureInkbunnyOn, fading, rows, turnInkbunnyOff, turnOnState } from "./ibTurnOn";

export { CANT_LOAD_INKBUNNY, ensureInkbunnyOn, turnInkbunnyOn } from "./ibTurnOn";

export function ShowInkbunny() {
  const flags = getIbFlags();
  const on = useStore(flags.store, (f) => f.on);
  const { busy, failed } = useStore(turnOnState, (s) => s);
  const fade = useStore(fading, (f) => f);
  const [cold] = useState(() => !flags.store.get().on);
  // an earlier failure's footnote isn't this row's; and while a row is up the footnote is enough
  useEffect(() => {
    if (!cold) return;
    rows.count++;
    turnOnState.set((x) => (x.failed ? { ...x, failed: false } : x));
    return () => void rows.count--;
  }, [cold]);
  if (!cold) return null;

  return (
    <div data-testid="ib-show-row">
      <div className="list-group post-links ib-show">
        <SwitchRow
          icon={
            <span className="row-well" aria-hidden>
              <Layers />
            </span>
          }
          title="Show Inkbunny in the app"
          line="Its posts and search join your feeds."
          on={(on && !fade) || busy}
          disabled={busy}
          set={(v) => (v ? void ensureInkbunnyOn() : turnInkbunnyOff())}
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
