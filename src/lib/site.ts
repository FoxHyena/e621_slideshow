/**
 * The site's own address and name, for what search engines read (DECISIONS.md "Built: search engines may index"):
 * canonical links, the sitemap and robots.txt. Link previews use the address as asked for instead
 * (`src/lib/e621/preview.ts`), so a preview deploy's links stay on that deploy.
 */
export const SITE_URL = "https://e621.cumdump.dog";
export const SITE_NAME = "eLicks21";
/** The pages search engines may index; every other page says `noindex` (the root layout's default). */
export const INDEXED_PATHS = ["/", "/features"] as const;
