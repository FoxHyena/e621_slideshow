"use client";

/**
 * The app-wide site switch as the screens read it (S5, docs/inkbunny/UX.md §13): one choice, the saved pick while Inkbunny is
 * on. First load; the switch itself (src/shell/SiteSwitch.tsx) is its own chunk.
 */
import { getIbFlags } from "./ibFlags";
import { getPrefs } from "./prefs";
import { getSession } from "./session";
import { siteChoice, sourcesMode, type FeedSite, type SourcesMode } from "./sources";
import { useStore } from "./store";

const modeOf = (f: { on: boolean; user: string | null }, creds: boolean, link: boolean) => sourcesMode({ e6: creds, ibOn: f.on, ibSignedIn: f.user !== null, link });

/** UX §16's row, as the shell reads it (a share link's e621 account is never half of Both). */
export function useSourcesMode(): SourcesMode {
  const flags = useStore(getIbFlags().store, (f) => f);
  const creds = useStore(getSession().store, (s) => s.creds !== null);
  const link = useStore(getSession().store, (s) => s.link);
  return modeOf(flags, creds, link);
}

/** The site the whole app is on: eLicks21, stInkBunny or Both. Always e621 with Inkbunny off. */
export function useSiteChoice(): FeedSite {
  const mode = useSourcesMode();
  const saved = useStore(getPrefs().store, (p) => p.ib.site);
  return siteChoice(mode, saved);
}

/** The same, read once (for an action, not a render). */
export function currentSite(): FeedSite {
  const { creds, link } = getSession().store.get();
  return siteChoice(modeOf(getIbFlags().store.get(), creds !== null, link), getPrefs().store.get().ib.site);
}
