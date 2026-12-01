"use client";

/**
 * What a screen says when an ask for one Inkbunny submission (a comic page, a link to the viewer) failed,
 * found nothing, or finds it blocked: UX §11 and §12's words, in one place so the screens agree. The
 * failure's panel is the feed's (`SitePanel`, by cause); Open on Inkbunny is always offered.
 */
import { ExternalLink } from "lucide-react";
import type { QueueCause } from "@/lib/slideshow/queue";
import { ibPageUrl } from "@/lib/ib/ids";
import { StateBlock } from "./State";
import { SitePanel } from "./StatePanels";

/** The lane's wait after "slow down", counted on the busy panel (30 s). */
const BUSY_MS = 30_000;

/** A failed ask as a screen keeps it: the lane's words and cause (`IbError.kind`; "rid" can't happen on a submission). */
export interface IbAskError {
  message: string;
  cause: QueueCause;
}

/** An error thrown by the lane as the cause a panel picks its words by. */
export function askError(e: unknown): IbAskError {
  const kind = (e as { kind?: unknown } | null)?.kind;
  const cause: QueueCause = kind === "busy" || kind === "off" || kind === "unreachable" || kind === "signed-out" ? kind : "bug";
  return { message: e instanceof Error ? e.message : "Something went wrong", cause };
}

export function OpenOnInkbunny({ sub }: { sub: number }) {
  return (
    <a className="btn-quiet" href={ibPageUrl(sub)} target="_blank" rel="noopener" data-testid="open-on-inkbunny">
      <ExternalLink aria-hidden /> Open on Inkbunny
    </a>
  );
}

/** The ask failed: the words for its cause (off has no button; busy counts down with Try now), and Open on Inkbunny. */
export function IbAskFailed({ sub, error, until, onRetry, onNow }: { sub: number; error: IbAskError; until?: number | null; onRetry: () => void; onNow: () => void }) {
  return (
    <div className="ib-ask" data-testid="ib-ask-failed">
      <SitePanel cause={error.cause} waitMs={BUSY_MS} until={until} onNow={onNow} onRetry={onRetry} row={false} />
      <div className="state-acts">
        <OpenOnInkbunny sub={sub} />
      </div>
    </div>
  );
}

/** Inkbunny has no such submission (UX §11). */
export function IbMissing({ sub, testId = "ib-missing" }: { sub: number; testId?: string }) {
  return (
    <StateBlock mood="look" screen head="This post isn't on Inkbunny" text="It was deleted, or the link is wrong." testId={testId} actions={<OpenOnInkbunny sub={sub} />} />
  );
}

/** Why a post's pictures aren't shown (`ib.blocked`), in UX §11's words. */
export function ibBlockedWords(kind: "guest" | "friends" | "hidden" | undefined, what: "post" | "page" = "post"): string {
  if (kind === "guest") return `Sign in to Inkbunny to see this ${what}`;
  if (kind === "friends") return "Only the artist's friends can see this";
  return `This ${what} is hidden on Inkbunny`;
}

/** Where a blocked post stands, for the comic page: the words and Open on Inkbunny. The compact Sign in comes with S2's sign-in. */
export function IbBlocked({ sub, kind }: { sub: number; kind: "guest" | "friends" | "hidden" | undefined }) {
  return <StateBlock mood="look" size={96} head={ibBlockedWords(kind)} text="" testId="ib-blocked" actions={<OpenOnInkbunny sub={sub} />} />;
}
