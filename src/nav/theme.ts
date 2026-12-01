/**
 * Which site's colours a screen wears (docs/inkbunny/UX.md §14, ENGINEERING §8b). Pure and first load:
 * the Shell calls it with the top entry's route before the first paint, so a reload, a restored app or
 * a pasted link shows the same colours, never decided by how you got there.
 *
 * Since S5 the colours follow the app-wide switch, not the screen; a link keeps its own site's (an /ib-post is Inkbunny's).
 */
import { siteOf, type Site } from "@/lib/ib/ids";
import { isIbResults, paramId, type Route, type Screen } from "@/nav/routes";
import { siteChoice, type FeedSite, type SourcesMode } from "@/state/sources";

/** The status bar's colour per site: each site's ground (layout.tsx has e621's for the first paint; ib-theme-css.test.ts ties both). */
export const THEME_COLOR: Record<Site, string> = { e6: "#020F23", ib: "#1B1F20" };

export interface ThemeInputs {
  /** The switch's saved pick (prefs `ib.site`), or null until one is made */
  site: FeedSite | null;
  /** UX §16's row: with Inkbunny off there is no switch and the app is e621's */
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

/** The switch's colours: navy and gold for eLicks21 and Both, Inkbunny's for stInkBunny. */
const switchTheme = ({ site, mode }: ThemeInputs): Site => (siteChoice(mode, site) === "ib" ? "ib" : "e6");

function screenTheme(s: Screen, inputs: ThemeInputs): Site {
  switch (s.kind) {
    case "ibArtist":
    case "ibPost":
    case "ibComic":
      return "ib";
    case "results":
      // parsed as results only in a build with Inkbunny (routes.ts), so this needs no build check
      return isIbResults(s.params) ? "ib" : "e6";
    case "post":
    case "comic":
    case "artist":
    case "tune":
      // e621's own pages: a link to one is e621's whatever the switch says
      return "e6";
    case "root":
      // a share link's params open Results, e621's
      return s.params ? "e6" : switchTheme(inputs);
    default:
      // Following, For You (Popular on stInkBunny), Artists, Search, Favorites, Settings, the features page: the switch's
      return switchTheme(inputs);
  }
}
