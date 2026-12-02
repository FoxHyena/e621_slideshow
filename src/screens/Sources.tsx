"use client";

/**
 * Settings › Sources (docs/inkbunny/UX.md §1): which sites the app shows, and the Inkbunny switch. Both
 * sign-ins live on the Account page (owner, 2026-12-01: "A. One list"); while Inkbunny is on, one row
 * here says who is signed in and opens Account. In Settings' chunk; none of Inkbunny's code is in it.
 * The sign-in state is read from `ibFlags` (first load). Turning Inkbunny off is not signing out.
 */
import { ChevronRight } from "lucide-react";
import { useEffect } from "react";
import { SiteMark } from "@/components/SiteMark";
import { SwitchRow } from "@/components/v6";
import { getNav } from "@/nav/history";
import { getIbFlags } from "@/state/ibFlags";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { CANT_LOAD_INKBUNNY, ensureInkbunnyOn, fading, rows, turnInkbunnyOff, turnOnState } from "./ibTurnOn";

export function Sources() {
  const flags = getIbFlags();
  const { on, user, hearts } = useStore(flags.store, (f) => f);
  const { busy, failed } = useStore(turnOnState, (s) => s);
  const fade = useStore(fading, (f) => f);
  const e6SignedIn = useStore(getSession().store, (s) => !!s.creds && !!s.user && !s.link);
  // a failed turn-on says so under the switch; an earlier one's footnote isn't this page's
  useEffect(() => {
    rows.count++;
    turnOnState.set((x) => (x.failed ? { ...x, failed: false } : x));
    return () => void rows.count--;
  }, []);

  return (
    <>
      <ul className="list-group" data-flat aria-label="Sites">
        <li>
          <div className="list-row" data-testid="sources-e6">
            <span className="row-well" aria-hidden>
              <SiteMark site="e6" />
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
                <SiteMark site="ib" />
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

      {/* the sign-in itself is on Account (owner, 2026-12-01); this row says who and goes there */}
      {(on || user !== null) && (
        <ul className="list-group" data-flat aria-label="Inkbunny sign-in">
          <li>
            <button type="button" className="list-row" onClick={() => getNav().push({ screen: { kind: "settings", section: "account" }, play: null }, { from: "settings" })} data-testid="sources-ib-account">
              <span className="row-text">
                <b>Inkbunny sign-in</b>
                <small data-testid="sources-ib-name">{user ?? "Not signed in"}</small>
              </span>
              <span className="row-value">Account</span>
              <ChevronRight aria-hidden className="row-chev" />
            </button>
          </li>
        </ul>
      )}
      {/* S3b, UX §17: the favorites feed For You through the e621 posts they match; only while Inkbunny is on, for it is then used */}
      {user && on && (
        <p className="group-note" data-testid="sources-foryou-note">
          <span>Your Inkbunny favorites that are also on e621 help For You.</span>
        </p>
      )}
      {/* Watch from the app (QUESTIONS Q11 rule 4): said once, here; a watch shows no extra toast for it */}
      {user && on && hearts !== "open" && (
        <p className="group-note" data-testid="sources-watch-note">
          <span>A watch you make here is public on Inkbunny, as one made there is.</span>
        </p>
      )}
      {/* S4, UX §16: both signed in is what turns Both on in Following and Favorites */}
      {user && on && (
        <p className="group-note" data-testid="sources-both-note">
          <span>{e6SignedIn ? "Following and Favorites can show both sites together: pick Both on the site switch. There, a heart on a post found on both sites favorites it on both." : "Sign in to e621 too, and Following and Favorites can show both sites together."}</span>
        </p>
      )}
      {user && !on && (
        <p className="group-note">
          <span>Turning Inkbunny off doesn&rsquo;t sign you out.</span>
        </p>
      )}
    </>
  );
}
