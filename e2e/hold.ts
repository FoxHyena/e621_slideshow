import type { Page, Route } from "@playwright/test";

/** A gate: requests held with `hold` wait here until `open()`. */
export function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}

/** Hold the answers to `url` until the gate opens (a later `page.route` runs first and lets go with `fallback`). */
export const hold = (page: Page, url: string | RegExp, g: ReturnType<typeof gate>, only?: (r: Route) => boolean) =>
  page.route(url, async (route) => {
    if (only && !only(route)) return route.fallback();
    await g.opened;
    return route.fallback();
  });
