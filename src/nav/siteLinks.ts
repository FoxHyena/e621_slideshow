/**
 * Links that only the lazy screens write: a search on one site, a post or an artist on its own site. Apart from
 * `postLinks.ts` (first load).
 */
import { e6Number, ibArtistUrl, ibPageUrl, siteOf, submissionOf, type PostId, type Site } from "@/lib/ib/ids";
import type { Screen } from "./routes";

const E621 = "https://e621.net";

/** A search on one site: e621 tags, or Inkbunny keywords (ENGINEERING §5). */
export function resultsScreen(site: Site, q: string): Screen {
  const params = site === "ib" ? new URLSearchParams({ site: "ib", text: q }) : new URLSearchParams({ tags: q });
  return { kind: "results", params: params.toString() };
}

/** A search on Both (S6): one text, read by both sites. `site=both&text=…`, then the chips that aren't the default (screens/ib/params.ts). */
export function bothResultsScreen(text: string): Screen {
  return { kind: "results", params: new URLSearchParams({ site: "both", text }).toString() };
}

/** The post on its own site (Open on e621 / Open on Inkbunny). */
export function sitePostUrl(id: PostId): string {
  return siteOf(id) === "ib" ? ibPageUrl(submissionOf(id)) : `${E621}/posts/${e6Number(id)}`;
}

/** An artist on their own site, or null where the name can't be one (Inkbunny's are `[\w-]+`). */
export function siteArtistUrl(site: Site, name: string): string | null {
  return site === "ib" ? ibArtistUrl(name) : `${E621}/posts?tags=${encodeURIComponent(name)}`;
}
