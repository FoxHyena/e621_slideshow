"use client";

/** Pred mode's switch, and what it has kept (docs/pred-mode/UX.md). In Tune and in Settings › For You. */
import { useEffect, useMemo, useRef, useState } from "react";
import { SwitchRow } from "@/components/v6";
import { ahead, LOOKS, tally, type Tally } from "@/lib/recommend/pred/interleave";
import { storage } from "@/lib/storage";
import type { PredLog } from "@/pred/log";
import { toast } from "@/shell/toast";
import { getPrefs } from "@/state/prefs";
import { needPred, predStore, useKept, useTaste } from "@/state/pred";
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
      wrap
      on={on}
      set={(pred) => prefs.setSearch({ ...prefs.store.get().search, pred })}
      testId="pred-mode"
    />
  );
}

/** What it does and asks for, under the switch: the same on or off, so nothing moves and what it asks e621 is always said. */
export function PredNote() {
  return (
    <p className="tune-note" data-testid="pred-note">
      Mixes older posts in with the last week&rsquo;s, about three in ten, unless you set a Date. Gets sharper as you scroll; slideshows turning by themselves don&rsquo;t count. A post you save or share counts like a favorite, and artists you follow come up more.
      To find people with your taste, it asks e621, signed in as you, who favorited some of your older favorites, and what else they favorited.
    </p>
  );
}

const of = (t: Tally) => `${t.favs.toLocaleString("en")} of ${t.picks.toLocaleString("en")}`;

/** One comparison's count so far, and what it says. */
function Score({ testId, a, b, names: [first, second], says }: { testId: string; a: Tally; b: Tally; names: [string, string]; says: { a: string; b: string } }) {
  const now = ahead(a, b);
  return (
    <p className="tune-note" data-testid={testId} role="status">
      You favorited {of(a)} posts {first}, and {of(b)} {second}. <b>{now === "early" ? "Too early to tell" : now === "even" ? "No clear difference so far" : says[now]}.</b>
    </p>
  );
}

/**
 * The scoreboard, on your own favorites: Pred mode against plain For You, or against itself without what your looks taught. One at a
 * time, as each takes places in the list. In Tune, while Pred mode runs.
 */
export function PredCompare() {
  const prefs = getPrefs();
  const on = useStore(prefs.store, (p) => p.search.predCompare);
  // (there from the start: it may take a moment to load what it kept)
  const running = useStore(predStore, (s) => s.on);
  const pred = useStore(predStore, (s) => s.pred);
  const looks = useKept(pred?.log, (k) => k?.looks);
  // (drawn again when what your looks taught changes)
  useTaste(pred);
  const [mine, today] = useMemo(() => tally(looks ?? []), [looks]);
  const [seeing, blind] = useMemo(() => tally(looks ?? [], LOOKS), [looks]);
  if (!running) return null;
  const set = (predCompare: boolean | "looks") => prefs.setSearch({ ...prefs.store.get().search, predCompare });
  const none = (testId: string, line: string) => (
    <p className="tune-note" data-testid={testId} role="status">
      {pred ? line : "Counting\u2026"}
    </p>
  );
  return (
    <>
      <div className="list-group tune-switches">
        <SwitchRow
          title="Compare with For You"
          wrap
          line="Half your posts come from plain For You, so you can see which you favorite more"
          on={on === true}
          set={set}
          testId="pred-compare"
        />
        <SwitchRow
          title="Does looking time help?"
          wrap
          line="Mixes in a ranking that ignores looking time and Not interested, and counts only where the two differ"
          on={on === "looks"}
          set={(yes) => set(yes && "looks")}
          testId="pred-compare-looks"
        />
      </div>
      {/* (under both switches: a line that comes or goes moves neither) */}
      {mine.picks + today.picks > 0 ? (
        <Score testId="pred-score" a={mine} b={today} names={["from Pred mode", "from plain For You"]} says={{ a: "Pred mode is ahead", b: "For You is ahead" }} />
      ) : (
        on === true && none("pred-score", "Counts start with the next ranking.")
      )}
      {seeing.picks + blind.picks > 0 ? (
        <Score testId="pred-looks-score" a={seeing} b={blind} names={["placed with looking time", "placed without it"]} says={{ a: "You favorite more with it", b: "You favorite more without it" }} />
      ) : (
        on === "looks" && none("pred-looks-score", pred?.knowsLooks() ? "Counts start with the next ranking." : "Pred mode hasn\u2019t learned enough from how long you look yet, so there\u2019s nothing to compare.")
      )}
    </>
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
  /** the row that says how much there is: where the focus goes once Clear is gone, so it stays until the screen is left */
  const count = useRef<HTMLLIElement>(null);
  const [cleared, setCleared] = useState(false);
  /** Keep it: the focus goes back to where the question was asked */
  const ask = useRef<HTMLButtonElement>(null);
  const keeping = useRef(false);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) no.current?.focus();
    if (asking || !keeping.current) return;
    keeping.current = false;
    ask.current?.focus();
  }, [asking]);
  const keep = () => {
    keeping.current = true;
    setAsking(false);
  };
  if (!log || !kept) return null;
  const n = new Set(kept.looks.map((l) => l.id)).size;
  const hidden = Object.keys(kept.no).length;
  const saved = Object.keys(kept.yes ?? {}).length;
  if (!on && n === 0 && hidden === 0 && saved === 0 && !cleared) return null;
  return (
    <>
      <ul className="list-group" data-testid="pred-kept">
        <li className="list-row" ref={count} tabIndex={-1}>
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
        {(n > 0 || hidden > 0 || saved > 0) &&
          (asking ? (
            <li className="list-row row-ask" onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), keep())}>
              <span className="row-text" data-wrap role="alert">
                <b>Clear what Pred mode learned?</b>
                <small>Posts you&rsquo;ve seen or hidden can show up again. Your favorites stay.</small>
              </span>
              <span className="row-answers">
                <button ref={no} type="button" className="btn-tonal" onClick={keep} data-testid="pred-keep">
                  Keep it
                </button>
                <button
                  type="button"
                  className="btn-tonal"
                  onClick={async () => {
                    setCleared(true);
                    setAsking(false);
                    count.current?.focus();
                    if (await log.clear()) toast("Cleared");
                    else toast.error("Couldn\u2019t clear it. Try again.");
                  }}
                  data-testid="pred-clear-yes"
                >
                  Clear it
                </button>
              </span>
            </li>
          ) : (
            <li>
              <button ref={ask} type="button" className="list-row" onClick={() => setAsking(true)} data-testid="pred-clear">
                <span className="row-text">
                  <b>Clear what it learned</b>
                </span>
              </button>
            </li>
          ))}
      </ul>
    </>
  );
}
