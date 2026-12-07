import { expect, test, devices, type CDPSession, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/**
 * The installed app's navigation on a phone (DECISIONS 2026-12-07): the edge swipe follows the finger
 * over the screen under it and springs back or goes back; the player slides off the same way; a field
 * with focus puts the tab bar away; a tab tap from deep in a stack is one transition. Real touch events
 * through CDP, on an iPhone-sized touch screen, with `navigator.standalone` as a home-screen app has it.
 */

// the iPhone's size and touch, in the Chromium the suite runs (its own default browser is WebKit)
const { viewport, userAgent, isMobile, hasTouch } = devices["iPhone 13"];
test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
  await mockE621(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true, configurable: true }));
});

const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });

/** From the left edge to `to`, holding at the end unless `release`. */
async function drag(cdp: CDPSession, to: number, release = true) {
  await touch(cdp, "touchStart", 4, 400);
  for (let i = 1; i <= 10; i++) await touch(cdp, "touchMove", 4 + ((to - 4) * i) / 10, 400 + i);
  if (release) await touch(cdp, "touchEnd", to, 410);
}

/** The screens on show: during a swipe, the one under the finger and the one under it. */
const shown = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("section.screen")]
      .filter((s) => s.getClientRects().length > 0)
      .map((s) => ({ screen: s.dataset.screen, moved: s.style.transform !== "", fixed: getComputedStyle(s).position === "fixed", top: s.scrollTop })),
  );

const results = (page: Page) => page.locator("[data-screen=results] [data-testid=post-card]");

test("the edge swipe follows the finger over Results at its offset, springs back short, and goes back past a third", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1500);
  await page.locator("[data-screen=results] [data-testid=card-artist]").first().evaluate((el) => (el as HTMLElement).click());
  await expect(page).toHaveURL(/\/artist\//);
  await expect(page.locator(".edge-strip")).toHaveCount(1);
  // (during the push's slide, touches go to the transition's picture, not the page)
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
  const cdp = await page.context().newCDPSession(page);

  await drag(cdp, 120, false);
  expect(await shown(page)).toEqual([
    { screen: "results", moved: true, fixed: true, top: 1500 },
    { screen: "artist", moved: true, fixed: false, top: 0 },
  ]);
  // back toward the edge, slowly, and let go: it springs back
  for (let i = 1; i <= 8; i++) {
    await touch(cdp, "touchMove", 120 - i * 12, 411);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(150);
  await touch(cdp, "touchEnd", 24, 411);
  await expect.poll(() => shown(page)).toEqual([{ screen: "artist", moved: false, fixed: false, top: 0 }]);
  await expect(page).toHaveURL(/\/artist\//);

  // past a third: back on Results, where it was
  await drag(cdp, 260);
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await expect.poll(() => shown(page)).toEqual([{ screen: "results", moved: false, fixed: false, top: 0 }]);
  expect(await page.evaluate(() => window.scrollY)).toBe(1500);
  await expect(page.locator(".edge-dim")).toHaveCount(0);
});

test("the player slides off its screen under the finger", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.getByTestId("play-fab").first().tap();
  await expect(page).toHaveURL(/play=/);
  await expect(page.getByTestId("player")).toBeVisible();
  await expect(page.locator(".edge-strip")).toHaveCount(1);
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
  const cdp = await page.context().newCDPSession(page);
  await drag(cdp, 180, false);
  expect(await page.getByTestId("player").evaluate((el) => (el as HTMLElement).style.transform)).toContain("translate3d(");
  await touch(cdp, "touchEnd", 180, 410);
  await expect(page).not.toHaveURL(/play=/);
  await expect(page.getByTestId("player")).toHaveCount(0);
});

test("a focused field puts the tab bar away; a tap on the edge strip reaches what is under it", async ({ page }) => {
  await page.goto("/search");
  const field = page.getByTestId("search-tags");
  await expect(field).toBeFocused();
  const tube = page.locator(".tube");
  await expect(tube).toHaveCSS("visibility", "hidden");
  await field.blur();
  await expect(tube).toHaveCSS("visibility", "visible");
  // the back button reaches into the strip's 20 px: a tap there still presses it
  await page.touchscreen.tap(18, 34);
  await expect(page).toHaveURL(/\/following$/);
});

test("a tab tap from three screens deep is one transition", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.locator("[data-screen=results] [data-testid=card-artist]").first().evaluate((el) => (el as HTMLElement).click());
  await expect(page).toHaveURL(/\/artist\//);
  await page.evaluate(() => {
    const w = window as unknown as { navs: string[] };
    w.navs = [];
    new MutationObserver(() => {
      const v = document.documentElement.dataset.nav;
      if (v) w.navs.push(v);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-nav"] });
  });
  await page.getByRole("navigation", { name: "Tabs" }).getByRole("link", { name: "Artists", exact: true }).click();
  await expect(page).toHaveURL(/\/artists$/);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { navs: string[] }).navs)).toEqual(["tab"]);
});
