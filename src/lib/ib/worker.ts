/**
 * The Inkbunny pass-through's origin (docs/inkbunny/PLAN.md §3 "App config"), from
 * `NEXT_PUBLIC_IB_WORKER`, or null when it's unset or isn't a bare origin: then there is no Inkbunny UI
 * and the CSP is unchanged. https only, except `http://localhost:<port>` (a local `wrangler dev`).
 * next.config.ts reads the same rule for the CSP.
 */
export function workerOrigin(value: string | undefined): string | null {
  const v = value?.trim();
  // one URL, nothing that could add a second CSP source
  if (!v || /\s/.test(v)) return null;
  try {
    const u = new URL(v);
    const local =
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1");
    if (u.protocol !== "https:" && !local) return null;
    // a plain DNS name (or an IPv6 literal): URL lets `; , ' * !` into a host, and any of them would
    // end the CSP source or start a new directive (REVIEWS Gate 0 round 4, #1)
    if (!/^(?:[a-z0-9-]+\.)*[a-z0-9-]+$|^\[[0-9a-f:.]+\]$/.test(u.hostname)) return null;
    // a bare origin: no path, query, hash or credentials (case and a default port are fine)
    if (
      u.username ||
      u.password ||
      u.pathname !== "/" ||
      u.search ||
      u.hash ||
      v.endsWith("?") ||
      v.endsWith("#")
    )
      return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** This build's Worker origin (inlined at build time). */
export const IB_WORKER = workerOrigin(process.env.NEXT_PUBLIC_IB_WORKER);

/** Every Inkbunny feed waits this long after "slow down" (O12.1, ENGINEERING §4); the busy panel counts it. First load, so the panel needn't import the lane. */
export const IB_BACKOFF_MS = 30_000;
