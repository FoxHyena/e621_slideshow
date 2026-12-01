import { useMemo } from "react";
import { bothFavorites, bothFeedKey, bothSearch, bothSearchKey, type BothEnv, type BothSearchEnv } from "@/lib/ib/bothFeeds";
import type { IbOrder } from "@/lib/ib/feeds";
import type { SearchSettings } from "@/lib/settings";
import { useShownFeed } from "@/screens/feedParts";
import { getFeeds, type Feed } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getIbSession } from "@/state/ib";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";

/**
 * Search on Both's live feed (S6): one text, both sites, in the registry like the others. Unlike Favorites it needs no account on
 * either side (Inkbunny is read as the guest, e621 anonymously), only e621's saved sign-in checked, so its key knows who asks.
 */
export function useBothSearch(text: string, order: IbOrder, media: SearchSettings["media"]): Feed | null {
  const session = useStore(getSession().store, (s) => s);
  const ratings = useStore(getPrefs().store, (p) => p.search.ratings);
  const ibUser = useStore(getIbFlags().store, (f) => f.user);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const env: BothSearchEnv | null = session.ready ? { text, order, ratings, media, e6: { creds: session.creds, user: session.user }, ib: { user: ibUser } } : null;
  const key = env ? bothSearchKey(env) : null;
  const feed = useMemo(
    () => (env ? bothSearch(reg, env) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the env; `generation` re-asks after the registry dropped feeds
    [reg, key, generation],
  );
  useShownFeed(feed);
  return feed;
}

/**
 * Both's live feed for this screen, like `useIbFeed`: built in the registry under a key that names both accounts,
 * your ratings and the media chip, tied to the screen so the player over it finds it. Null until e621's sign-in
 * is checked and both accounts are signed in (Both is only offered then, UX §16).
 */
export function useBothFavorites(media: SearchSettings["media"]): Feed | null {
  const session = useStore(getSession().store, (s) => s);
  const ratings = useStore(getPrefs().store, (p) => p.search.ratings);
  const ibUser = useStore(getIbFlags().store, (f) => f.user);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const ready = session.ready && !!session.creds && !!session.user && !!ibUser;
  const env: BothEnv | null = ready ? { ratings, media, e6: { creds: session.creds, user: session.user }, ib: { user: ibUser!, id: getIbSession().store.get().userId ?? undefined } } : null;
  const key = env ? bothFeedKey("favorites", env) : null;
  const feed = useMemo(
    () => (env ? bothFavorites(reg, env) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the env; `generation` re-asks after the registry dropped feeds
    [reg, key, generation],
  );
  useShownFeed(feed);
  return feed;
}
