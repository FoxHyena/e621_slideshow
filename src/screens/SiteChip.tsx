"use client";

import type { CSSProperties } from "react";
import { getPrefs } from "@/state/prefs";
import type { ChipFeed, FeedSite } from "@/state/sources";

const LABEL: Record<FeedSite, string> = { e6: "e621", ib: "Inkbunny", both: "Both" };
const E6_IB: readonly FeedSite[] = ["e6", "ib"];

/**
 * The site chip of Following and Favorites (UX §16): e621 · Inkbunny, and Both when both are signed in (`chipSites`
 * says which). The segmented control's own markup (components/v6.tsx `Seg`), not its module: v6 would join the first load.
 */
export function SiteChip({ site, feed = "following", sites = E6_IB }: { site: FeedSite; feed?: ChipFeed; sites?: readonly FeedSite[] }) {
  const pick = (v: FeedSite) => getPrefs().setFeedChip(feed, v);
  return (
    <div className="ib-segs ib-site-chip">
      <div className="seg" role="radiogroup" aria-label="Site" data-testid={`${feed}-site`} style={{ "--i": Math.max(0, sites.indexOf(site)), "--n": sites.length } as CSSProperties}>
        <span className="seg-thumb" aria-hidden />
        {sites.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === site} onClick={() => pick(v)} data-value={v}>
            {LABEL[v]}
          </button>
        ))}
      </div>
    </div>
  );
}
