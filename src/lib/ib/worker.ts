/**
 * The Inkbunny pass-through's origin (docs/inkbunny/PLAN.md §3 "App config"), from
 * `NEXT_PUBLIC_IB_WORKER`, or null when it's unset or isn't a bare origin: then there is no Inkbunny UI
 * and the CSP is unchanged. https only, except `http://localhost:<port>` (a local `wrangler dev`).
 * next.config.ts reads the same rule for the CSP.
 */
export function workerOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    const local = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
    if (u.protocol !== "https:" && !local) return null;
    // a bare origin: no path, query, hash or credentials
    return value.replace(/\/$/, "") === u.origin ? u.origin : null;
  } catch {
    return null;
  }
}

/** This build's Worker origin (inlined at build time). */
export const IB_WORKER = workerOrigin(process.env.NEXT_PUBLIC_IB_WORKER);
