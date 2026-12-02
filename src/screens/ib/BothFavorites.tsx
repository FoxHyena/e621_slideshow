"use client";

/**
 * Favorites on Both (`/favorites`, docs/inkbunny/UX.md §8, §10; PLAN P8): your e621 and Inkbunny favorites in one
 * list, newest uploaded first (neither site says when you favorited across the two, so this is the one order it has;
 * the order chip says so). A cross-post shows once, as the e621 post. One site failing is a row, not an empty screen.
 * In the Inkbunny chunk (`src/shell/lazy.ts`): only a Favorites on Both's chip loads it.
 */
import { useEffect, useState } from "react";
import { StateBlock } from "@/components/State";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import { MergedQueue } from "@/lib/ib/merge";
import { IbQueue } from "@/lib/ib/queue";
import { onSiteTag } from "./tags";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, Toolbar } from "@/screens/feedParts";
import { useScreen } from "@/shell/context";
import { getFavs } from "@/state/favs";
import { getArtists } from "@/state/artists";
import { getFeeds } from "@/state/feeds";
import { bothFavLine, ibFavCount } from "@/state/favTotals";
import { getIbFlags } from "@/state/ibFlags";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { BothRow } from "./BothRow";
import { IbChips } from "./IbChips";
import { useBothFavorites } from "./useBothFeed";

/** The heart count this screen last saw, kept across its remounts: a heart given elsewhere since means the list is read again. */
let seenChanged: number | null = null;

export function BothFavoritesScreen() {
  const { entry, visible, sheet } = useScreen();
  const [media, onMedia] = useState(DEFAULT_FILTERS.media);
  const feed = useBothFavorites(media);
  useStore(feed?.version ?? getFeeds().generation, (v) => v);
  const [grid, setGrid] = useState(false);
  useEffect(() => {
    if (!visible || !feed) return;
    const { changed: e6, changedIb } = getFavs().store.get();
    const changed = e6 + changedIb;
    if (seenChanged !== null && seenChanged !== changed) getFeeds().drop(feed.key);
    seenChanged = changed;
  }, [visible, feed]);
  const route = entry.route;
  const q = feed?.queue instanceof MergedQueue ? feed.queue : null;
  // the count line (S5): what each site holds; Inkbunny's is known once its first page is in
  const ibUser = useStore(getIbFlags().store, (f) => f.user);
  const ibQ = q?.child("ib");
  const ibTotal = ibQ instanceof IbQueue ? ibQ.total : null;
  useEffect(() => {
    if (ibTotal !== null) ibFavCount.set({ user: ibUser, n: ibTotal });
  }, [ibTotal, ibUser]);
  const me = useStore(getSession().store, (x) => x.user?.name ?? null);
  const e6Count = useStore(getArtists().store, (a) => (me && a.user === me ? a.favorites : 0));
  const line = bothFavLine(e6Count, ibTotal);

  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        <Toolbar>
          <GridToggle grid={grid} setGrid={setGrid} />
        </Toolbar>
        <h1 tabIndex={-1} className="screen-title">
          Your favorites
        </h1>
        {line && (
          <p className="ib-note" data-testid="both-fav-count">
            {line}
          </p>
        )}
        <IbChips media={media} onMedia={onMedia} fixedOrder="Newest uploads" />
        {q && <BothRow failures={q.failures} retry={() => q.retry()} lift={() => q.lift("ib")} />}
        <FeedBody
          feed={feed}
          grid={grid}
          route={route}
          empty={(stats) =>
            media !== DEFAULT_FILTERS.media || stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 ? (
              <StateBlock mood="look" screen head="No favorites match" text="Your filters, ratings or blacklist hide everything you favorited." testId="favorites-empty" />
            ) : (
              <StateBlock mood="snooze" screen head="No favorites yet" text="Tap the heart on a post and it shows up here." testId="favorites-empty" />
            )
          }
          onTag={onSiteTag}
        />
        <PlayFab feed={feed} route={route} />
        {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
      </div>
    </GridSet>
  );
}
