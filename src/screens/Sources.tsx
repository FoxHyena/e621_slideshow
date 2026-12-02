"use client";

/**
 * Settings › Sources (docs/inkbunny/UX.md §1): which sites the app shows, and Inkbunny's own sign-in on
 * its own row, apart from e621's (owner, 2026-11-29). In Settings' chunk; none of Inkbunny's code is in
 * it. The sign-in state is read from `ibFlags` (first load); the sheet and the sign-out come from the
 * Inkbunny chunk, loaded when they are asked for. Turning Inkbunny off is not signing out.
 */
import { ChevronRight, Globe, KeyRound, Layers, LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { SwitchRow } from "@/components/v6";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { getIbFlags } from "@/state/ibFlags";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { openIbSignIn } from "./actions";
import { CANT_LOAD_INKBUNNY, ensureInkbunnyOn, fading, rows, turnInkbunnyOff, turnOnState } from "./ibTurnOn";

export function Sources() {
  const flags = getIbFlags();
  const { on, user, hearts } = useStore(flags.store, (f) => f);
  const { busy, failed } = useStore(turnOnState, (s) => s);
  const fade = useStore(fading, (f) => f);
  const e6SignedIn = useStore(getSession().store, (s) => !!s.creds && !!s.user && !s.link);
  // who the "Sign out of Inkbunny?" question is about: it ends with that sign-in, not carried to the next
  const [asked, setAsked] = useState<string | null>(null);
  const asking = user !== null && asked === user;
  const setAsking = (v: boolean) => setAsked(v ? user : null);
  const [leaving, setLeaving] = useState(false);
  // a failed turn-on says so under the switch; an earlier one's footnote isn't this page's
  useEffect(() => {
    rows.count++;
    turnOnState.set((x) => (x.failed ? { ...x, failed: false } : x));
    return () => void rows.count--;
  }, []);

  const signOut = async () => {
    setLeaving(true);
    try {
      await (await ibCore()).getIbSession().signOut();
    } catch {
      toast("Couldn't sign out of Inkbunny. Check your connection and try again.", { id: "ib-sign-out" });
    } finally {
      setLeaving(false);
      setAsking(false);
    }
  };

  return (
    <>
      <ul className="list-group" data-flat aria-label="Sites">
        <li>
          <div className="list-row" data-testid="sources-e6">
            <span className="row-well" aria-hidden>
              <Globe />
            </span>
            <span className="row-text">
              <b>e621</b>
            </span>
            <span className="row-value">Always on</span>
          </div>
        </li>
        <li>
          <SwitchRow
            icon={
              <span className="row-well" aria-hidden>
                <Layers />
              </span>
            }
            title="Inkbunny"
            on={(on && !fade) || busy}
            disabled={busy}
            set={(v) => (v ? void ensureInkbunnyOn() : turnInkbunnyOff())}
            testId="sources-ib-switch"
          />
        </li>
      </ul>
      {/* outside the label, so a screen reader announces a failure when it appears */}
      <p className="group-note" aria-live="polite" data-warn={failed || undefined} data-testid="sources-foot">
        <span>{failed ? CANT_LOAD_INKBUNNY : "Inkbunny is a separate art site. Its posts come through this app. e621 stays on: For You needs it."}</span>
      </p>

      {user ? (
        // (a sign-out from elsewhere, a session that died, ends the question: it is only asked of a sign-in)
        <>
          <div className="list-group" data-flat role="group" aria-label="Inkbunny account">
            <div className="list-row" data-account="" data-asking={asking || undefined} data-testid="sources-ib-account">
              <Avatar seed={user} className="row-mark-l" />
              <span className="row-text">
                {asking ? (
                  <>
                    <b>Sign out of Inkbunny?</b>
                    <small>Your e621 sign-in stays.</small>
                  </>
                ) : (
                  <>
                    <b data-testid="sources-ib-name">{user}</b>
                    <small>{hearts === "open" ? "Reading only" : "Signed in"}</small>
                  </>
                )}
              </span>
              {asking ? (
                <>
                  <button type="button" className="btn-tonal" data-size="compact" disabled={leaving} onClick={() => setAsking(false)} data-testid="sources-ib-keep">
                    Cancel
                  </button>
                  <button type="button" className="btn-tonal" data-size="compact" disabled={leaving} aria-busy={leaving || undefined} onClick={() => void signOut()} data-testid="sources-ib-signout-confirm">
                    Sign out
                  </button>
                </>
              ) : (
                <button type="button" className="btn-tonal" data-size="compact" aria-label="Sign out of Inkbunny" onClick={() => setAsking(true)} data-testid="sources-ib-signout">
                  Sign out
                </button>
              )}
            </div>
          </div>
          {hearts === "open" && (
            <ul className="list-group" data-flat>
              <li>
                <button type="button" className="list-row" onClick={openIbSignIn} data-testid="sources-ib-reading">
                  <span className="row-well" aria-hidden>
                    <KeyRound />
                  </span>
                  <span className="row-text">
                    <b>Sign in again</b>
                    <small>Until then, hearts open Inkbunny</small>
                  </span>
                  <ChevronRight aria-hidden className="row-chev" />
                </button>
              </li>
            </ul>
          )}
          {/* S3b, UX §17: the favorites feed For You through the e621 posts they match; only while Inkbunny is on, for it is then used */}
          {on && (
            <p className="group-note" data-testid="sources-foryou-note" style={{ textWrap: "balance" }}>
              <span>Your Inkbunny favorites that are also on e621 help For You.</span>
            </p>
          )}
          {/* Watch from the app (QUESTIONS Q11 rule 4): said once, here; a watch shows no extra toast for it */}
          {on && hearts !== "open" && (
            <p className="group-note" data-testid="sources-watch-note">
              <span>A watch you make here is public on Inkbunny, as one made there is.</span>
            </p>
          )}
          {/* S4, UX §16: both signed in is what turns Both on in Following and Favorites */}
          {on && (
            <p className="group-note" data-testid="sources-both-note">
              <span>{e6SignedIn ? "Following and Favorites can show both sites together: pick Both on the site switch. There, a heart on a post found on both sites favorites it on both." : "Sign in to e621 too, and Following and Favorites can show both sites together."}</span>
            </p>
          )}
          {!on && <p className="group-note"><span>Turning Inkbunny off doesn&rsquo;t sign you out.</span></p>}
        </>
      ) : (
        on && (
          <div className="list-group" role="group" aria-label="Inkbunny account">
            <div className="list-row" data-testid="sources-ib-guest">
              <span className="row-well" aria-hidden>
                <LogIn />
              </span>
              <span className="row-text">
                <b>Sign in to Inkbunny</b>
                <small>Inbox, favorites and hearts</small>
              </span>
              <button type="button" className="btn-gold" data-size="compact" onClick={openIbSignIn} data-testid="sources-ib-signin">
                Sign in
              </button>
            </div>
          </div>
        )
      )}
    </>
  );
}
