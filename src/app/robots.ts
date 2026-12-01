import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * robots.txt (DECISIONS.md "Built: search engines may index"). Crawlers may fetch every page: the app's screens say
 * `noindex` in their HTML, and a crawler has to fetch a page to read that. `/media/` is the pass-through
 * for e621's files (next.config.ts): nothing there for a search engine.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/media/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
