/**
 * Which feeds show, by sign-in (docs/inkbunny/UX.md §16, ENGINEERING §2). Pure and first load:
 * Following, Favorites, the sidebar badge and the theme read it without the Inkbunny chunk.
 *
 * UX §16 is the only place the chip is decided; this is that table.
 */

/** UX §16's rows: e621 signed out (1–3) or in (4–6) × Inkbunny off, on and signed out, on and signed in. */
export type SourcesMode = 1 | 2 | 3 | 4 | 5 | 6;
/** A feed's site chip. */
export type FeedSite = "e6" | "ib" | "both";
export type ChipFeed = "following" | "favorites";

export function sourcesMode({ e6, ibOn, ibSignedIn, link = false }: { e6: boolean; ibOn: boolean; ibSignedIn: boolean; link?: boolean }): SourcesMode {
  // off but still signed in (UX §1) counts as off
  const ib = !ibOn ? 0 : ibSignedIn ? 2 : 1;
  // a share link's e621 account is someone else's: it is never half of Both (its Inkbunny side shows as a choice, as before S4)
  if (link && e6 && ib === 2) return 5;
  return ((e6 ? 4 : 1) + ib) as SourcesMode;
}

const signedIn = (mode: SourcesMode) => ({ e6: mode >= 4, ib: mode === 3 || mode === 6 });

/**
 * The chip's choices, or null for no chip. Favorites: whenever Inkbunny is on (Both only when both are
 * signed in). Following: only when both are signed in.
 */
export function chipSites(feed: ChipFeed, mode: SourcesMode): FeedSite[] | null {
  if (mode === 6) return ["e6", "ib", "both"];
  if (feed === "favorites" && (mode === 2 || mode === 3 || mode === 5)) return ["e6", "ib"];
  return null;
}

/**
 * The site a feed shows: the saved chip while it's still a choice, else the default (Both when both are
 * signed in, else the signed-in side, else e621). The same rule is the fallback for a saved chip that's
 * no longer possible (Both after a sign-out, Inkbunny after it's turned off).
 */
export function feedSite(feed: ChipFeed, mode: SourcesMode, saved: FeedSite | null): FeedSite {
  const chips = chipSites(feed, mode);
  if (saved && chips?.includes(saved)) return saved;
  const s = signedIn(mode);
  if (s.e6 && s.ib) return "both";
  if (s.ib) return "ib";
  return "e6";
}

/** Whether Inkbunny shows anywhere: the Sources switch. */
export const ibShown = (mode: SourcesMode) => mode !== 1 && mode !== 4;
