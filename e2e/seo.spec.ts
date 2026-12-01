import { expect, test } from "@playwright/test";
import { mockE621 } from "./mock";

/**
 * What search engines read (DECISIONS.md "Built: search engines may index"): `/` and `/features` may be indexed and
 * carry their own title, description and canonical; every other page stays `noindex`; robots.txt and
 * the sitemap; the plain HTML a visitor without scripts gets; and the tab's title once you move on.
 */

const SITE = "https://e621.cumdump.dog";
const robotsOf = (html: string) => html.match(/<meta name="robots" content="([^"]*)"/)?.[1];
const canonicalOf = (html: string) => html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];

test("/ and /features may be indexed, with their own titles and canonicals", async ({ request }) => {
  const home = await (await request.get("/")).text();
  expect(robotsOf(home)).toBe("index, follow");
  expect(canonicalOf(home)).toBe(SITE);
  expect(home).toContain("<title>eLicks21: an unofficial e621 slideshow and following feed</title>");
  // the words a crawler reads without running scripts
  expect(home).toContain("Follow the artists you love");
  expect(home).toContain('href="/features"');

  const features = await (await request.get("/features")).text();
  expect(robotsOf(features)).toBe("index, follow");
  expect(canonicalOf(features)).toBe(`${SITE}/features`);
  expect(features).toContain("<title>What’s inside eLicks21: an unofficial e621 client</title>");
  expect(features).toContain('<meta property="og:title" content="What’s inside eLicks21"/>');
  expect(features).toContain("Any feed as a slideshow, in five styles");
  expect(features).toContain('href="/artists"');
});

test("the app's screens stay hidden from search, with no canonical of their own", async ({ request }) => {
  // (not /post/<id>: its server asks the real e621 for the preview; it keeps the layout's robots too)
  for (const path of ["/following", "/for-you", "/artists", "/search", "/settings/account", "/artist/someone"]) {
    const html = await (await request.get(path)).text();
    expect(robotsOf(html), path).toBe("noindex, nofollow");
    expect(canonicalOf(html), path).toBeUndefined();
  }
});

test("robots.txt lets crawlers in but not /media/, and names the sitemap of the two pages", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Allow: /");
  expect(robots).toContain("Disallow: /media/");
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const locs = [...(await sitemap.text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  expect(locs).toEqual([SITE, `${SITE}/features`]);
});

test("with scripts the app draws the page and the plain HTML stays hidden; the tab's title goes back at the first move", async ({ page }) => {
  await mockE621(page);
  await page.goto("/features");
  await expect(page.getByTestId("features")).toBeVisible();
  await expect(page.locator(".crawl-page")).toBeHidden();
  await expect(page).toHaveTitle("What’s inside eLicks21: an unofficial e621 client");
  await page.getByTestId("feature-artists").click();
  await expect(page).toHaveURL(/\/artists$/);
  await expect(page).toHaveTitle("eLicks21");
});

test("/ still opens Following, and its title stays until you move", async ({ page }) => {
  await mockE621(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/following$/);
  await expect(page.getByTestId("following-signed-out")).toBeVisible();
  await expect(page.locator(".crawl-page")).toBeHidden();
  await expect(page).toHaveTitle("eLicks21: an unofficial e621 slideshow and following feed");
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("/features is a readable page of plain links", async ({ page }) => {
    await page.goto("/features");
    const crawl = page.locator(".crawl-page");
    await expect(crawl).toBeVisible();
    await expect(crawl.getByRole("heading", { level: 1 })).toHaveText("What’s inside");
    await expect(crawl.getByRole("heading", { level: 2 })).toHaveText(["Feeds", "Watch", "Yours"]);
    await expect(crawl.getByRole("listitem")).toHaveCount(11);
    await expect(crawl.getByRole("link", { name: "Artists" })).toHaveAttribute("href", "/artists");
    await expect(crawl.getByRole("link", { name: "eLicks21" })).toHaveAttribute("href", "/");
  });

  test("/ says what it is and links to the features page", async ({ page }) => {
    await page.goto("/");
    const crawl = page.locator(".crawl-page");
    await expect(crawl).toBeVisible();
    await expect(crawl.getByRole("heading", { level: 1 })).toHaveText("eLicks21");
    await expect(crawl.getByRole("link", { name: "See what it does" })).toHaveAttribute("href", "/features");
    await expect(crawl).toContainText("Not run by e621.");
  });
});
