"use client";

/**
 * Screens that land in later slices (ENGINEERING.md §11). Each has its real heading, so
 * navigation, focus and Back can be tested now; the content arrives with its slice.
 */
import { ChevronLeft, ExternalLink } from "lucide-react";
import { StateBlock } from "@/components/State";
import type { ReactNode } from "react";
import type { SettingsSection } from "@/nav/routes";

export const SECTION_LABEL: Record<SettingsSection, string> = {
  account: "Account",
  content: "Content",
  sources: "Sources",
  slideshow: "Slideshow",
  "for-you": "For You",
  app: "App",
};

export function Frame({ title, onBack, children }: { title: string; onBack?: () => void; children?: ReactNode }) {
  return (
    <div className="screen-frame">
      <div className="screen-toolbar">
        {onBack && (
          <button type="button" className="toolbar-circle" aria-label="Back" onClick={onBack}>
            <ChevronLeft aria-hidden />
          </button>
        )}
      </div>
      <h1 tabIndex={-1} className="screen-title">
        {title}
      </h1>
      {children}
    </div>
  );
}

/**
 * An `/ib-post`, `/ib-comic` or `/ib-artist` link in a build without Inkbunny (`NEXT_PUBLIC_IB_WORKER` unset, as
 * in production before launch; docs/inkbunny/UX.md §13): the way out is Inkbunny itself. No Inkbunny code loads.
 */
export function IbUnavailableScreen({ href, onBack }: { href: string | null; onBack: () => void }) {
  return (
    <div className="screen-frame">
      <div className="head-row">
        <button type="button" className="toolbar-circle" aria-label="Back" onClick={onBack}>
          <ChevronLeft aria-hidden />
        </button>
      </div>
      <StateBlock
        mood="look"
        screen
        head="Inkbunny isn't available on this site yet"
        text="This link is to a post or an artist on Inkbunny."
        testId="ib-unavailable"
        actions={
          href && (
            <a className="btn-tonal" href={href} target="_blank" rel="noopener" data-testid="ib-unavailable-open">
              <ExternalLink aria-hidden className="state-icon" />
              Open on Inkbunny
            </a>
          )
        }
      />
    </div>
  );
}

export function NotFoundScreen({ path, onHome }: { path: string; onHome: () => void }) {
  return (
    <Frame title="Page not found">
      <p className="screen-note">
        There&rsquo;s nothing at <span className="break-all text-fg">{path}</span>.
      </p>
      <button type="button" className="btn-gold mt-6" onClick={onHome}>
        Go to Following
      </button>
    </Frame>
  );
}
