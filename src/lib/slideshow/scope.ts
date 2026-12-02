/**
 * Where an Inkbunny set plays in full (DESIGN.md "Inkbunny sets in Play"): only Play started from Your
 * favorites (the `favorites` screen: e621's, stInkBunny's and Both's, with or without a filter), with
 * "Every page in favorites" on. Results (a search, a share or launch link), an artist's page, Following,
 * Today and the rest play an Inkbunny post as one slide, its first page. Pure, so a test reads it.
 */
import type { PlaybackSettings } from "@/lib/settings";

export function playsEveryPage(base: { route: { screen: { kind: string } } }, playback: Pick<PlaybackSettings, "everyPage">): boolean {
  return playback.everyPage && base.route.screen.kind === "favorites";
}
