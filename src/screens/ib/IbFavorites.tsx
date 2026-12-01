"use client";

/**
 * Favorites with Inkbunny's side (`/favorites`, docs/inkbunny/UX.md §8): your favorites on Inkbunny, newest
 * favorited first, as the e621 screen shows its own. Inkbunny's stars (1 to 5) are not shown, and the heart always
 * sets 1 star (e6-sync's behaviour). Signed out: the needs-sign-in block with a gold Sign in. Empty: "No Inkbunny
 * favorites yet". In this chunk (`src/shell/lazy.ts`): only an Inkbunny-on Favorites on Inkbunny's chip loads it.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { StateBlock } from "@/components/State";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import { openIbSignIn } from "@/screens/actions";
import { onIbTag } from "./tags";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, Toolbar } from "@/screens/feedParts";
import { useScreen } from "@/shell/context";
import { getFavs } from "@/state/favs";
import { getFeeds } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getIbSession } from "@/state/ib";
import { useStore } from "@/state/store";
import { IbQueue } from "@/lib/ib/queue";
import { ibFavCount } from "@/state/favTotals";
import { IbChips } from "./IbChips";
import { useIbFeed } from "./useIbFeed";

/** The heart count this screen last saw, kept across its remounts: a heart given elsewhere since means the list is read again. */
let seenChanged: number | null = null;

export function IbFavoritesScreen({ banner }: { banner?: ReactNode }) {
  const { entry, visible } = useScreen();
  const { sheet } = useScreen();
  const user = useStore(getIbFlags().store, (f) => f.user);
  const [media, onMedia] = useState(DEFAULT_FILTERS.media);
  const spec = useMemo(() => (user ? { kind: "favs" as const, name: user, id: getIbSession().store.get().userId ?? undefined } : null), [user]);
  const feed = useIbFeed(spec, media);
  const [grid, setGrid] = useState(false);
  // Coming back after favoriting or unfavoriting anywhere: read the list again (as e621's does)
  useEffect(() => {
    if (!visible || !feed) return;
    const changed = getFavs().store.get().changedIb;
    if (seenChanged !== null && seenChanged !== changed) getFeeds().drop(feed.key);
    seenChanged = changed;
  }, [visible, feed]);
  const route = entry.route;
  const total = feed?.queue instanceof IbQueue ? feed.queue.total : null;
  useEffect(() => {
    if (user && total !== null) ibFavCount.set({ user, n: total });
  }, [user, total]);

  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        <Toolbar>{user && <GridToggle grid={grid} setGrid={setGrid} />}</Toolbar>
        <h1 tabIndex={-1} className="screen-title">
          Your favorites
        </h1>
        {!user ? (
          <StateBlock
            mood="wave"
            screen
            head="Your favorites live on Inkbunny"
            text="Sign in to Inkbunny to see your favorites"
            testId="needs-sign-in"
            actions={
              <button type="button" className="btn-gold" onClick={openIbSignIn} data-testid="ib-favorites-sign-in">
                Sign in
              </button>
            }
          />
        ) : (
          <>
            <IbChips media={media} onMedia={onMedia} />
            {banner}
            <FeedBody
              feed={feed}
              grid={grid}
              route={route}
              empty={(stats) =>
                media !== DEFAULT_FILTERS.media || stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 ? (
                  <StateBlock mood="look" screen head="No favorites match" text="Your filters, ratings or blacklist hide everything you favorited." testId="favorites-empty" />
                ) : (
                  <StateBlock mood="snooze" screen head="No Inkbunny favorites yet" text="Tap ♡ on a post to add one." testId="favorites-empty" />
                )
              }
              onTag={onIbTag}
            />
            <PlayFab feed={feed} route={route} />
            {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
          </>
        )}
      </div>
    </GridSet>
  );
}
