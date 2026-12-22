/**
 * Which site's colours a screen wears (docs/inkbunny/UX.md §14, ENGINEERING §8b). Pure and first load:
 * the Shell calls it with the top entry's route before the first paint, so a reload, a restored app or
 * a pasted link shows the same colours, never decided by how you got there.
 *
 * Since S5 the colours follow the app-wide switch, not the screen; a link keeps its own site's (an /ib-post is Inkbunny's).
 */
import { siteOf, type Site } from "@/lib/ib/ids";
import { isBothResults, isIbResults, paramId, type Route, type Screen, type Tab } from "@/nav/routes";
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

/**
 * The side a page is on by itself, whatever the switch was left at (DECISIONS 2026-12-21): Results, an artist, a post, a comic, Tune.
 * Null for a page that follows the switch.
 */
export function ownSite(s: Screen): FeedSite | null {
  switch (s.kind) {
    case "ibArtist":
    case "ibPost":
    case "ibComic":
      return "ib";
    case "search":
      return s.site ?? null;
    // For You is made from e621's posts alone, Popular from Inkbunny's
    case "tab":
      return s.tab === "for-you" ? "e6" : s.tab === "popular" ? "ib" : null;
    case "results":
      return isIbResults(s.params) ? "ib" : isBothResults(s.params) ? "both" : "e6";
    case "post":
    case "comic":
    case "artist":
    case "tune":
      return "e6";
    case "root":
      // a share link's params at `/` open Results, e621's
      return s.params ? "e6" : null;
    default:
      return null;
  }
}

/** A page that is of one side only, never part of Both: a search is of exactly the side it was made on, and Both has For You, not Popular. */
export const isExact = (s: Screen): boolean => s.kind === "results" || s.kind === "root" || s.kind === "search" || (s.kind === "tab" && s.tab === "popular");

/**
 * The four tabs in the bar. The second is Popular on stInkBunny, which has no For You yet, and For You on eLicks21 and Both (owner,
 * 2026-12-21). While you are on one of the two, or on a page opened from it, it is that one whatever is picked: the lit tab is where you are.
 */
export function barTabs(lit: Tab, choice: FeedSite): Tab[] {
  const second = lit === "popular" || lit === "for-you" ? lit : choice === "ib" ? "popular" : "for-you";
  return ["following", second, "artists", "settings"];
}

/**
 * What the switch shows over a page: never the other site's name. A page of one site is part of Both, so on Both it stays Both;
 * Results are of exactly the side they were searched on.
 */
export function switchFace(s: Screen, choice: FeedSite): FeedSite {
  const own = ownSite(s);
  if (own === null) return choice;
  return choice === "both" && !isExact(s) ? "both" : own;
}

/** The switch's colours: navy and gold for eLicks21 and Both, Inkbunny's for stInkBunny. */
const switchTheme = ({ site, mode }: ThemeInputs): Site => (siteChoice(mode, site) === "ib" ? "ib" : "e6");

/** A page's own site's colours (a link to one is that site's whatever the switch says; Both's are e621's), else the switch's. */
function screenTheme(s: Screen, inputs: ThemeInputs): Site {
  const own = ownSite(s);
  return own === null ? switchTheme(inputs) : own === "ib" ? "ib" : "e6";
}
