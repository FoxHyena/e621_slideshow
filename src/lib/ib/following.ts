import type { Post } from "@/lib/e621/types";

/**
 * Inkbunny Following's pure rules (docs/inkbunny/PLAN.md P7, UX §7). The inbox is `api_search` with
 * `unread_submissions=yes`, newest added first by `unread_datetime`; New is "added after the session's
 * threshold T". Every time is compared as a fixed-width string of whole microseconds in UTC (never parsed to
 * milliseconds): two times a microsecond apart must still order.
 */

const TIME = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(?:(Z)|([+-])(\d\d)(?::?(\d\d))?)?$/;

/**
 * `2026-11-29 22:51:15.3758+00` → `2026-11-29 22:51:15.375800` (UTC, six fraction digits). Inkbunny drops trailing
 * zeros from the fraction (4 to 6 digits are seen), so the fraction is padded before any compare. Null when it
 * isn't a time.
 */
export function normTime(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const m = TIME.exec(raw.trim());
  if (!m) return null;
  const [, day, clock, frac = "", z, sign, hh, mm] = m;
  const offset = z || !sign ? "Z" : `${sign}${hh}:${mm ?? "00"}`;
  const t = Date.parse(`${day}T${clock}${offset}`);
  if (Number.isNaN(t)) return null;
  return `${new Date(t).toISOString().slice(0, 19).replace("T", " ")}.${frac.slice(0, 6).padEnd(6, "0")}`;
}

/** The threshold for a first sign-in (decision 5): the last 7 days are New, older sits below the divider. */
export const FIRST_DAYS = 7;
export function firstThreshold(nowMs: number): string {
  return `${new Date(nowMs - FIRST_DAYS * 86_400_000).toISOString().slice(0, 19).replace("T", " ")}.000000`;
}

/** The time of a post that has none we can read: before every threshold, so it is never New. */
export const LONG_AGO = "1970-01-01 00:00:00.000000";

/** The inbox time a feed stamped on a post, or null for a post that didn't come from the inbox. */
export const inboxTime = (post: Pick<Post, "ib">): string | null => post.ib?.inbox ?? null;

/**
 * New: added to the inbox after the threshold. No threshold, or a post without an inbox time, is not new
 * (nothing to measure against).
 */
export function isNewIb(post: Pick<Post, "ib">, threshold: string | null): boolean {
  const at = inboxTime(post);
  return threshold !== null && at !== null && at > threshold;
}

/**
 * A submission whose file changed after it was posted came back into the inbox with a new time: New again,
 * labelled "Updated". `updated` came back null from the API (PLAN P7, settled live), so it is
 * `last_file_update_datetime` later than `create_datetime`, to the second.
 */
export function isUpdated(created: string | null | undefined, updated: string | null | undefined): boolean {
  const [c, u] = [normTime(created), normTime(updated)];
  return c !== null && u !== null && u.slice(0, 19) > c.slice(0, 19);
}

/** The later of two times (M only moves forward). */
export const laterTime = (a: string | null, b: string | null): string | null => (a === null ? b : b === null ? a : b > a ? b : a);
