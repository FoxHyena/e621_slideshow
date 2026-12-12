import { readPasted } from "@/lib/query/pasted";
import { bothResultsScreen, resultsScreen } from "@/nav/siteLinks";
import { getNav, openSheetName } from "@/nav/history";
import { isLocked, setLockedY } from "@/nav/scroll";
import type { Route } from "@/nav/routes";
import { getPrefs } from "@/state/prefs";
import { currentSite } from "@/state/site";
import { encodeArtist, type Segment } from "./params";

/**
 * Close the open sheet (if any), then put this screen's new URL in place of the current one: a chip
 * change starts the feed from the top (as e621's Results do, UX §5).
 */
export async function replaceScreen(route: Route, sheetOpen: boolean, keepPlace = false) {
  const nav = getNav();
  if (sheetOpen && openSheetName()) {
    // keeping the place: the page comes back where it was when the menu closes
    if (!keepPlace) setLockedY(0);
    await nav.back();
  }
  nav.replace(route);
  if (keepPlace) return;
  if (isLocked()) setLockedY(0);
  else window.scrollTo(0, 0);
}

/** Open an Inkbunny artist's page (their Gallery, or Favorites for "Favorites of <name>"). */
export function openIbArtist(name: string, segment: Segment = "gallery"): void {
  const params = encodeArtist({ segment, media: { image: true, gif: true, video: true }, order: "new" });
  getNav().push({ screen: { kind: "ibArtist", name, ...(params ? { params } : {}) }, play: null });
}

/** Search Inkbunny for a keyword, and remember it as a recent one. */
export function openIbResults(text: string): void {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return;
  getPrefs().addIbHistory(t);
  getNav().push({ screen: resultsScreen("ib", t), play: null });
}

/** Search on Both, and remember it as a recent one (Both's own list: a Both query is not a tag search nor a keyword search). */
export function openBothResults(text: string): void {
  // a pasted e621 post link or number opens the post; a pool's or a search's link searches its tags
  const pasted = readPasted(text);
  if (pasted?.kind === "post") return void getNav().push({ screen: { kind: "post", id: pasted.id }, play: null });
  const t = (pasted ? pasted.tags : text).trim().replace(/\s+/g, " ");
  if (!t) return;
  getPrefs().addBothHistory(t);
  getNav().push({ screen: bothResultsScreen(t), play: null });
}

/**
 * Open Search for an Inkbunny keyword: stInkBunny's Search is Inkbunny's; on Both it is the one box for both sites (S6); from
 * eLicks21 (a cold link, or a screen that only knows it is on Inkbunny) the switch goes to stInkBunny first.
 */
export function openIbSearch(): void {
  const prefs = getPrefs();
  if (currentSite() === "e6") prefs.setSite("ib");
  getNav().push({ screen: { kind: "search" }, play: null });
}
