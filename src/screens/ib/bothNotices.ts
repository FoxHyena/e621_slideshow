/**
 * When Both's notices with nothing to press become a toast (DESIGN.md "Notices on Both: a toast, or a row with a button";
 * INKBUNNY-SWITCH §10.2). Pure, so a test reads the rules: a toast is asked for once, never again on a render or a refill.
 */

/**
 * The hour's limit: once when it is reached while the screen shows, and once when a screen is first shown while it is on. Coming
 * back to the tab is neither, so `told` stays set for as long as the limit does; when it lifts, the next one is new.
 */
export function capToastDue(told: boolean, on: boolean, visible: boolean): { told: boolean; fire: boolean } {
  if (!on) return { told: false, fire: false };
  if (told || !visible) return { told, fire: false };
  return { told: true, fire: true };
}

/** "Inkbunny isn't available right now": once per visit to the app (the page's life), not per screen. `told` is the visit's. */
export function offToastDue(told: boolean, on: boolean, visible: boolean): { told: boolean; fire: boolean } {
  if (told || !on || !visible) return { told, fire: false };
  return { told: true, fire: true };
}

/** Which failures are a toast and which stay a row (a row only when there is a button and the cause stays true). */
export function isToastCause(site: "e6" | "ib", cause: string): boolean {
  return site === "ib" && (cause === "cap" || cause === "off");
}
