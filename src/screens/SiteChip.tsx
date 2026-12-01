"use client";

import type { CSSProperties } from "react";
import { getPrefs } from "@/state/prefs";
import type { ChipFeed, FeedSite } from "@/state/sources";

/** e621 · Inkbunny, when Inkbunny is on (UX §16). TODO(S4): Both joins it. */
const SITES: { value: FeedSite; label: string }[] = [
  { value: "e6", label: "e621" },
  { value: "ib", label: "Inkbunny" },
];

/** The site chip of Following and Favorites. The segmented control's own markup (components/v6.tsx `Seg`), not its module: v6 would join the first load. */
export function SiteChip({ site, feed = "following" }: { site: FeedSite; feed?: ChipFeed }) {
  const pick = (v: FeedSite) => getPrefs().setFeedChip(feed, v);
  return (
    <div className="ib-segs ib-site-chip">
      <div className="seg" role="radiogroup" aria-label="Site" data-testid={`${feed}-site`} style={{ "--i": site === "ib" ? 1 : 0, "--n": SITES.length } as CSSProperties}>
        <span className="seg-thumb" aria-hidden />
        {SITES.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === site} onClick={() => pick(o.value)} data-value={o.value}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
