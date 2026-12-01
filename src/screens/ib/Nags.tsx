"use client";

/** The two rows Following shows under its title while Inkbunny is on (UX §10, §16); in the Inkbunny chunk, so the first load doesn't carry them. */
import { Info } from "lucide-react";
import { useState } from "react";
import { openIbSignIn, openSignIn } from "../actions";

/** "Not now" on a "Sign in to Inkbunny" row hides it for 30 days (UX §10, §16): `ib-nag-until`, kept on this device. */
const NAG_KEY = "e6ss:v1:ib-nag-until";
const NAG_MS = 30 * 86_400_000;
export function IbNag({ text, both }: { text: string; /** on Both (S5): the two-line banner instead of the row, for the site showing */ both?: "e6" | "ib" }) {
  const [gone, setGone] = useState(() => {
    try {
      return Number(localStorage.getItem(NAG_KEY)) > Date.now();
    } catch {
      return false;
    }
  });
  if (both) return <OneSiteBanner showing={both} />;
  if (gone) return null;
  return (
    <div className="ib-nag" data-testid="ib-nag">
      <span>{text}</span>
      <button type="button" className="ib-nag-go" onClick={openIbSignIn} data-testid="ib-nag-sign-in">
        Sign in
      </button>
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem(NAG_KEY, String(Date.now() + NAG_MS));
          } catch {
            // off: hidden for this visit only
          }
          setGone(true);
        }}
        data-testid="ib-nag-not-now"
      >
        Not now
      </button>
    </div>
  );
}

/**
 * Both with only one site signed in (S5, owner 2026-12-01, DESIGN.md "One switch"): one two-line banner under the title on
 * Following, Your favorites and Artists, the app's own (`nobody-banner`). It stays until the other site is signed in (no "Not now")
 * and its Sign in opens that site's sheet. `showing` is the site whose posts are on the screen.
 */
export function OneSiteBanner({ showing }: { showing: "e6" | "ib" }) {
  const e6 = showing === "e6";
  return (
    <div className="nobody-banner" role="note" data-testid="one-site-banner" data-showing={showing}>
      <Info aria-hidden />
      <span>
        <b>{e6 ? "Only e621 is showing" : "Only Inkbunny is showing"}</b>
        <small>{e6 ? "Inkbunny isn't signed in" : "e621 isn't signed in"}</small>
      </span>
      <button type="button" className="nobody-sign-in" onClick={e6 ? openIbSignIn : openSignIn} data-testid="one-site-sign-in">
        Sign in
      </button>
    </div>
  );
}

/** Only Inkbunny signed in: e621's posts are one sign-in away (UX §16). */
export function SignInE621Row({ both }: { both?: boolean }) {
  if (both) return <OneSiteBanner showing="ib" />;
  return (
    <div className="ib-nag" data-testid="following-e621-row">
      <span>Sign in with e621 to add e621 posts</span>
      <button type="button" className="ib-nag-go" onClick={openSignIn} data-testid="following-e621-sign-in">
        Sign in
      </button>
    </div>
  );
}
