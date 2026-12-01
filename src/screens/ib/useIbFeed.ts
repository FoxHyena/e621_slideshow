import { useMemo } from "react";
import { ibFeed, ibFeedKey, type IbFeedSpec } from "@/lib/ib/feeds";
import type { SearchSettings } from "@/lib/settings";
import { getFeeds, type Feed } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { useShownFeed } from "@/screens/feedParts";

/**
 * The live Inkbunny feed for this screen, like `useFeed` (feedParts.tsx): built in the registry under a
 * key that names everything that changes its posts (the spec, your ratings, the media chip, who you read
 * as: the guest, until S2), tied to the screen so the player over it finds it.
 */
export function useIbFeed(spec: IbFeedSpec | null, media: SearchSettings["media"], hideFaved = false): Feed | null {
  const ratings = useStore(getPrefs().store, (p) => p.search.ratings);
  const user = useStore(getIbFlags().store, (f) => f.user);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const key = spec ? ibFeedKey(spec, { ratings, media, user, hideFaved }) : null;
  const feed = useMemo(
    () => (spec ? ibFeed(reg, spec, { ratings, media, user, hideFaved }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the spec; `generation` re-asks after the registry dropped feeds
    [reg, key, generation],
  );
  useShownFeed(feed);
  return feed;
}
