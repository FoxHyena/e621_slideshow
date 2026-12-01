"use client";

/**
 * The parts every ⋯ sheet shares (DESIGN.md "Sheets"): the context line under the grabber (an avatar,
 * a name, a footnote) and the "Open on e621" (or "Open on Inkbunny") row.
 */
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import Avatar from "@/components/Avatar";
import type { Site } from "@/lib/ib/ids";

/** The ⋯ sheet's context line: whose post or artist this sheet is about. */
export function SheetContext({ seed, title, line, photo, plain }: { seed: string; title: string; line: ReactNode; photo?: string | null; plain?: boolean }) {
  return (
    <div className="sheet-ctx">
      <Avatar seed={seed} photo={photo} className="post-avatar" />
      <span className="row-text">
        <b>{title}</b>
        <small data-plain={plain || undefined}>{line}</small>
      </span>
    </div>
  );
}

/** "Open on e621": a new tab, and the sheet closes behind it. */
export function OnE621({ href, close, testId, site = "e6" }: { href: string; close: () => unknown; testId?: string; site?: Site }) {
  return (
    <a className="well-row" href={href} target="_blank" rel="noopener noreferrer" onClick={() => void close()} data-testid={testId} data-site-link={site}>
      <ExternalLink aria-hidden />
      <span>Open on {site === "ib" ? "Inkbunny" : "e621"}</span>
      <small>{site === "ib" ? "inkbunny.net" : "e621.net"}</small>
    </a>
  );
}
