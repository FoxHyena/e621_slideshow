"use client";

import { SiteMark } from "@/components/SiteMark";
import type { Site } from "@/lib/ib/ids";

const NAME = { e6: "e621", ib: "Inkbunny" } as const;

/**
 * A site that is still coming, on Both (DESIGN.md "A site that is still coming, on Both"): a chip at the right end of the status line,
 * the late site's mark, its name and a small ring. It shows only after the 1.5 s Both already waits. A status, not a button: read
 * once, politely, as "Loading Inkbunny". It is on the line's own height, so nothing moves.
 */
export function LateChip({ site }: { site: Site }) {
  return (
    <span className="late-chip" role="status" aria-label={`Loading ${NAME[site]}`} data-testid="both-loading" data-site-late={site}>
      <SiteMark site={site} />
      <span aria-hidden>{NAME[site]}</span>
      <span className="late-chip-spin" aria-hidden />
    </span>
  );
}
