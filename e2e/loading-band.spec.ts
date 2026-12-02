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
  await expect(wells.nth(0)).toHaveAttribute("data-wait", "");
  await expect(wells.nth(1)).toHaveAttribute("data-wait", "");
  await expect(wells.nth(0)).toContainText("posts");
  await expect(wells.nth(1)).toContainText("last post");
  // the bar is 24 × 10, at Link 16%; the glyph is Muted
  const bar = (await wells.nth(0).locator(".hero-stat-bar").boundingBox())!;
  expect([Math.round(bar.width), Math.round(bar.height)]).toEqual([24, 10]);
  // the empty half-strength panel is gone, whatever the state
  await expect(page.locator(".hero-stats-wait")).toHaveCount(0);
  const before = (await stats.boundingBox())!;
  const wellBefore = (await wells.nth(0).boundingBox())!;
  const wordBefore = (await wells.nth(0).locator("small").boundingBox())!;

  tag.open();
  newest.open();
  await expect(wells.nth(0)).toContainText("1.2K");
  await expect(wells.nth(1)).not.toHaveAttribute("data-wait", "");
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
  await expect(well).toHaveAttribute("data-wait", "");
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
  await expect(art).toHaveAttribute("data-wait", "");
  await expect.poll(() => art.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("sk-band");
  pics.open();
  await expect(art).not.toHaveAttribute("data-wait", "");
  await expect(art.locator("img")).toBeVisible();
});

plain("a feed card's picture wears the band while it is on its way", async ({ page }) => {
  await mockE621(page, posts());
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/artist/fox_artist");
  const media = page.getByTestId("card-media").first();
  await expect(media).toHaveAttribute("data-wait", "");
  pics.open();
  await expect(media).not.toHaveAttribute("data-wait", "");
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
  await expect(mark).toHaveAttribute("data-wait", "");
  const box = (await mark.boundingBox())!;
  expect(Math.round(box.width)).toBe(72);
  await expect.poll(() => mark.evaluate((el) => getComputedStyle(el, "::before").animationName)).toBe("sk-band");

  search.open();
  await expect(line).toHaveText(/^Inkbunny · \d+ submissions$/);
  // the posts are in; their icon is still on its way, so the round picture still waits, at the same size
  await expect(mark.locator("img")).toHaveCount(1);
  await expect(mark).toHaveAttribute("data-wait", "");
  expect(Math.round((await mark.boundingBox())!.width)).toBe(72);
  icon.open();
  await expect(mark).not.toHaveAttribute("data-wait", "");
});
