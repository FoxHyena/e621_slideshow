"use client";

import { useEffect } from "react";
import { StateBlock } from "@/components/State";
import { getNav } from "@/nav/history";
import { getIbWatches } from "@/state/ibWatches";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";

/** Where watching happens: Inkbunny itself (watching from the app is Tier 3). */
export const WATCH_ON_INKBUNNY = "https://inkbunny.net/";

/**
 * An empty inbox (UX §7): you watch no one ("You don't watch anyone on Inkbunny yet", with the way to
 * Inkbunny), or the artists you watch posted nothing since you looked (with their count, once the list is known).
 */
export function EmptyInbox() {
  const watches = getIbWatches();
  const s = useStore(watches.store, (x) => x);
  useEffect(() => void watches.ensure(), [watches]);
  if (s.status === "ready" && s.watches.length === 0)
    return (
      <StateBlock
        mood="snooze"
        screen
        head="You don't watch anyone on Inkbunny yet"
        text=""
        testId="following-empty"
        actions={
          <a className="btn-tonal" href={WATCH_ON_INKBUNNY} target="_blank" rel="noopener noreferrer" data-testid="following-watch-on-ib">
            Watch artists on Inkbunny ↗
          </a>
        }
      />
    );
  const n = s.status === "ready" ? s.watches.length : 0;
  // until the list is known (or if it can't be read) nothing is said about who you watch
  const text = s.status !== "ready" ? "Nothing new since you looked." : n === 1 ? "The artist you watch hasn't posted since you looked." : `None of the ${n} artists you watch posted since you looked.`;
  return (
    <StateBlock
      mood="snooze"
      screen
      head="No new submissions"
      text={text}
      testId="following-empty"
      actions={
        <button
          type="button"
          className="btn-tonal"
          onClick={() => {
            // the inbox is Inkbunny's: its Search is too, whatever the Search was left on
            getPrefs().setSearchSite("ib");
            getNav().push({ screen: { kind: "search" }, play: null });
          }}
        >
          Find more artists
        </button>
      }
    />
  );
}
