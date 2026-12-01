/**
 * Which feeds show, by sign-in (docs/inkbunny/UX.md §16, ENGINEERING §2). Pure and first load:
 * Following, Favorites, the sidebar badge and the theme read it without the Inkbunny chunk.
 *
 * UX §16 is the only place a feed's site is decided; this is that table, under the app-wide switch (S5).
 */

/** UX §16's rows: e621 signed out (1–3) or in (4–6) × Inkbunny off, on and signed out, on and signed in. */
export type SourcesMode = 1 | 2 | 3 | 4 | 5 | 6;
/** A site of the switch (eLicks21, stInkBunny, Both). */
export type FeedSite = "e6" | "ib" | "both";

export function sourcesMode({ e6, ibOn, ibSignedIn, link = false }: { e6: boolean; ibOn: boolean; ibSignedIn: boolean; link?: boolean }): SourcesMode {
  // off but still signed in (UX §1) counts as off
  const ib = !ibOn ? 0 : ibSignedIn ? 2 : 1;
  // a share link's e621 account is someone else's: it is never half of Both (its Inkbunny side shows as a choice, as before S4)
  if (link && e6 && ib === 2) return 5;
  return ((e6 ? 4 : 1) + ib) as SourcesMode;
}

const signedIn = (mode: SourcesMode) => ({ e6: mode >= 4, ib: mode === 3 || mode === 6 });

/** The switch's three positions, always in this order (S5, UX §13). */
export const SWITCH_SITES: readonly FeedSite[] = ["e6", "ib", "both"];

/** What the switch shows by default, before the first pick: Both when both are signed in, else the signed-in side, else e621. */
export function defaultSite(mode: SourcesMode): FeedSite {
  const s = signedIn(mode);
  if (s.e6 && s.ib) return "both";
  if (s.ib) return "ib";
  return "e6";
}

/**
 * The app-wide site (the switch, UX §13): the saved pick while Inkbunny is on, else the default. With Inkbunny off there
 * is no switch and the app is e621's alone, whatever was saved.
 */
export function siteChoice(mode: SourcesMode, saved: FeedSite | null): FeedSite {
  if (!ibShown(mode)) return "e6";
  return saved ?? defaultSite(mode);
}

/**
 * The site Following or Favorites shows for the switch. eLicks21 and stInkBunny are what they say (a side that is signed
 * out shows its own needs-sign-in block). Both needs both signed in (UX §16): with one signed in the feed is that side's,
 * with neither e621's landing.
 */
export function feedSite(mode: SourcesMode, choice: FeedSite): FeedSite {
  if (!ibShown(mode)) return "e6";
  if (choice !== "both") return choice;
  return defaultSite(mode);
}

/** Whether Inkbunny shows anywhere: the Sources switch. */
export const ibShown = (mode: SourcesMode) => mode !== 1 && mode !== 4;
