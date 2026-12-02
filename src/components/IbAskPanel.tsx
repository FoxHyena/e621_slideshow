"use client";

/**
 * What a screen says when an ask for one Inkbunny submission (a comic page, a link to the viewer) failed,
 * found nothing, or finds it blocked: UX §11 and §12's words, in one place so the screens agree. The
 * failure's panel is the feed's (`SitePanel`, by cause); Open on Inkbunny is always offered.
 */
import { Ban, ExternalLink, Lock } from "lucide-react";
import { useEffect } from "react";
import type { QueueCause } from "@/lib/slideshow/queue";
import { ibPageUrl } from "@/lib/ib/ids";
import { getIbFlags } from "@/state/ibFlags";
import { useStore } from "@/state/store";
import { openIbSignIn } from "@/screens/actions";
import { StateBlock } from "./State";
import { SitePanel } from "./StatePanels";

/** The lane's wait after "slow down", counted on the busy panel (30 s). */
const BUSY_MS = 30_000;

/** A failed ask as a screen keeps it: the lane's words and cause (`IbError.kind`; "rid" can't happen on a submission). */
export interface IbAskError {
  message: string;
  cause: QueueCause;
  /** busy: when the lane's wait ends (ms since the epoch), so the countdown follows this answer's own wait */
  until?: number | null;
  /** a number for each answer, so a second busy answer is a new panel with its own countdown */
  n: number;
}

/** Busy answers in a row a screen asks again by itself for; then it waits for Try now. */
export const BUSY_AUTO_MAX = 5;
/** Whether a screen that has had `runs` busy answers in a row still asks again by itself. */
export const autoAllowed = (runs: number) => runs < BUSY_AUTO_MAX;

/**
 * After a busy answer, ask again when the lane's wait is up (a second at least; 30 s when it isn't known), if
 * the screen still does so by itself (`auto`). Nothing for any other cause. Returns what stops the timer.
 */
export function scheduleBusyRetry(error: IbAskError, auto: boolean, retry: () => void, now = Date.now()): () => void {
  if (error.cause !== "busy" || !auto) return () => {};
  const t = setTimeout(retry, error.until ? Math.max(1000, error.until - now) : BUSY_MS);
  return () => clearTimeout(t);
}
let answers = 0;

/** An error thrown by the lane as the cause a panel picks its words by. */
export function askError(e: unknown, until?: number | null): IbAskError {
  const kind = (e as { kind?: unknown } | null)?.kind;
  const cause: QueueCause = kind === "busy" || kind === "off" || kind === "unreachable" || kind === "signed-out" ? kind : "bug";
  // a lane that isn't paused says 0: no wait to count to
  return { message: e instanceof Error ? e.message : "Something went wrong", cause, until: until || null, n: ++answers };
}

/**
 * The way out to Inkbunny (DESIGN.md "States"): a 44 button with its 18 icon inline, to a submission (`sub`) or any Inkbunny page
 * (`href`, an artist's). Quiet under a state's main action (Try now, Try again); `tonal` where it is the state's only action,
 * since a quiet button never stands alone (DESIGN.md "Buttons", Quiet).
 */
export function OpenOnInkbunny({ sub, href, tonal = false }: { sub?: number; href?: string; tonal?: boolean }) {
  return (
    <a className={tonal ? "btn-tonal" : "btn-quiet"} href={href ?? ibPageUrl(sub ?? 0)} target="_blank" rel="noopener" data-testid="open-on-inkbunny">
      <ExternalLink aria-hidden className="state-icon" />
      Open on Inkbunny
    </a>
  );
}

/** The ask failed: the words for its cause (off has no button; busy counts down with Try now), and Open on Inkbunny. */
export function IbAskFailed({ sub, error, auto = true, onRetry, onNow }: { sub: number; error: IbAskError; auto?: boolean; onRetry: () => void; onNow: () => void }) {
  // busy: ask again by itself when the lane's wait is up (as a feed does), unless the screen has had enough of them
  // one timer per answer
  useEffect(() => scheduleBusyRetry(error, auto, onRetry), [error.n]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ib-ask ib-ask-hit" data-testid="ib-ask-failed">
      {/* keyed by the answer: a second busy answer counts its own wait */}
      <SitePanel key={error.n} cause={error.cause} waitMs={BUSY_MS} until={error.until} onNow={onNow} onRetry={onRetry} row={false} extra={(lone) => <OpenOnInkbunny sub={sub} tonal={lone} />} />
    </div>
  );
}

/** Inkbunny has no such submission (UX §11). */
export function IbMissing({ sub, testId = "ib-missing" }: { sub: number; testId?: string }) {
  return (
    <div className="ib-ask-hit">
      <StateBlock mood="look" screen head="This post isn't on Inkbunny" text="It was deleted, or the link is wrong." testId={testId} actions={<OpenOnInkbunny sub={sub} tonal />} />
    </div>
  );
}

/** Whether a member is signed in to Inkbunny (a guest has no settings of their own: Inkbunny's defaults hide a post from them). */
export function useIbMember(): boolean {
  return useStore(getIbFlags().store, (f) => f.user !== null);
}

/**
 * Why a post's pictures aren't shown (`ib.blocked`), in UX §11's words. "hidden" is Inkbunny's own filter for the viewer
 * (ratings, and maybe blocked keywords or users): a member's settings, a guest's defaults, so the words follow who is asking.
 */
export function ibBlockedWords(kind: "guest" | "friends" | "hidden" | undefined, what: "post" | "page" = "post", member = true): string {
  if (kind === "guest") return `Sign in to Inkbunny to see this ${what}`;
  if (kind === "friends") return "Only the artist's friends can see this";
  if (kind === "hidden" && !member) return `Inkbunny hides this ${what} from guests`;
  // it is there, and the viewer can change the setting there; not "isn't on Inkbunny"
  return RATED_OUT;
}

/** A submission the member's own Inkbunny settings hide (`ib.blocked` "hidden"). */
export const RATED_OUT = "Hidden by your Inkbunny settings";
const RATED_OUT_LINE = "Change them on Inkbunny to see it.";

/**
 * A submission Inkbunny's filter hides from this viewer: for a member, their settings (Open on Inkbunny, where they are);
 * for a guest, Inkbunny's defaults (compact Sign in, as the guest-blocked well has, and Open on Inkbunny).
 */
export function IbRatedOut({ sub, testId = "ib-rated-out" }: { sub: number; testId?: string }) {
  const member = useIbMember();
  return (
    <div className="ib-ask-hit">
      <StateBlock
        mood="look"
        screen
        head={ibBlockedWords("hidden", "post", member)}
        text={member ? RATED_OUT_LINE : "Sign in to see it."}
        testId={testId}
        actions={
          <>
            {!member && (
              <button type="button" className="btn-tonal" data-size="compact" onClick={openIbSignIn} data-testid="rated-ib-sign-in">
                Sign in
              </button>
            )}
            <OpenOnInkbunny sub={sub} tonal={member} />
          </>
        }
      />
    </div>
  );
}

/** Where a blocked post stands, for the comic page: the words and Open on Inkbunny. The compact Sign in comes with S2's sign-in. */
export function IbBlocked({ sub, kind }: { sub: number; kind: "guest" | "friends" | "hidden" | undefined }) {
  const member = useIbMember();
  const text = kind === "guest" ? "Inkbunny hides it from guests." : kind === "friends" ? "Inkbunny shows it to their friends only." : kind === "hidden" ? (member ? RATED_OUT_LINE : "Sign in to see it.") : "";
  // the post page's lock well, so a locked post says it the same way on both screens (round 2, #7)
  return (
    <div className="post-gate" data-site="ib" data-testid="ib-blocked">
      {kind === "hidden" ? <Ban aria-hidden /> : <Lock aria-hidden />}
      <b>{ibBlockedWords(kind, "post", member)}</b>
      {text && <small>{text}</small>}
      <OpenOnInkbunny sub={sub} tonal />
    </div>
  );
}
