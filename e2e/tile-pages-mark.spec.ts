import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";
import { ibOn, mockInkbunny, siteIs, switchTold, test as ibTest } from "./ib-mock";

/**
 * DESIGN.md "A mark for sets and comics on a grid tile" (owner: "B. On the picture"): a glass capsule in the
 * tile picture's bottom left corner. Inkbunny: the pages glyph and the count of a post with more than one page;
 * e621: the glyph alone for a post in a pool (a series or a collection: the tile can't tell without a request,
 * so its spoken name says "in a pool"). A sign, not a button. It comes in with the picture. The heart is at the
 * right on every tile. Screenshots go to $E6_SHOTS (a folder) when it is set.
 */
const SHOTS = process.env.E6_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: "disabled" });
};

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const specs: MockPostSpec[] = [
  { id: 3003 },
  { id: 3002, pools: [77] },
  { id: 3001 },
  { id: 3004, pools: [88] },
  { id: 3005, ext: "webm", duration: 5, pools: [77] },
  ...Array.from({ length: 9 }, (_, i) => ({ id: 2990 - i })),
];
const tile = (page: Page, id: number | string) => page.locator(`[data-testid=grid-tile][data-post-id="${id}"]`);
const ibId = (sub: number, n = 0) => String(-(sub * 10_000 + n));
const centre = async (el: Locator) => {
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

async function e6Grid(page: Page, before?: () => Promise<unknown>) {
  const mock = await mockE621(page, specs);
  mock.pools = [
    { id: 77, name: "Riverbank_Tales", post_ids: [3002, 3005] },
    { id: 88, name: "Favourite_wolves", category: "collection", post_ids: [3004] },
  ];
  // a video's preview is its own file, which an <img> can't read: stand a picture in
  await page.route("https://static1.e621.net/data/mock/3005.webm", (r) => r.fulfill({ body: PNG, contentType: "image/png" }));
  await before?.();
  await page.goto("/search?tags=wolf");
  await page.getByTestId("grid-toggle").click();
  await expect(tile(page, 3003)).toBeVisible();
  return mock;
}

async function checkPlace(t: Locator) {
  const art = (await t.locator(".tile-art").boundingBox())!;
  const box = (await t.getByTestId("tile-pages").boundingBox())!;
  expect(Math.round(box.height)).toBe(20);
  expect(Math.round(box.x - art.x)).toBe(6);
  expect(Math.round(art.y + art.height - (box.y + box.height))).toBe(6);
  // inside the picture
  expect(box.x + box.width).toBeLessThanOrEqual(art.x + art.width - 6 + 0.5);
}

base.describe("e621 at 375", () => {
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
  });

  base("a post in a collection has the glyph too, and says it is in a pool", async ({ page }) => {
    await e6Grid(page);
    await expect(tile(page, 3004).getByTestId("tile-pages")).toBeVisible();
    await expect(tile(page, 3004)).toHaveAttribute("aria-label", /, in a pool$/);
  });

  base("the capsule is 20 tall, 6 from the picture's left and bottom, in Over-art glass", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3002);
    await checkPlace(t);
    const css = await t.getByTestId("tile-pages").evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, blur: s.backdropFilter, shadow: s.boxShadow, color: s.color, size: s.fontSize };
    });
    expect(css.bg).toBe("rgba(2, 15, 35, 0.55)");
    expect(css.blur).toBe("blur(12px)");
    expect(css.shadow).toContain("rgba(255, 255, 255, 0.16)");
    expect(css.color).toBe("rgb(255, 255, 255)");
    expect(css.size).toBe("12px");
    await expect(t.locator(".tile-art > [data-testid=tile-pages]")).toHaveCount(1);
  });

  base("the spoken name says it is in a pool; a tap on the capsule's spot turns the feed to a list at that post", async ({ page }) => {
    await e6Grid(page);
    await expect(tile(page, 3002)).toHaveAttribute("aria-label", /, in a pool$/);
    await expect(tile(page, 3001)).not.toHaveAttribute("aria-label", /pool/);
    const at = await centre(tile(page, 3002).getByTestId("tile-pages"));
    await page.mouse.click(at.x, at.y);
    await expect(page.getByTestId("feed")).toBeVisible();
    await expect(page.getByTestId("grid-toggle")).toHaveAttribute("aria-label", "Show as grid");
    await expect(page.locator('[data-testid=post-card][data-post-id="3002"]')).toBeInViewport();
    await expect(page.getByTestId("viewer")).toHaveCount(0);
  });

  base("a video with pages keeps its disc in the centre and has the capsule, not overlapping", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3005);
    await expect(t.getByTestId("tile-pages")).toBeVisible();
    await expect(t.locator(".tile-video")).toBeVisible();
    const disc = (await t.locator(".tile-video").boundingBox())!;
    const cap = (await t.getByTestId("tile-pages").boundingBox())!;
    const overlap = disc.x < cap.x + cap.width && cap.x < disc.x + disc.width && disc.y < cap.y + cap.height && cap.y < disc.y + disc.height;
    expect(overlap).toBe(false);
  });

  base("held, the capsule sinks with the picture", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3002);
    const before = (await t.getByTestId("tile-pages").boundingBox())!;
    await t.evaluate((el) => el.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true, clientX: 10, clientY: 10 })));
    await expect(t).toHaveAttribute("data-held", "true");
    await page.waitForTimeout(300);
    const art = await t.locator(".tile-art").evaluate((el) => getComputedStyle(el).transform);
    expect(art).toBe("matrix(0.96, 0, 0, 0.96, 0, 0)");
    const after = (await t.getByTestId("tile-pages").boundingBox())!;
    expect(after.width / before.width).toBeCloseTo(0.96, 2);
    await t.evaluate((el) => el.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "touch", bubbles: true })));
  });

  base("the heart is at the right of the tile", async ({ page }) => {
    await e6Grid(page);
    const t = tile(page, 3001);
    const row = (await t.locator(".tile-nums").boundingBox())!;
    const heart = (await t.locator(".tile-favs").boundingBox())!;
    expect(row.x + row.width - (heart.x + heart.width)).toBeLessThanOrEqual(5);
  });

  base("a waiting tile has no capsule until its picture is in", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await e6Grid(page, () => page.route("https://static1.e621.net/data/mock/3002.png", async (r) => {
      await gate;
      await r.fulfill({ body: PNG, contentType: "image/png" });
    }));
    await expect(tile(page, 3002)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(tile(page, 3002).getByTestId("tile-pages")).toHaveCount(0);
    release();
    await expect(tile(page, 3002).getByTestId("tile-pages")).toBeVisible();
  });

  base("a picture that fails never gets a capsule", async ({ page }) => {
    await e6Grid(page, () => page.route("https://static1.e621.net/data/mock/3002.png", (r) => r.abort()));
    await expect(tile(page, 3005).getByTestId("tile-pages")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(tile(page, 3002).getByTestId("tile-pages")).toHaveCount(0);
  });
});

base.describe("e621 at 320", () => {
  base.use({ viewport: { width: 320, height: 700 } });
  base("the capsule keeps its place and size on the narrowest tile", async ({ page }) => {
    await e6Grid(page);
    await checkPlace(tile(page, 3002));
    const art = (await tile(page, 3002).locator(".tile-art").boundingBox())!;
    expect(art.width).toBeLessThan(95);
  });
});

ibTest.describe("Inkbunny", () => {
  ibTest.use({ viewport: { width: 375, height: 812 } });
  const subs = [
    { id: 9004, artist: "Fox_Painter", pages: 12 },
    { id: 9003, artist: "Fox_Painter", pages: 5 },
    { id: 9002, artist: "Fox_Painter" },
    { id: 9001, artist: "Shy_Painter", pages: 2 },
    ...Array.from({ length: 9 }, (_, i) => ({ id: 8990 - i })),
  ];
  ibTest.beforeEach(async ({ page, hosts }) => {
    hosts.allowE621();
    await mockE621(page);
    await mockInkbunny(page, subs);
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

  ibTest("a count of two digits fits inside the picture", async ({ page }) => {
    await expect(tile(page, ibId(9004)).getByTestId("tile-pages")).toHaveText("12");
    await checkPlace(tile(page, ibId(9004)));
  });

  ibTest("a post of one page shows no capsule", async ({ page }) => {
    await expect(tile(page, ibId(9002)).getByTestId("tile-pages")).toHaveCount(0);
    await expect(tile(page, ibId(9002))).not.toHaveAttribute("aria-label", /pages/);
  });

  ibTest("the capsule's place and size, and a tap on its spot turns the feed to a list", async ({ page }) => {
    const t = tile(page, ibId(9003));
    await expect(t.getByTestId("tile-pages")).toBeVisible();
    await checkPlace(t);
    const at = await centre(t.getByTestId("tile-pages"));
    await page.mouse.click(at.x, at.y);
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
