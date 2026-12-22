"use client";

/** Pred mode's switch, and what it has kept (docs/pred-mode/UX.md). In Tune and in Settings › For You. */
import { useEffect, useState } from "react";
import { SwitchRow } from "@/components/v6";
import { storage } from "@/lib/storage";
import type { PredLog } from "@/pred/log";
import { toast } from "@/shell/toast";
import { getPrefs } from "@/state/prefs";
import { needPred, predStore, useKept } from "@/state/pred";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";

/** The switch, for someone signed in to e621 (not by a share link); a row of a `list-group`. */
export function PredSwitch() {
  const prefs = getPrefs();
  const on = useStore(prefs.store, (p) => !!p.search.pred);
  const remember = useStore(getSession().store, (s) => s.remember);
  return (
    <SwitchRow
      title="Pred mode"
      line={`Learns from how long you look at posts. ${remember ? "That stays on this device." : "That goes when you close this tab."}`}
      on={on}
      set={(pred) => prefs.setSearch({ ...prefs.store.get().search, pred })}
      testId="pred-mode"
    />
  );
}

/** What it does and asks for, under the switch. */
export function PredNote() {
  const on = useStore(getPrefs().store, (p) => !!p.search.pred);
  const pred = useStore(predStore, (s) => s.pred);
  const looks = useKept(pred?.log, (k) => k?.looks.length ?? 0);
  return (
    <p className="tune-note" data-testid="pred-note">
      {on && looks === 0
        ? "Starts out like For You. Gets sharper as you scroll."
        : "Slideshows turning by themselves don\u2019t count. To find people with your taste, it asks e621 who favorited some of your older favorites."}
    </p>
  );
}

const day = (at: number) => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });

/**
 * What it has kept, with Clear: shown while it's on, and while anything is kept, whoever is signed in. With the switch off its code is
 * fetched only here, and only when something was kept.
 */
export function PredKept() {
  const pred = useStore(predStore, (s) => s.pred);
  const on = useStore(predStore, (s) => s.on);
  const [other, setOther] = useState<PredLog | null>(null);
  useEffect(() => {
    if (on) return needPred();
    if (!storage.loadPredOwner()) return;
    let off = false;
    void import("@/pred").then((m) => m.peekLog()).then((l) => !off && setOther(l), () => {});
    return () => {
      off = true;
      setOther(null);
    };
  }, [on]);
  const log = pred?.log ?? (on ? null : other);
  const kept = useKept(log, (k) => k);
  const [asking, setAsking] = useState(false);
  if (!log || !kept) return null;
  const n = kept.looks.length;
  const hidden = Object.keys(kept.no).length;
  if (!on && n === 0 && hidden === 0) return null;
  return (
    <>
      <ul className="list-group" data-testid="pred-kept">
        <li className="list-row">
          <span className="row-text">
            <b data-testid="pred-count">{n === 0 ? "Nothing remembered yet" : `${n.toLocaleString("en")} ${n === 1 ? "post" : "posts"} remembered on this device`}</b>
            {(n > 0 || (on && !log.durable)) && (
              <small>
                {n > 0 && `Oldest: ${day(kept.looks[0].at)}`}
                {on && !log.durable && `${n > 0 ? ". " : ""}Kept for this visit only`}
              </small>
            )}
          </span>
        </li>
        {hidden > 0 && (
          <li className="list-row">
            <span className="row-text">
              <b>
                {hidden} {hidden === 1 ? "post" : "posts"} hidden
              </b>
            </span>
            <button type="button" className="btn-tonal" data-size="compact" onClick={() => log.forgetNos()} data-testid="pred-show-hidden">
              Show again
            </button>
          </li>
        )}
        {(n > 0 || hidden > 0) && (
          <li className="list-row">
            <span className="row-text">
              <b>{asking ? "Clear what Pred mode learned?" : "What it learned"}</b>
              {asking && <small>Posts you&rsquo;ve seen or hidden can show up again. Your favorites stay.</small>}
            </span>
            {asking && (
              <button type="button" className="btn-tonal" data-size="compact" onClick={() => setAsking(false)} data-testid="pred-keep">
                Keep
              </button>
            )}
            <button
              type="button"
              className="btn-tonal"
              data-size="compact"
              onClick={async () => {
                if (!asking) return setAsking(true);
                setAsking(false);
                if (await log.clear()) toast("Cleared");
                else toast.error("Couldn\u2019t clear it. Try again.");
              }}
              data-testid="pred-clear"
            >
              Clear
            </button>
          </li>
        )}
      </ul>
    </>
  );
}
