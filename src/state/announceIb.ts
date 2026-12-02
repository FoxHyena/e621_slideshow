/**
 * The one-time "Inkbunny is here" announcement (docs/inkbunny/UX.md "The announcement"; owner, 2026-12-01: "sheet, once"):
 * when it may show, and the once-per-device mark. Pure apart from `localStorage`, so the rules are unit-tested. It is only
 * ever imported by the announcement's own lazy chunk (src/screens/IbAnnounce.tsx), which exists only in a build with the
 * gate (`NEXT_PUBLIC_IB_ANNOUNCE=1`, see src/shell/lazy.ts), so nothing here is in anyone's first load.
 */

/** The announcement sheet's name (nav.openSheet). */
export { IB_ANNOUNCE_SHEET as ANNOUNCE_SHEET } from "@/nav/routes";
/** Kept on this device once the announcement has been shown: any answer ends it for good. */
export const ANNOUNCED_KEY = "e6ss:v1:ib-announced";

/** The release gate's value: only "1" turns it on, anything else (unset, "0", "true") is off. */
export const gateOpen = (value: string | undefined): boolean => value === "1";

/** True once shown on this device, or when this device can't remember (storage refuses): then it never nags. */
export function announced(): boolean {
  try {
    return localStorage.getItem(ANNOUNCED_KEY) !== null;
  } catch {
    return true;
  }
}

/** Record that it was shown (any answer, even a reload or Back, ends it). */
export function markAnnounced(): void {
  try {
    localStorage.setItem(ANNOUNCED_KEY, "1");
  } catch {
    // storage refuses: `announced` already says yes
  }
}

/** What the app looks like at the moment the announcement decides. */
export interface Moment {
  /** this build has Inkbunny at all (the Worker is set) */
  hasIb: boolean;
  /** Inkbunny is already on */
  ibOn: boolean;
  seen: boolean;
  /** a sheet, the player, the picture viewer or the comic reader is up */
  covered: boolean;
  /** the screen is Following */
  onFollowing: boolean;
  /** on Following: e621's remembered sign-in is still being checked, or the follows are still being read */
  settling: boolean;
  /** on Following: the first-run list would show (signed in to e621, follows no one, not skipped) */
  firstRun: boolean;
}

/**
 * "never": not on this device at all. "wait": ask again once the app has settled. "not now": something else is up, so not at
 * this opening. "show": open the sheet.
 */
export function verdict(m: Moment): "never" | "wait" | "not now" | "show" {
  if (m.seen || m.ibOn || !m.hasIb) return "never";
  if (m.covered) return "not now";
  if (m.onFollowing && m.settling) return "wait";
  if (m.onFollowing && m.firstRun) return "not now";
  return "show";
}
