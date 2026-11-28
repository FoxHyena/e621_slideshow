"use client";

/**
 * The parts every ⋯ sheet shares (DESIGN.md "Sheets"): the context line under the grabber (an avatar,
 * a name, a footnote) and the "Open on e621" row.
 */
import { ExternalLink } from "lucide-react";
import Avatar from "@/components/Avatar";

/** The ⋯ sheet's context line: whose post or artist this sheet is about. */
export function SheetContext({ seed, title, line }: { seed: string; title: string; line: string }) {
  return (
    <div className="sheet-ctx">
      <Avatar seed={seed} className="post-avatar" />
      <span className="row-text">
        <b>{title}</b>
        <small>{line}</small>
      </span>
    </div>
  );
}

/** "Open on e621": a new tab, and the sheet closes behind it. */
export function OnE621({ href, close, testId }: { href: string; close: () => unknown; testId?: string }) {
  return (
    <a className="well-row" href={href} target="_blank" rel="noopener noreferrer" onClick={() => void close()} data-testid={testId}>
      <ExternalLink aria-hidden />
      <span>Open on e621</span>
      <small>e621.net</small>
    </a>
  );
}
