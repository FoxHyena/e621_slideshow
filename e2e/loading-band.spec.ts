import { expect, test as plain, type Page, type Route } from "@playwright/test";
import { IB_WORKER, ibOn, ibSubs, mockInkbunny, test as ibTest } from "./ib-mock";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * A waiting picture wears the band; the artist page while it loads (DESIGN.md "A waiting picture wears the band"
 * and "The artist page while it loads", owner: "Every one", "Yes, lock it"). Answers are held with the mocks
 * (a later `page.route` runs first and lets go with `fallback`); nothing leaves for a real site.
 */

/** A gate: requests wait here until `open()`. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}
const hold = (page: Page, url: string | RegExp, g: ReturnType<typeof gate>, only?: (r: Route) => boolean) =>
  page.route(url, async (route) => {
    if (only && !only(route)) return route.fallback();
    await g.opened;
    return route.fallback();
  });

function posts(): MockPostSpec[] {
  return Array.from({ length: 12 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" }));
}

plain("the artist page's wells: all there while it loads, the same box before and after, no 50% panel", async ({ page }) => {
  const mock = await mockE621(page, posts());
  mock.tagCounts = { fox_artist: 1234 };
  const tag = gate();
  const newest = gate();
  await hold(page, "https://e621.net/tags.json**", tag);
  await hold(page, "https://e621.net/posts.json**", newest, (r) => new URL(r.request().url()).searchParams.get("tags")?.includes("order:id_desc") ?? false);
  await page.goto("/artist/fox_artist");

  const stats = page.getByTestId("artist-stats");
  const wells = stats.locator(".hero-stat");
  // "posts" and "last post", from the start; each is waiting, with its bar, and the page says it is busy
  await expect(wells).toHaveCount(2);
  await expect(stats).toHaveAttribute("aria-busy", "true");
  await expect(wells.nth(0)).toHaveAttribute("data-pic-wait", "");
  await expect(wells.nth(1)).toHaveAttribute("data-pic-wait", "");
  await expect(wells.nth(0)).toContainText("posts");
  await expect(wells.nth(1)).toContainText("last post");
  // the bar is 24 × 10, at Link 16%; the glyph is Muted
  const bar = (await wells.nth(0).locator(".hero-stat-bar").boundingBox())!;
  expect([Math.round(bar.width), Math.round(bar.height)]).toEqual([24, 10]);
  // a screen reader hears "loading" in each, and nothing else of the stats until they are all there
  await expect(wells.nth(0).locator(".sr-only").last()).toHaveText("loading");
  const before = (await stats.boundingBox())!;
  const wellBefore = (await wells.nth(0).boundingBox())!;
  const wordBefore = (await wells.nth(0).locator("small").boundingBox())!;

  tag.open();
  newest.open();
  await expect(wells.nth(0)).toContainText("1.2K");
  await expect(wells.nth(1)).not.toHaveAttribute("data-pic-wait", "");
  await expect(stats).toHaveAttribute("aria-busy", "false");
  await expect(wells).toHaveCount(2);
  const after = (await stats.boundingBox())!;
  const wellAfter = (await wells.nth(0).boundingBox())!;
  const wordAfter = (await wells.nth(0).locator("small").boundingBox())!;
  // no layout jump when the numbers arrive
  expect(after.height).toBe(before.height);
  expect(wellAfter.height).toBe(wellBefore.height);
  expect(wordAfter.y).toBe(wordBefore.y);
});

plain("a waiting band is drawn on a waiting well: moving, or still with reduced motion", async ({ page }) => {
  const mock = await mockE621(page, posts());
  mock.tagCounts = { fox_artist: 1234 };
  const tag = gate();
  await hold(page, "https://e621.net/tags.json**", tag);
  await page.goto("/artist/fox_artist");
  const well = page.getByTestId("artist-stats").locator(".hero-stat").first();
  await expect(well).toHaveAttribute("data-pic-wait", "");
  const band = () => well.evaluate((el) => getComputedStyle(el, "::after").animationName);
  // it starts after 200 ms, and runs the skeleton's own sweep
  await expect.poll(band).toBe("sk-band");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(band).toBe("pic-rest");
  const steady = await well.evaluate((el) => getComputedStyle(el, "::after").backgroundImage);
  expect(steady).not.toContain("gradient(100deg");
  tag.open();
});

plain("a waiting tile wears the band and loses it once its picture has loaded", async ({ page }) => {
  await mockE621(page, posts());
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/artist/fox_artist");
  await page.getByTestId("grid-toggle").click();
  const tiles = page.getByTestId("grid-tile");
  const art = tiles.first().locator(".tile-art");
  await expect(art).toHaveAttribute("data-pic-wait", "");
  await expect.poll(() => art.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("sk-band");
  pics.open();
  await expect(art).not.toHaveAttribute("data-pic-wait", "");
  await expect(art.locator("img")).toBeVisible();
});

plain("a feed card's picture wears the band while it is on its way", async ({ page }) => {
  await mockE621(page, posts());
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/artist/fox_artist");
  const media = page.getByTestId("card-media").first();
  await expect(media).toHaveAttribute("data-pic-wait", "");
  pics.open();
  await expect(media).not.toHaveAttribute("data-pic-wait", "");
});

ibTest("the Inkbunny artist's line reads \"Inkbunny\" until the count; its round picture wears the band and loses it", async ({ page }) => {
  await ibOn(page);
  await mockE621(page);
  await mockInkbunny(page, ibSubs(5).map((s) => ({ ...s, artist: "Fox_Painter" })));
  const search = gate();
  const icon = gate();
  await hold(page, /\/ib\/api\/search\.php$/, search);
  await hold(page, `${IB_WORKER}/img/usericons/**`, icon);
  await page.goto("/ib-artist/Fox_Painter");
  const line = page.getByTestId("ib-artist-count");
  const mark = page.getByTestId("artist-hero").getByTestId("avatar");
  // no stats panel on this page; the picture is waiting (its address comes with their first posts)
  await expect(line).toHaveText("Inkbunny");
  await expect(page.getByTestId("artist-stats")).toHaveCount(0);
  await expect(mark).toHaveAttribute("data-pic-wait", "");
  const box = (await mark.boundingBox())!;
  expect(Math.round(box.width)).toBe(72);
  await expect.poll(() => mark.evaluate((el) => getComputedStyle(el, "::before").animationName)).toBe("sk-band");

  search.open();
  await expect(line).toHaveText(/^Inkbunny · \d+ submissions$/);
  // the posts are in; their icon is still on its way, so the round picture still waits, at the same size
  await expect(mark.locator("img")).toHaveCount(1);
  await expect(mark).toHaveAttribute("data-pic-wait", "");
  expect(Math.round((await mark.boundingBox())!.width)).toBe(72);
  icon.open();
  await expect(mark).not.toHaveAttribute("data-pic-wait", "");
});

plain("the band is only on the picture wells: the video's buffering disc keeps its own look", async ({ page }) => {
  await mockE621(page, posts());
  await page.goto("/artist/fox_artist");
  await page.getByTestId("post-card").first().waitFor();
  const an = await page.evaluate(() => {
    // the viewer's disc carries its own `data-wait`; the band's attribute is `data-pic-wait`
    const d = document.createElement("div");
    d.className = "video-disc";
    d.setAttribute("data-wait", "");
    document.body.append(d);
    const a = getComputedStyle(d, "::after").animationName;
    d.remove();
    return a;
  });
  expect(an).toBe("none");
});

plain("a tile below the fold wears the band when it is seen, not while it is out of view", async ({ page }) => {
  await mockE621(page, Array.from({ length: 60 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" })));
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/artist/fox_artist");
  await page.getByTestId("grid-toggle").click();
  const tiles = page.getByTestId("grid-tile");
  await expect(tiles.first().locator(".tile-art")).toHaveAttribute("data-pic-view", "");
  const far = tiles.nth(40).locator(".tile-art");
  await expect(far).toHaveCount(1);
  // out of view: waiting, but not started
  await expect(far).toHaveAttribute("data-pic-wait", "");
  await expect(far).not.toHaveAttribute("data-pic-view", "");
  expect(await far.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("none");
  await far.scrollIntoViewIfNeeded();
  await expect(far).toHaveAttribute("data-pic-view", "");
  await expect.poll(() => far.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("sk-band");
  pics.open();
});

plain("a picture that fails leaves its well, with no band running", async ({ page }) => {
  await mockE621(page, posts());
  await page.route("https://static1.e621.net/**", (r) => r.abort());
  await page.goto("/artist/fox_artist");
  await page.getByTestId("grid-toggle").click();
  const art = page.getByTestId("grid-tile").first().locator(".tile-art");
  await expect(art).toBeVisible();
  await expect(art).not.toHaveAttribute("data-pic-wait", "");
  expect(await art.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("none");
});

plain("a cached picture never wears the band when its tile is drawn again", async ({ page }) => {
  await mockE621(page, posts());
  await page.goto("/artist/fox_artist");
  await page.getByTestId("grid-toggle").click();
  const art = page.getByTestId("grid-tile").first().locator(".tile-art");
  await expect(art.locator("img")).toBeVisible();
  await expect(art).not.toHaveAttribute("data-pic-wait", "");
  // back to the feed and to the grid again: the files are in the cache, so the wells never start
  await page.getByTestId("grid-toggle").click();
  await page.getByTestId("post-card").first().waitFor();
  await page.getByTestId("grid-toggle").click();
  const again = page.getByTestId("grid-tile").first().locator(".tile-art");
  await expect(again.locator("img")).toBeVisible();
  await page.waitForTimeout(400);
  expect(await again.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("none");
});

plain("the viewer's picture: its well while the file is on its way, no band, the spinner over it, gone once it is in", async ({ page }) => {
  await mockE621(page, posts());
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/artist/fox_artist");
  const card = page.getByTestId("card-media").first();
  await expect(card).toBeVisible();
  await card.click();
  const well = page.getByTestId("viewer-well");
  // one waiting sign on the viewer's picture: the spinner, never the band too (owner: "Yes, drop it")
  await expect(well).not.toHaveAttribute("data-pic-wait", "");
  expect(await well.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("none");
  expect((await well.boundingBox())!.width).toBeGreaterThan(50);
  await expect(page.getByLabel("Loading image")).toBeVisible();
  pics.open();
  await expect(well).toHaveCount(0);
  await expect(page.getByTestId("viewer-pic").locator("img").first()).toBeVisible();
});

plain("the viewer's picture failing: the well stays, still, and no spinner", async ({ page }) => {
  await mockE621(page, posts());
  await page.route("https://static1.e621.net/**", (r) => r.abort());
  await page.goto("/artist/fox_artist");
  await page.getByTestId("card-media").first().click();
  const well = page.getByTestId("viewer-well");
  await expect(well).toBeVisible();
  await expect(well).not.toHaveAttribute("data-pic-wait", "");
  await page.waitForTimeout(900);
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
});

plain("the stats when the newest-post read fails, or finds none: the well leaves and the page stops being busy", async ({ page }) => {
  const mock = await mockE621(page, posts());
  mock.tagCounts = { fox_artist: 1234 };
  mock.searchFails = (tags) => tags.includes("order:id_desc");
  await page.goto("/artist/fox_artist");
  const stats = page.getByTestId("artist-stats");
  await expect(stats.locator(".hero-stat")).toHaveCount(1);
  await expect(stats.locator(".hero-stat").first()).toContainText("1.2K");
  await expect(stats).toHaveAttribute("aria-busy", "false");
  await expect(stats.locator('[data-stat="last"]')).toHaveCount(0);
});
