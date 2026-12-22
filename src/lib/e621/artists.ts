/**
 * e621's artist entries by link (PLAN P11). Its own module: only the Inkbunny core (src/lib/ib/artistBridge.ts) asks, so
 * the first load doesn't carry it.
 */
import { E621Error, request, type Lane } from "./client";

/** One link on an e621 artist entry (e621ng's ArtistUrlBlueprint). */
export interface ArtistUrlRow {
  url: string;
  normalized_url?: string;
  is_active?: boolean;
}

/** An e621 artist entry as `/artists.json` sends it (e621ng's ArtistBlueprint; only what we read). */
export interface ArtistRow {
  id: number;
  name: string;
  is_active?: boolean;
  urls: ArtistUrlRow[];
}

const isArtistRow = (r: unknown): r is ArtistRow => {
  const o = r as Partial<ArtistRow> | null;
  return !!o && typeof o.id === "number" && typeof o.name === "string" && Array.isArray(o.urls);
};

/**
 * e621 artists whose links match `pattern` (PLAN P11), e.g. `*inkbunny.net/shouk*`. e621 matches it
 * case-blind with `*` as the only wildcard (`_` and `%` are literal), and wraps a pattern with no `*`
 * in `*…*` itself. The caller builds and validates the pattern. Never pass a scheme: e621 treats a
 * pattern starting with `http(s)://` as a URL to walk up directory by directory (find_artists), which
 * is neither "contains" nor "exact", so such a pattern sends nothing. A blank or all-`*` pattern would
 * match every artist (e621 drops a blank filter), so it sends nothing too. Public, so it goes
 * anonymous: no sign-in rides along, and the e621 account isn't tied to the Inkbunny names it looks up.
 * Rows without a readable id, name or link list are dropped, and each field is type-checked;
 * anything but a list is an error.
 */
export async function getArtistsByUrl(
  pattern: string,
  opts: { limit?: number; signal?: AbortSignal; lane?: Lane } = {},
): Promise<ArtistRow[]> {
  const p = pattern.trim();
  if (!p || /^\*+$/.test(p) || /^https?:\/\//i.test(p)) return [];
  const asked = Math.floor(opts.limit ?? 100);
  const limit = Number.isFinite(asked) ? Math.min(Math.max(1, asked), 320) : 100;
  return artistRows({ "search[url_matches]": p, limit }, opts);
}

/**
 * The e621 artist entry with exactly this name (e621ng matches `search[name]` whole and case-blind), or null: the site switch reads its
 * Inkbunny link. Anonymous, as above.
 */
export async function getArtistByName(name: string, opts: { signal?: AbortSignal; lane?: Lane } = {}): Promise<ArtistRow | null> {
  const n = name.trim().toLowerCase();
  if (!n || n.includes("*")) return null;
  const rows = await artistRows({ "search[name]": n, limit: 1 }, { lane: "user", ...opts });
  return rows.find((r) => r.name.toLowerCase() === n) ?? null;
}

async function artistRows(params: Record<string, string | number>, opts: { signal?: AbortSignal; lane?: Lane }): Promise<ArtistRow[]> {
  const res = await request<unknown>("/artists.json", { params, creds: null, anonymous: true, signal: opts.signal, lane: opts.lane ?? "bg" });
  if (!Array.isArray(res)) throw new E621Error("e621 sent something that isn't a list of artists", 0);
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
  return res.filter(isArtistRow).map((r) => ({
    id: r.id,
    name: r.name,
    is_active: bool(r.is_active),
    urls: (r.urls as unknown[]).flatMap((u): ArtistUrlRow[] => {
      const o = u as Partial<Record<keyof ArtistUrlRow, unknown>> | null;
      if (!o || typeof o.url !== "string") return [];
      return [{
        url: o.url,
        normalized_url: typeof o.normalized_url === "string" ? o.normalized_url : undefined,
        is_active: bool(o.is_active),
      }];
    }),
  }));
}
