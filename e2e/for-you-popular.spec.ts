import type { Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, pickSite, switchTold, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * For You and Popular each have a place (audit slice 3, step 3; docs/inkbunny/DECISIONS.md 2026-12-21): the second tab is Popular, /popular, on
 * stInkBunny and For You, /for-you, on eLicks21 and Both; neither ever shows at the other's address. Inkbunny's Search opened from one of
 * its pages leaves your pick alone.
 */
const PHONE = { width: 375, height: 812 };
const DESK = { width: 1280, height: 800 };
test.beforeEach(({ hosts }) => hosts.allowE621());

const saved = (page: Page) => page.evaluate(() => localStorage.getItem("e6ss:v1:site"));
const sw = (page: Page) => page.getByTestId("site-switch");
const face = (page: Page, name: string) => expect(sw(page)).toHaveAccessibleName(new RegExp(`Showing ${name}`));
const toast = (page: Page) => page.locator("[data-sonner-toast]");
const at = (page: Page, path: string) => expect.poll(() => page.evaluate(() => location.pathname + location.search)).toBe(path);
const popular = (page: Page) => page.getByTestId("ib-popular");
const card = (page: Page) => popular(page).getByTestId("post-card");

async function setup(page: Page, site: "e6" | "ib" | "both") {
  await mockE621(page);
  const ib = await mockInkbunny(page);
  await ibOn(page);
  await switchTold(page);
  await page.addInitScript((s) => {
    if (!localStorage.getItem("e6ss:v1:site")) localStorage.setItem("e6ss:v1:site", JSON.stringify(s));
  }, site);
  return ib;
}

/** the names in the bar, in order */
const tabs = (page: Page) => page.locator('[data-testid^="tab-"]:not([data-testid="tab-goo"])').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.slice(4)).join(" "));
const WITH_POPULAR = "following popular artists settings";
const WITH_FOR_YOU = "following for-you artists settings";
const lit = (page: Page, tab: string) => expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute("aria-current", "page");

for (const [where, viewport] of [
  ["on a phone", PHONE],
  ["on a computer", DESK],
] as const)
  test.describe(where, () => {
    test.use({ viewport });

    test("the second tab is Popular on stInkBunny, at its own address, and For You on eLicks21 and Both", async ({ page }) => {
      await setup(page, "ib");
      await page.goto("/following");
      await face(page, "stInkBunny");
      expect(await tabs(page)).toBe(WITH_POPULAR);
      await expect(page.getByTestId("tab-popular")).toHaveText("Popular");
      await page.getByTestId("tab-popular").click();
      await at(page, "/popular");
      await lit(page, "popular");
      await expect(page.getByRole("heading", { name: "Popular", level: 1 })).toBeVisible();
      await expect(card(page).first()).toBeVisible();
      await face(page, "stInkBunny");
      await page.getByTestId("tab-following").click();
      await at(page, "/following");
      for (const site of ["both", "e6"] as const) {
        await pickSite(page, site);
        await expect.poll(() => tabs(page)).toBe(WITH_FOR_YOU);
      }
      await page.getByTestId("tab-for-you").click();
      await at(page, "/for-you");
      await lit(page, "for-you");
    });

    test("a pick on For You or on Popular opens the other: the same tab, on the side you picked", async ({ page }) => {
      await setup(page, "e6");
      await page.goto("/following");
      await page.getByTestId("tab-for-you").click();
      await at(page, "/for-you");
      await face(page, "eLicks21");
      await pickSite(page, "ib");
      await at(page, "/popular");
      await expect(card(page).first()).toBeVisible();
      await lit(page, "popular");
      expect(await tabs(page)).toBe(WITH_POPULAR);
      await face(page, "stInkBunny");
      await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
      expect(await saved(page)).toBe('"ib"');
      for (const [site, name] of [["both", "Both"], ["e6", "eLicks21"]] as const) {
        await pickSite(page, site);
        await at(page, "/for-you");
        await lit(page, "for-you");
        await expect(popular(page)).toBeHidden();
        await face(page, name);
        await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
        expect(await saved(page)).toBe(`"${site}"`);
        await pickSite(page, "ib");
        await at(page, "/popular");
      }
      // each took the other's place: nothing was said, and Back is not a walk through the picks
      await expect(toast(page)).toHaveCount(0);
      await page.goBack();
      await at(page, "/following");
    });
  });

test("a link to Popular or to For You opens that page whatever side is picked, with its own tab lit; your pick is kept for the rest", async ({ page }) => {
  await setup(page, "both");
  await page.goto("/popular");
  await expect(card(page).first()).toBeVisible();
  await face(page, "stInkBunny");
  await lit(page, "popular");
  expect(await tabs(page)).toBe(WITH_POPULAR);
  expect(await saved(page)).toBe('"both"');
  await page.getByTestId("tab-following").click();
  await face(page, "Both");
  await expect.poll(() => tabs(page)).toBe(WITH_FOR_YOU);

  await pickSite(page, "ib");
  await page.goto("/for-you");
  await expect(page.getByRole("heading", { name: "For You", level: 1 })).toBeVisible();
  await face(page, "eLicks21");
  await lit(page, "for-you");
  expect(await tabs(page)).toBe(WITH_FOR_YOU);
  expect(await saved(page)).toBe('"ib"');
  await page.getByTestId("tab-artists").click();
  await face(page, "stInkBunny");
  await expect.poll(() => tabs(page)).toBe(WITH_POPULAR);
});

test("S goes round the sides from For You through Popular, and For You is where you left it", async ({ page }) => {
  await setup(page, "e6");
  await page.goto("/for-you");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1800));
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(1000);
  await page.keyboard.press("s");
  await at(page, "/popular");
  await face(page, "stInkBunny");
  await expect(card(page).first()).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(10);
  await page.waitForTimeout(900);
  await page.keyboard.press("s");
  await at(page, "/for-you");
  await face(page, "Both");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(80);
  await page.waitForTimeout(900);
  await page.keyboard.press("s");
  await face(page, "eLicks21");
  await at(page, "/for-you");
});

test("on a phone a flick on For You goes on to Popular, and on from there to For You on Both", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await setup(page, "e6");
  await page.goto("/for-you");
  await face(page, "eLicks21");
  const flick = async () => {
    await page.waitForTimeout(900);
    const b = (await sw(page).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 15);
    await page.mouse.move(x, y - 30);
    await page.mouse.up();
  };
  await flick();
  await at(page, "/popular");
  await face(page, "stInkBunny");
  await flick();
  await at(page, "/for-you");
  await face(page, "Both");
});

test("Search from Popular is Inkbunny's on every pick, and the pick stays", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await setup(page, "both");
  for (const [pick, path] of [["both", "/search?site=ib"], ["ib", "/search"]] as const) {
    await page.goto("/following");
    if (pick === "ib") await pickSite(page, "ib");
    await page.goto("/popular");
    await popular(page).getByRole("button", { name: "Search" }).click();
    await at(page, path);
    await expect(page.getByTestId("ib-search-text")).toBeVisible();
    await face(page, "stInkBunny");
    expect(await saved(page)).toBe(`"${pick}"`);
  }
});

test("a post opened from Popular keeps Popular lit, and Popular's tab goes back to it", async ({ page }) => {
  await setup(page, "ib");
  await page.goto("/popular");
  await card(page).first().getByTestId("card-open").click();
  await expect.poll(() => page.evaluate(() => location.pathname)).toMatch(/^\/ib-post\//);
  await lit(page, "popular");
  await page.getByTestId("tab-popular").click();
  await at(page, "/popular");
  await expect(card(page).first()).toBeVisible();
});

test("a pick with Inkbunny's posts slow to come still opens Popular at once; a double pick lands on the last", async ({ page }) => {
  await setup(page, "e6");
  await page.goto("/for-you");
  await face(page, "eLicks21");
  await page.route("https://ib-worker.test/**", async (r) => {
    await new Promise((ok) => setTimeout(ok, 2500));
    await r.fallback();
  });
  await pickSite(page, "ib");
  await expect(page.getByRole("heading", { name: "Popular", level: 1 })).toBeVisible({ timeout: 2000 });
  await at(page, "/popular");
  await pickSite(page, "e6");
  await at(page, "/for-you");
  await page.waitForTimeout(3000);
  await at(page, "/for-you");
  await face(page, "eLicks21");
});

test("Popular keeps the reader's place under a post, and its tab goes to the top", async ({ page }) => {
  await setup(page, "ib");
  await page.setViewportSize(PHONE);
  await page.goto("/following");
  await page.getByTestId("tab-popular").click();
  await expect(card(page).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 2400));
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(1500);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-testid="ib-popular"] [data-testid="post-card"]')].find((e) => e.getBoundingClientRect().bottom > 200);
    el?.querySelector<HTMLElement>('[data-testid="card-open"]')?.click();
  });
  await expect.poll(() => page.evaluate(() => location.pathname)).toMatch(/^\/ib-post\//);
  await page.goBack();
  await at(page, "/popular");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(80);
  // tapped again, the tab goes to its top
  await page.getByTestId("tab-popular").click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(10);
});

test("Search from an Inkbunny page on eLicks21 is Inkbunny's, and your pick stays; a pick there keeps what you typed", async ({ page }) => {
  const ib = await setup(page, "e6");
  ib.users = [{ id: "78", value: "Other_Artist" }];
  await page.goto("/ib-artist/Nobody_Here");
  await page.getByTestId("ib-artist-missing").getByRole("button", { name: "Search" }).click();
  await at(page, "/search?site=ib");
  await face(page, "stInkBunny");
  expect(await saved(page)).toBe('"e6"');
  await page.getByTestId("ib-search-text").fill("red fox");
  await pickSite(page, "e6");
  await at(page, "/search");
  await face(page, "eLicks21");
  await expect(page.locator('[role="search"] :is(input, textarea):visible').first()).toHaveValue("red fox");
  await pickSite(page, "ib");
  await at(page, "/search");
  await expect(page.getByTestId("ib-search-text")).toHaveValue("red fox");
  expect(await saved(page)).toBe('"ib"');
});

test("a reload of Inkbunny's own Search is still Inkbunny's", async ({ page }) => {
  await setup(page, "e6");
  await page.goto("/search?site=ib");
  await expect(page.getByTestId("ib-search-text")).toBeVisible();
  await face(page, "stInkBunny");
  expect(await saved(page)).toBe('"e6"');
});

test("with Inkbunny off, links to Popular and to Inkbunny's Search open in Inkbunny's colours, as its other links do, and there is no switch", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page);
  await page.goto("/popular");
  await expect(card(page).first()).toBeVisible();
  await expect(sw(page)).toHaveCount(0);
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await page.goto("/search?site=ib");
  await expect(page.getByTestId("ib-search-text")).toBeVisible();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await page.getByTestId("tab-for-you").click();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
});
