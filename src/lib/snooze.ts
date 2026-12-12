import type { Post } from "@/lib/e621/types";
import { NOT_ARTISTS } from "@/lib/feed/format";
import { siteOf, type Site } from "@/lib/ib/ids";

/**
 * Snooze an artist for 7 days (docs/path-a/UX.md "Snooze"): the pure rules. A snooze is `site:name` → the
 * time it ends (ms since the epoch), kept on this device only; the sites never hear of it. First load, so it stays small.
 */
export const SNOOZE_DAYS = 7;
export const SNOOZE_MS = SNOOZE_DAYS * 86_400_000;
export type SnoozeMap = Readonly<Record<string, number>>;
export const NO_SNOOZES: SnoozeMap = {};

/** e621 and Inkbunny names are separate people: one key per site, the name as the site's tag or username lower-cased. */
export const snoozeKey = (site: Site, name: string): string => `${site}:${name.trim().toLowerCase()}`;

/** The snoozes still running at `now`; the same object when none has ended. */
export function pruned(map: SnoozeMap, now: number): SnoozeMap {
  const keep = Object.entries(map).filter(([, until]) => until > now);
  return keep.length === Object.keys(map).length ? map : Object.fromEntries(keep);
}

/** When a snooze ends, or null: not snoozed (or ended). */
export const untilOf = (map: SnoozeMap, site: Site, name: string, now: number): number | null => {
  const until = map[snoozeKey(site, name)];
  return until !== undefined && until > now ? until : null;
};

/** The artists a post counts for: its e621 artist tags, or the Inkbunny member who posted it. */
function credited(post: Post): string[] {
  if (siteOf(post) === "ib") return [post.uploader_name ?? post.tags.artist?.[0] ?? ""];
  return (post.tags.artist ?? []).filter((t) => !NOT_ARTISTS.has(t));
}

/** Whether any artist of the post is snoozed (a post by two is left out when either sleeps, as a blacklisted tag hides it). */
export function snoozedPost(map: SnoozeMap, post: Post, now: number): boolean {
  const site = siteOf(post);
  return Object.keys(map).length > 0 && credited(post).some((n) => n !== "" && untilOf(map, site, n, now) !== null);
}

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "Mon, Dec 14", or "today, 3:40 PM" in its last day: the end of a snooze, as the screens say it. */
export function untilLabel(until: number, now: number = Date.now()): string {
  const [a, b] = [new Date(until), new Date(now)];
  return a.toDateString() === b.toDateString() ? `today, ${CLOCK.format(a)}` : DAY.format(a);
}

/** `untilOf` as of now (a screen's list of rows asks it for each). */
export const untilNow = (map: SnoozeMap, site: Site, name: string): number | null => untilOf(map, site, name, Date.now());
