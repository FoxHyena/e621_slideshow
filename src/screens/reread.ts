import { useEffect } from "react";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { useScreen } from "@/shell/context";
import { getFavs, type FavState } from "@/state/favs";
import { getFeeds, type Feed } from "@/state/feeds";

/** The heart count each list was read at. Kept by list, not by screen, so a list the registry kept over a visit elsewhere is known to be old. */
const readAt = new WeakMap<SlideQueue, number>();

/**
 * Favorites (each site's and Both): coming back after favoriting or unfavoriting anywhere reads the list again, beside the one on
 * show, which stays with the reader's place until then (or for good, if it can't be read: the next visit asks again). While you're
 * here a removed favorite stays (dimmed heart) so nothing vanishes under you. `count`: which site's hearts this list shows.
 */
export function useReread(feed: Feed | null, count: (s: FavState) => number) {
  const { visible } = useScreen();
  useEffect(() => {
    if (!visible || !feed) return;
    const now = count(getFavs().store.get());
    const was = readAt.get(feed.queue);
    if (was === undefined) readAt.set(feed.queue, now);
    else if (was !== now) void getFeeds().renew(feed, { swapped: (next) => readAt.set(next.queue, now) });
  }, [visible, feed]); // eslint-disable-line react-hooks/exhaustive-deps -- `count` is one of three constants
}
