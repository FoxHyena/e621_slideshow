"use client";

/**
 * The heart pill in Reading only (UX §9): an outlined link that opens the post on Inkbunny, keeping the count and a
 * filled glyph if the post is already favorited. In the Inkbunny chunk: the first load carries none of it.
 */
import { Heart } from "lucide-react";
import { compact } from "@/lib/feed/format";
import { ibPageUrl } from "@/lib/ib/ids";
import { readingOnlyTap } from "@/lib/ib/heart";

export function IbOpenPill({ sub, faved, count }: { sub: number; faved: boolean; count: number }) {
  return (
    <a
      className="fav-pill fav-pill-out"
      href={ibPageUrl(sub)}
      target="_blank"
      rel="noopener noreferrer"
      data-faved={faved || undefined}
      data-open
      aria-label={`Open on Inkbunny (opens in a new tab), ${compact(count)} favorites${faved ? ", favorited" : ""}`}
      data-testid="card-fav"
      onClick={() => readingOnlyTap()}
    >
      <Heart aria-hidden />
      <span>{compact(count)}</span>
      <span className="fav-open">
        Open<span className="fav-open-on"> on Inkbunny</span> ↗
      </span>
    </a>
  );
}
