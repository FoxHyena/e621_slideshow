/**
 * Which site's colours a screen wears (docs/inkbunny/UX.md §14, ENGINEERING §8b). Pure and first load:
 * the Shell calls it with the top entry's route before the first paint, so a reload, a restored app or
 * a pasted link shows the same colours, never decided by how you got there.
 */
import { siteOf, type Site } from "@/lib/ib/ids";
import { isIbResults, paramId, type Route, type Screen } from "@/nav/routes";
import { feedSite, ibShown, type ChipFeed, type FeedSite, type SourcesMode } from "@/state/sources";

/** The status bar's colour per site: each site's ground (layout.tsx has e621's for the first paint; ib-theme-css.test.ts ties both). */
export const THEME_COLOR: Record<Site, string> = { e6: "#020F23", ib: "#1B1F20" };

export interface ThemeInputs {
  /** The saved site chips (prefs) */
  chips: Record<ChipFeed, FeedSite | null>;
  /** Search home's site (prefs): `/search` has no params to say it */
  searchSite: Site;
  /** UX §16's row, for "Inkbunny the only one signed in" */
  mode: SourcesMode;
}

/**
 * The theme for the top entry's route. The player and anything opened from it (the viewer, the
 * reader) wear the feed's colours, so a Both slideshow never flips; a picture viewed on its own wears
 * its post's site, so an Inkbunny post over a Both feed turns Inkbunny.
 */
export function themeFor(top: Route, inputs: ThemeInputs): Site {
  if (top.play === null && !top.read && top.view) {
    const id = paramId(top.view);
    if (id !== null) return siteOf(id);
  }
  return screenTheme(top.screen, inputs);
}

function screenTheme(s: Screen, { chips, searchSite, mode }: ThemeInputs): Site {
  switch (s.kind) {
    case "ibArtist":
    case "ibPost":
    case "ibComic":
      return "ib";
    case "search":
      // a saved Inkbunny Search falls back to e621 while Inkbunny is off (UX §1)
      return searchSite === "ib" && ibShown(mode) ? "ib" : "e6";
    case "results":
      // parsed as results only in a build with Inkbunny (routes.ts), so this needs no build check
      return isIbResults(s.params) ? "ib" : "e6";
    case "favorites":
      return feedSite("favorites", mode, chips.favorites) === "ib" ? "ib" : "e6";
    case "root":
      // `/` boots into Following (a share link's params into Results, e621's)
      if (s.params) return "e6";
      return feedSite("following", mode, chips.following) === "ib" ? "ib" : "e6";
    case "tab":
      return s.tab === "following" && feedSite("following", mode, chips.following) === "ib" ? "ib" : "e6";
    default:
      // For You, Artists, Settings (Sources included), Tune, every e621 screen
      return "e6";
  }
}
