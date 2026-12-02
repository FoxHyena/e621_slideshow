import { expect, test as base, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";
import { ibOn, mockInkbunny, siteIs, switchTold, test as ibTest } from "./ib-mock";

/**
 * DESIGN.md "A mark for sets and comics on a grid tile" (owner: "B. On the picture"): a glass capsule in the
 * tile picture's bottom left corner. Inkbunny: the pages glyph and the count of a post with more than one page;
 * e621: the glyph alone for a post in a pool. A sign, not a button. The heart is at the right on every tile.
 * Screenshots go to $E6_SHOTS (a folder) when it is set.
 */
const SHOTS = process.env.E6_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });
};

const specs: MockPostSpec[] = [{ id: 3003 }, { id: 3002, pools: [77] }, { id: 3001 }, ...Array.from({ length: 9 }, (_, i) => ({ id: 2990 - i }))];
const tile = (page: Page, id: number | string) => page.locator(`[data-testid=grid-tile][data-post-id="${id}"]`);
const ibId = (sub: number, n = 0) => String(-(sub * 10_000 + n));

async function e6Grid(page: Page) {
  const mock = await mockE621(page, specs);
  mock.pools = [{ id: 77, name: "Riverbank_Tales", post_ids: [3002] }];
  await page.goto("/search?tags=wolf");
  await page.getByTestId("grid-toggle").click();
  await expect(tile(page, 3003)).toBeVisible();
  return mock;
}

base.describe("e621", () => {
  base.use({ viewport: { width: 375, height: 812 } });

  base("a post in a pool has the glyph alone, with no extra request", async ({ page }) => {
    const mock = await e6Grid(page);
    const mark = tile(page, 3002).getByTestId("tile-pages");
    await expect(mark).toBeVisible();
    await expect(mark.locator("svg")).toHaveCount(1);
    await expect(mark).toHaveText("");
    const g = (await mark.locator("svg").boundingBox())!;
    expect(Math.round(g.width)).toBe(12);
    // a tile asks e621 nothing about the pool
    expect(mock.poolLookups).toEqual([]);
    await shot(page, "tile-pages-e621-375");
  });

  base("a post in no pool has no mark", async ({ page }) => {
    await e6Grid(page);
    await expect(tile(page, 3001).getByTestId("tile-pages")).toHaveCount(0);
    await expect(page.getByTestId("tile-pages")).toHaveCount(1);
  });

  base("the capsule is 20 tall, 6 from the picture's left and bottom, in Over-art glass", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3002);
    const art = (await t.locator(".tile-art").boundingBox())!;
    const box = (await t.getByTestId("tile-pages").boundingBox())!;
    expect(Math.round(box.height)).toBe(20);
    expect(Math.round(box.x - art.x)).toBe(6);
    expect(Math.round(art.y + art.height - (box.y + box.height))).toBe(6);
    const css = await t.getByTestId("tile-pages").evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, blur: s.backdropFilter, shadow: s.boxShadow, color: s.color, size: s.fontSize };
    });
    expect(css.bg).toBe("rgba(2, 15, 35, 0.55)");
    expect(css.blur).toBe("blur(12px)");
    expect(css.shadow).toContain("rgba(255, 255, 255, 0.16)");
    expect(css.color).toBe("rgb(255, 255, 255)");
    expect(css.size).toBe("12px");
    // inside the picture, so it sinks with it
    await expect(t.locator(".tile-art > [data-testid=tile-pages]")).toHaveCount(1);
  });

  base("the spoken name says it is in a comic; a tap still turns the feed to a list at that post", async ({ page }) => {
    await e6Grid(page);
    await expect(tile(page, 3002)).toHaveAttribute("aria-label", /, in a comic$/);
    await expect(tile(page, 3001)).not.toHaveAttribute("aria-label", /comic/);
    // a tap on the capsule itself is the tile's tap
    await tile(page, 3002).getByTestId("tile-pages").click({ force: true });
    await expect(page.getByTestId("feed")).toBeVisible();
    await expect(page.getByTestId("grid-toggle")).toHaveAttribute("aria-label", "Show as grid");
    await expect(page.locator('[data-testid=post-card][data-post-id="3002"]')).toBeInViewport();
    await expect(page.getByTestId("viewer")).toHaveCount(0);
  });

  base("the heart is at the right of the tile", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3001);
    const row = (await t.locator(".tile-nums").boundingBox())!;
    const heart = (await t.locator(".tile-favs").boundingBox())!;
    expect(row.x + row.width - (heart.x + heart.width)).toBeLessThanOrEqual(5);
  });
});

ibTest.describe("Inkbunny", () => {
  ibTest.use({ viewport: { width: 375, height: 812 } });
  ibTest.beforeEach(async ({ page, hosts }) => {
    hosts.allowE621();
    await mockE621(page);
    await mockInkbunny(page, [
      { id: 9003, artist: "Fox_Painter", pages: 5 },
      { id: 9002, artist: "Fox_Painter" },
      { id: 9001, artist: "Shy_Painter", pages: 2 },
      ...Array.from({ length: 9 }, (_, i) => ({ id: 8990 - i })),
    ]);
    await switchTold(page);
    await ibOn(page);
    await siteIs(page, "ib");
    await page.goto("/search?site=ib&text=fox");
    await page.getByTestId("grid-toggle").click();
    await expect(tile(page, ibId(9003))).toBeVisible();
  });

  ibTest("a post with more than one page shows the glyph and the count", async ({ page }) => {
    const mark = tile(page, ibId(9003)).getByTestId("tile-pages");
    await expect(mark).toHaveText("5");
    await expect(mark.locator("svg")).toHaveCount(1);
    await expect(tile(page, ibId(9001)).getByTestId("tile-pages")).toHaveText("2");
    await expect(tile(page, ibId(9003))).toHaveAttribute("aria-label", /, 5 pages$/);
    await shot(page, "tile-pages-inkbunny-375");
  });

  ibTest("a post of one page shows no capsule", async ({ page }) => {
    await expect(tile(page, ibId(9002)).getByTestId("tile-pages")).toHaveCount(0);
    await expect(tile(page, ibId(9002))).not.toHaveAttribute("aria-label", /pages/);
  });

  ibTest("the capsule's place and size, and a tap on it turns the feed to a list", async ({ page }) => {
    const t = tile(page, ibId(9003));
    const art = (await t.locator(".tile-art").boundingBox())!;
    const box = (await t.getByTestId("tile-pages").boundingBox())!;
    expect(Math.round(box.height)).toBe(20);
    expect(Math.round(box.x - art.x)).toBe(6);
    expect(Math.round(art.y + art.height - (box.y + box.height))).toBe(6);
    await t.getByTestId("tile-pages").click({ force: true });
    await expect(page.getByTestId("feed")).toBeVisible();
    await expect(page.getByTestId("grid-toggle")).toHaveAttribute("aria-label", "Show as grid");
    await expect(page.locator(`[data-testid=post-card][data-post-id="${ibId(9003)}"]`)).toBeInViewport();
  });

  ibTest("the heart is at the right of an Inkbunny tile, which has no score", async ({ page }) => {
    const t = tile(page, ibId(9002));
    await expect(t.locator(".tile-up")).toHaveCount(0);
    const row = (await t.locator(".tile-nums").boundingBox())!;
    const heart = (await t.locator(".tile-favs").boundingBox())!;
    expect(row.x + row.width - (heart.x + heart.width)).toBeLessThanOrEqual(5);
    expect(heart.x - row.x).toBeGreaterThan(row.width / 2);
  });
});
