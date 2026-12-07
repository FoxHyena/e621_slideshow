import { expect, test, devices, type CDPSession, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/**
 * Review of baa74e4 (the edge swipe that follows the finger, the 20 px strip, the focused-field rule,
 * the autofocus after the slide): proofs of what it breaks. Same phone set-up as e2e/edge-swipe.spec.ts.
 * These fail at baa74e4 and later; the sheet, pinch and Back-to-Search ones pass on its parent c0e21c1
 * (the second-finger ones need the strip, which the parent doesn't have).
 * Then the fixes' own cases: a Back from elsewhere and a turn of the phone mid-swipe, and a sheet's
 * edge swipe with no strip over it.
 */

const { viewport, userAgent, isMobile, hasTouch } = devices["iPhone 13"];
test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
  await mockE621(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true, configurable: true }));
});

type Pt = { x: number; y: number; id: number };
const touches = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", touchPoints: Pt[]) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints });

const results = (page: Page) => page.locator("[data-screen=results] [data-testid=post-card]");

/** Search → Results → an artist, the push's slide over. */
async function toArtist(page: Page) {
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.locator("[data-screen=results] [data-testid=card-artist]").first().evaluate((el) => (el as HTMLElement).click());
  await expect(page).toHaveURL(/\/artist\//);
  await expect(page.locator(".edge-strip")).toHaveCount(1);
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
}

const swipeState = (page: Page) =>
  page.evaluate(() => ({
    dims: document.querySelectorAll(".edge-dim").length,
    shown: [...document.querySelectorAll<HTMLElement>("section.screen")].filter((s) => s.getClientRects().length > 0).map((s) => s.dataset.screen),
    moved: [...document.querySelectorAll<HTMLElement>("section.screen")].filter((s) => s.style.transform !== "").map((s) => s.dataset.screen),
  }));

test("a second finger landing on the edge strip mid-swipe does not leave the swipe stuck", async ({ page }) => {
  await toArtist(page);
  const cdp = await page.context().newCDPSession(page);
  // one finger from the edge to 120 px, held
  await touches(cdp, "touchStart", [{ x: 4, y: 400, id: 1 }]);
  for (let i = 1; i <= 10; i++) await touches(cdp, "touchMove", [{ x: 4 + (116 * i) / 10, y: 400 + i, id: 1 }]);
  expect((await swipeState(page)).dims).toBe(1);
  // a second finger touches the strip higher up, then both let go
  await touches(cdp, "touchStart", [
    { x: 120, y: 410, id: 1 },
    { x: 8, y: 300, id: 2 },
  ]);
  await touches(cdp, "touchMove", [{ x: 120, y: 410, id: 1 }]);
  await touches(cdp, "touchEnd", []);
  await page.waitForTimeout(2000);
  // either it went back or it sprang back: never half-way, with the screen under still showing
  expect(await swipeState(page)).toEqual({ dims: 0, shown: ["artist"], moved: [] });
});

test("after a swipe a second finger cut short, Back's screen is an ordinary page again", async ({ page }) => {
  await toArtist(page);
  const cdp = await page.context().newCDPSession(page);
  await touches(cdp, "touchStart", [{ x: 4, y: 400, id: 1 }]);
  for (let i = 1; i <= 10; i++) await touches(cdp, "touchMove", [{ x: 4 + (116 * i) / 10, y: 400 + i, id: 1 }]);
  await touches(cdp, "touchStart", [
    { x: 120, y: 410, id: 1 },
    { x: 8, y: 300, id: 2 },
  ]);
  await touches(cdp, "touchEnd", []);
  await page.waitForTimeout(500);
  // the Back button instead
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await page.waitForTimeout(800);
  const res = await page.locator("section.screen[data-screen=results]").evaluate((el) => {
    const cs = getComputedStyle(el);
    return { position: cs.position, pointerEvents: cs.pointerEvents, dims: document.querySelectorAll(".edge-dim").length };
  });
  expect(res).toEqual({ position: expect.not.stringMatching(/fixed/), pointerEvents: expect.not.stringMatching(/none/), dims: 0 });
});

/** One finger from the edge to `to` px, held. */
async function dragTo(cdp: CDPSession, to: number) {
  await touches(cdp, "touchStart", [{ x: 4, y: 400, id: 1 }]);
  for (let i = 1; i <= 10; i++) await touches(cdp, "touchMove", [{ x: 4 + ((to - 4) * i) / 10, y: 400 + i, id: 1 }]);
}

test("a Back from elsewhere mid-swipe drops the swipe, and letting go past the line makes no second Back", async ({ page }) => {
  await toArtist(page);
  const cdp = await page.context().newCDPSession(page);
  await dragTo(cdp, 200);
  expect((await swipeState(page)).dims).toBe(1);
  // the Back button (another hand) while the finger is still down, past a third of the width
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await page.waitForTimeout(300);
  expect(await swipeState(page)).toEqual({ dims: 0, shown: ["results"], moved: [] });
  await touches(cdp, "touchMove", [{ x: 220, y: 411, id: 1 }]);
  await touches(cdp, "touchEnd", []);
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  expect(await swipeState(page)).toEqual({ dims: 0, shown: ["results"], moved: [] });
});

test("turning the phone mid-swipe springs it back; letting go then goes nowhere", async ({ page }) => {
  await toArtist(page);
  const cdp = await page.context().newCDPSession(page);
  await dragTo(cdp, 200);
  expect((await swipeState(page)).dims).toBe(1);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(800);
  expect(await swipeState(page)).toEqual({ dims: 0, shown: ["artist"], moved: [] });
  await touches(cdp, "touchEnd", []);
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/artist\//);
  expect(await swipeState(page)).toEqual({ dims: 0, shown: ["artist"], moved: [] });
});

test("with no strip over a sheet, a swipe from the edge still closes the sheet", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.getByTestId("play-fab").first().tap();
  await expect(page.getByTestId("player")).toBeVisible();
  await page.getByTestId("quick-settings-button").click();
  await expect(page.getByTestId("sheet-quick-settings")).toBeVisible();
  await expect(page.locator(".edge-strip")).toBeHidden();
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  await touches(cdp, "touchStart", [{ x: 4, y: 200, id: 1 }]);
  for (let i = 1; i <= 10; i++) await touches(cdp, "touchMove", [{ x: 4 + i * 10, y: 200 + i, id: 1 }]);
  await touches(cdp, "touchEnd", []);
  await expect(page.getByTestId("sheet-quick-settings")).toHaveCount(0);
  await expect(page.getByTestId("player")).toBeVisible();
  await expect(page.locator(".edge-strip")).toBeVisible();
});

test("a finger scrolling a long sheet from its left edge scrolls the sheet", async ({ page }) => {
  // short enough for the slideshow settings to scroll
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto("/search?tags=wolf");
  await expect(results(page).first()).toBeVisible();
  await page.getByTestId("play-fab").first().tap();
  await expect(page.getByTestId("player")).toBeVisible();
  await page.getByTestId("quick-settings-button").click();
  const body = page.locator(".sheet-body").last();
  await expect(body).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
  await page.waitForTimeout(400);
  const dims = await body.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }));
  console.log("sheet body", JSON.stringify(dims));
  expect(dims.sh).toBeGreaterThan(dims.ch + 100);
  const cdp = await page.context().newCDPSession(page);
  const y = Math.round((dims.top + dims.bottom) / 2);
  const scrollFrom = async (x: number) => {
    await body.evaluate((el) => (el.scrollTop = 0));
    await touches(cdp, "touchStart", [{ x, y: y + 60, id: 1 }]);
    for (let i = 1; i <= 12; i++) await touches(cdp, "touchMove", [{ x, y: y + 60 - i * 10, id: 1 }]);
    await touches(cdp, "touchEnd", []);
    await page.waitForTimeout(300);
    return body.evaluate((el) => el.scrollTop);
  };
  // from the middle it scrolls
  expect(await scrollFrom(200)).toBeGreaterThan(50);
  // and from 10 px in, as it did before the strip
  expect(await scrollFrom(10)).toBeGreaterThan(50);
});

for (const x2 of [40, 10])
  test(`a pinch in the viewer whose second finger lands ${x2} px from the left edge zooms`, async ({ page }) => {
    await page.goto("/search?tags=wolf&view=1149");
    await expect(page.getByTestId("viewer-pic").locator("img").first()).toHaveJSProperty("complete", true);
    await expect(page.locator("html")).not.toHaveAttribute("data-nav");
    await page.waitForTimeout(300);
    const cdp = await page.context().newCDPSession(page);
    // the first finger in the middle, the second near the edge; they spread apart
    await touches(cdp, "touchStart", [{ x: 250, y: 300, id: 1 }]);
    await touches(cdp, "touchStart", [
      { x: 250, y: 300, id: 1 },
      { x: x2, y: 380, id: 2 },
    ]);
    for (let i = 1; i <= 10; i++)
      await touches(cdp, "touchMove", [
        { x: 250 + i * 10, y: 300 - i * 15, id: 1 },
        { x: x2, y: 380 + i * 15, id: 2 },
      ]);
    await touches(cdp, "touchEnd", []);
    await expect(page.getByTestId("viewer")).toHaveAttribute("data-zoomed", "true");
  });

test("Back to Search from its Results doesn't take the focus to the field and put the tab bar away", async ({ page }) => {
  await page.goto("/search");
  const field = page.getByTestId("search-tags");
  await expect(field).toBeFocused();
  await field.fill("wolf");
  await page.getByTestId("search-submit").tap();
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await expect(results(page).first()).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
  await page.waitForTimeout(300);
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.locator("html")).not.toHaveAttribute("data-nav");
  await page.waitForTimeout(600);
  const focused = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a ? `${a.tagName}:${a.dataset.testid ?? ""}` : "none";
  });
  console.log("focused after Back:", focused, "tube:", await page.locator(".tube").evaluate((el) => getComputedStyle(el).visibility));
  expect(focused).not.toBe("INPUT:search-tags");
});

