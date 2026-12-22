/**
 * The features page's rows (DESIGN.md "The features page"), as data: the app's screen
 * (`Features.tsx`) draws them with its glyphs and buttons; the server's page for `/features`
 * (`src/app/features/page.tsx`) writes them as plain HTML for a visitor without scripts. One list,
 * so the two never say different things. No glyphs here: they are client components.
 */
import type { SettingsSection, Tab } from "@/nav/routes";

export type Go = { tab: Exclude<Tab, "settings"> } | { settings: SettingsSection } | { search: true } | { play: true };
export interface FeatureRow {
  title: string;
  line: string;
  /** where the row leads; none: the feature has no screen of its own, so the row is not a button */
  go?: Go;
  testId: string;
}

export const FEATURE_GROUPS: [string, FeatureRow[]][] = [
  [
    "Feeds",
    [
      { title: "Following", line: "New posts from the artists you follow", go: { tab: "following" }, testId: "feature-following" },
      { title: "For You", line: "Picked from your favorites, in your browser", go: { tab: "for-you" }, testId: "feature-for-you" },
      { title: "Pred mode", line: "For You, learning from how long you look", go: { settings: "for-you" }, testId: "feature-pred" },
      { title: "Artists", line: "Finds artists you favorite but do not follow", go: { tab: "artists" }, testId: "feature-artists" },
      { title: "Search", line: "Tags, saved searches and filters", go: { search: true }, testId: "feature-search" },
    ],
  ],
  [
    "Watch",
    [
      { title: "Play", line: "Any feed as a slideshow, in five styles", go: { play: true }, testId: "feature-play" },
      { title: "Pictures", line: "Full screen, with zoom and save", testId: "feature-pictures" },
      { title: "Comics", line: "e621 pools, read page by page", testId: "feature-comics" },
    ],
  ],
  [
    "Yours",
    [
      { title: "Private", line: "Your key and data stay in this browser", go: { settings: "account" }, testId: "feature-private" },
      { title: "Ratings and blacklist", line: "You decide what shows", go: { settings: "content" }, testId: "feature-content" },
      { title: "Install", line: "Add it to your home screen", go: { settings: "app" }, testId: "feature-install" },
      { title: "e621 button", line: "Adds an eLicks21 button to e621", go: { settings: "app" }, testId: "feature-e621-button" },
    ],
  ],
];

/** The address a row leads to, for a plain link. Play starts on Following, as the app's row does. */
export function featureHref(go: Go): string {
  if ("tab" in go) return `/${go.tab}`;
  if ("settings" in go) return `/settings/${go.settings}`;
  if ("search" in go) return "/search";
  return "/following";
}
