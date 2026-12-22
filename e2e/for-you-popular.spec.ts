import type { Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, pickSite, switchTold, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * For You and Popular each have a place (audit slice 3, step 3; docs/inkbunny/DECISIONS.md 2026-12-21): the second tab is For You on every
 * side, Popular is /popular, and Inkbunny's Search opened from one of its pages leaves your pick alone.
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

for (const [where, viewport] of [
  ["on a phone", PHONE],
  ["on a computer", DESK],
] as const)
  test.describe(where, () => {
    test.use({ viewport });

    test("with stInkBunny picked the second tab is For You, and the switch names the side it is of", async ({ page }) => {
      await setup(page, "ib");
      await page.goto("/following");
      await face(page, "stInkBunny");
      await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
      await page.getByTestId("tab-for-you").click();
      await at(page, "/for-you");
      await expect(page.getByRole("heading", { name: "For You", level: 1 })).toBeVisible();
      await expect(popular(page)).toHaveCount(0);
      await face(page, "eLicks21");
      // your pick is kept for the tabs that follow it
      await page.getByTestId("tab-following").click();
      await face(page, "stInkBunny");
      expect(await saved(page)).toBe('"ib"');
    });

    test("stInkBunny picked on For You: a line says it is e621's and offers Popular; nothing else changes", async ({ page }) => {
      await setup(page, "e6");
      await page.goto("/for-you");
      await pickSite(page, "ib");
      await expect(toast(page)).toContainText("For You is only for e621");
      await at(page, "/for-you");
      await face(page, "eLicks21");
      expect(await saved(page)).toBe('"e6"');
      // it stays as long as every line with a button (6 s, the ring's), not a plain line's 4
      await page.waitForTimeout(4600);
      await toast(page).getByRole("button", { name: "Popular on Inkbunny" }).click({ timeout: 1000 });
      await at(page, "/popular");
      await expect(card(page).first()).toBeVisible();
      await face(page, "stInkBunny");
      await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
      await popular(page).getByRole("button", { name: "Back" }).click();
      await at(page, "/for-you");
      await face(page, "eLicks21");
      expect(await saved(page)).toBe('"e6"');
    });

    test("Popular is in Search on stInkBunny and on Both, not on eLicks21", async ({ page }) => {
      await setup(page, "ib");
      await page.goto("/search");
      const row = page.getByTestId("ib-open-popular");
      await expect(row).toHaveText("Popular on Inkbunny");
      await pickSite(page, "both");
      await expect(page.getByTestId("both-search-text")).toBeVisible();
      await expect(row).toBeVisible();
      await pickSite(page, "e6");
      await expect(row).toHaveCount(0);
      await pickSite(page, "ib");
      await row.click();
      await at(page, "/popular");
      await expect(card(page).first()).toBeVisible();
      await page.goBack();
      await at(page, "/search");
    });
  });

test("a link to Popular opens it on any side; it is part of Both, and e621 has none", async ({ page }) => {
  await setup(page, "e6");
  await page.goto("/popular");
  await expect(card(page).first()).toBeVisible();
  await face(page, "stInkBunny");
  await pickSite(page, "both");
  await face(page, "Both");
  await at(page, "/popular");
  await pickSite(page, "e6");
  await expect(toast(page)).toContainText("This Popular is only for Inkbunny");
  await at(page, "/popular");
  await face(page, "Both");
  expect(await saved(page)).toBe('"both"');
});

test("Popular keeps the reader's place under a post, and starts from the top when opened anew", async ({ page }) => {
  await setup(page, "ib");
  await page.setViewportSize(PHONE);
  await page.goto("/search");
  await page.getByTestId("ib-open-popular").click();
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
  await page.goBack();
  await page.getByTestId("ib-open-popular").click();
  await expect(card(page).first()).toBeVisible();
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

test("signed out of Inkbunny, its Following has a way to Popular", async ({ page }) => {
  await setup(page, "ib");
  await page.goto("/following");
  await page.getByTestId("ib-following-popular").click();
  await at(page, "/popular");
  await expect(card(page).first()).toBeVisible();
  await popular(page).getByRole("button", { name: "Back" }).click();
  await at(page, "/following");
});

test("the line's button does nothing once you have left the page it was about", async ({ page }) => {
  await setup(page, "e6");
  await page.goto("/for-you");
  await pickSite(page, "ib");
  const go = toast(page).getByRole("button", { name: "Popular on Inkbunny" });
  await expect(go).toBeVisible();
  await page.getByTestId("tab-artists").click();
  await at(page, "/artists");
  await go.click();
  await page.waitForTimeout(400);
  await at(page, "/artists");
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
