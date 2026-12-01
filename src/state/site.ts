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

/** UX §16's row, as the shell reads it (a share link's e621 account is never half of Both). */
export function useSourcesMode(): SourcesMode {
  const flags = useStore(getIbFlags().store, (f) => f);
  const creds = useStore(getSession().store, (s) => s.creds !== null);
  const link = useStore(getSession().store, (s) => s.link);
  return sourcesMode({ e6: creds, ibOn: flags.on, ibSignedIn: flags.user !== null, link });
}

/** The site the whole app is on: eLicks21, stInkBunny or Both. Always e621 with Inkbunny off. */
export function useSiteChoice(): FeedSite {
  return useSwitch().choice;
}

/** The switch as the tab bar and the sidebar need it: whether it stands at all (Inkbunny on), and the site it is on. */
export function useSwitch() {
  const mode = useSourcesMode();
  const saved = useStore(getPrefs().store, (p) => p.ib.site);
  return { mode, saved, shown: mode !== 1 && mode !== 4, choice: siteChoice(mode, saved) };
}

/** The same, read once (for an action, not a render). */
export function currentSite(): FeedSite {
  const { creds, link } = getSession().store.get();
  const f = getIbFlags().store.get();
  return siteChoice(sourcesMode({ e6: creds !== null, ibOn: f.on, ibSignedIn: f.user !== null, link }), getPrefs().store.get().ib.site);
}
