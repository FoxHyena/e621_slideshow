import type { MetadataRoute } from "next";
import { INDEXED_PATHS, SITE_URL } from "@/lib/site";

/** The sitemap: only the pages search engines may index (docs/path-a/research/seo.md). */
export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXED_PATHS.map((path) => ({ url: `${SITE_URL}${path === "/" ? "" : path}` }));
}
