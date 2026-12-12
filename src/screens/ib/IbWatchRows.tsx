"use client";

/**
 * The artists you watch on Inkbunny, for Artists › Following (UX §7, §16): one row each, an "Inkbunny" footnote,
 * opening their Inkbunny artist page; the avatar is their real one when this visit has seen a post of theirs,
 * else the Bends mark (the watchlist itself carries no pictures). With e621 signed in they sit under e621's follows;
 * with only Inkbunny signed in they are the list (`only`). In the Inkbunny chunk (`src/shell/lazy.ts`).
 */
import { useEffect } from "react";
import Avatar from "@/components/Avatar";
import { StateBlock } from "@/components/State";
import { TryAgain } from "@/components/StatePanels";
import { untilLabel, untilNow } from "@/lib/snooze";
import { getNav } from "@/nav/history";
import { getSnoozes } from "@/state/snoozes";
import { getIbWatches } from "@/state/ibWatches";
import { useStore } from "@/state/store";
import { WATCH_ON_INKBUNNY } from "./EmptyInbox";
import { learnedIcon } from "./IbArtist";
import { useToday } from "@/screens/snooze";

export function IbWatchRows({ only = false }: { only?: boolean }) {
  const watches = getIbWatches();
  const s = useStore(watches.store, (x) => x);
  const snoozes = useStore(getSnoozes().store, (m) => m);
  useToday();
  useEffect(() => void watches.ensure(), [watches]);
  if (s.status === "error")
    return (
      <div className="state-panel" role="alert" data-testid="ib-watch-error">
        <StateBlock mood="oops" size={96} head="Couldn't read who you watch" text="Inkbunny didn't answer." actions={<TryAgain onClick={() => void watches.ensure(true)} testId="ib-watch-retry" />} />
      </div>
    );
  if (s.status !== "ready")
    return (
      <div className="feed-list" aria-busy="true" data-testid="ib-watch-waiting">
        <span className="sr-only">Loading who you watch</span>
      </div>
    );
  if (s.watches.length === 0)
    return only ? (
      <StateBlock
        mood="snooze"
        head="You don't watch anyone on Inkbunny yet"
        text=""
        testId="ib-watch-none"
        actions={
          <a className="btn-tonal" href={WATCH_ON_INKBUNNY} target="_blank" rel="noopener noreferrer">
            Watch artists on Inkbunny ↗
          </a>
        }
      />
    ) : null;
  return (
    <>
      <ul className="list-group" data-testid="ib-watch-list">
        {s.watches.map((w) => {
          // asleep: Following leaves their posts out (UX "Snooze")
          const until = untilNow(snoozes, "ib", w.name);
          return (
          <li key={w.name} className="list-row artist-row" data-testid="ib-watch-row" data-artist={w.name}>
            <button type="button" className="artist-row-open" onClick={() => getNav().push({ screen: { kind: "ibArtist", name: w.name }, play: null })}>
              <Avatar seed={w.name.toLowerCase()} photo={learnedIcon(w.name)} className="row-mark" />
              <span className="row-text">
                <b>{w.name.replaceAll("_", " ")}</b>
                <small data-snoozed={until !== null || undefined}>
                  {until === null ? (
                    "Inkbunny"
                  ) : (
                    <>
                      Inkbunny · <span className="snz">Snoozed until {untilLabel(until)}</span>
                    </>
                  )}
                </small>
              </span>
            </button>
          </li>
          );
        })}
      </ul>
      <p className="list-foot" data-testid="ib-watch-count">
        You watch {s.watches.length} {s.watches.length === 1 ? "artist" : "artists"} on Inkbunny
      </p>
    </>
  );
}
