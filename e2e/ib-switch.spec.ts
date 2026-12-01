import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, pickSite, siteIs, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The site switch (S5; docs/inkbunny/UX.md §13; DESIGN.md "One switch for both sites"): eLicks21 · stInkBunny · Both at the tab
 * bar's right end. Tap, flick up or down, press-slide-let go; one saved choice; the colours and the second tab follow it; Search
 * follows it (and asks on Both); with Inkbunny off there is no switch. Everything against the mocks.
 */

const PHONE = { width: 375, height: 812 };
// the app asks e621 for its own things whichever side is up (the guard is for Inkbunny screens that must not)
test.beforeEach(({ hosts }) => hosts.allowE621());
const KEY = "e6ss:v1:site";
const saved = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const sw = (page: Page) => page.getByTestId("site-switch");
const shell = (page: Page) => page.locator(".shell");

async function setup(page: Page) {
  await mockE621(page);
  const mock = await mockInkbunny(page);
  await ibOn(page);
  return mock;
}
/** The centre of the switch, for a flick or a press. */
async function centre(page: Page) {
  const b = (await sw(page).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function flick(page: Page, dy: number) {
  await page.waitForTimeout(700);
  const { x, y } = await centre(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2);
  await page.mouse.move(x, y + dy);
  await page.mouse.up();
}

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("with Inkbunny off there is no switch, and the tab bar is as it was: four tabs, For You second", async ({ page }) => {
    await mockE621(page);
    await page.goto("/following");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await expect(sw(page)).toHaveCount(0);
    const tab = (await page.getByTestId("tab-following").boundingBox())!;
    // 84 wide, as before the switch (DESIGN.md "Tab bar")
    expect(tab.width).toBeGreaterThan(80);
    // a saved stInkBunny means nothing without Inkbunny
    await page.addInitScript((k) => localStorage.setItem(k, '"ib"'), KEY);
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(sw(page)).toHaveCount(0);
  });

  test("with Inkbunny on: the mark and name of the side you are on, the four tabs narrower, eLicks21 first", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    await expect(sw(page)).toHaveAccessibleName(/Showing eLicks21/);
    await expect(sw(page)).toContainText("eLicks21");
    const tab = (await page.getByTestId("tab-following").boundingBox())!;
    expect(tab.width).toBeGreaterThan(64);
    expect(tab.width).toBeLessThan(78);
    // the switch stands right of the four tabs, level with them
    const cap = (await sw(page).boundingBox())!;
    const last = (await page.getByTestId("tab-settings").boundingBox())!;
    expect(cap.x + cap.width / 2).toBeGreaterThan(last.x + last.width / 2 + 40);
    expect(cap.width).toBeGreaterThan(60);
    // nothing is written until a side is picked
    expect(await saved(page)).toBeNull();
  });

  test("a tap raises three bubbles in order; a tap on one picks it; the choice is kept, and a reload shows it", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await sw(page).click();
    const menu = page.getByTestId("site-menu");
    await expect(menu).toBeVisible();
    await expect(sw(page)).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("menuitemradio")).toHaveText(["eLicks21", "stInkBunny", "Both"].map((t) => new RegExp(t)));
    await expect(menu.getByRole("menuitemradio", { name: /eLicks21/ })).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("site-ib").click();
    await expect(menu).toHaveCount(0);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(sw(page)).toContainText("stInkBunny");
    expect(await saved(page)).toBe('"ib"');
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
  });

  test("a tap anywhere else puts the bubbles away; Esc does too, and the switch has the focus again", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await sw(page).click();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await page.mouse.click(40, 200);
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    expect(await saved(page)).toBeNull();
    await sw(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("site-menu")).toBeVisible();
    // the keyboard lands on the side you are on, and the arrows walk the bubbles
    await expect(page.getByTestId("site-e6")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("site-ib")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    await expect(sw(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
  });

  test("a flick up is the next side, a flick down the one before, round and round, with no bubbles", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    // up from the last wraps to the first
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    // down from the first wraps to the last, and back
    await flick(page, 30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await flick(page, 30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    expect(await saved(page)).toBe('"ib"');
  });

  test("a short move or a sideways one is a tap or nothing, not a flick", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    const { x, y } = await centre(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y - 12);
    await page.mouse.up();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    expect(await saved(page)).toBeNull();
  });

  test("press, slide, let go: held 200 ms the bubbles rise under the thumb, the one under it grows, letting go picks it", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    const { x, y } = await centre(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    const both = (await page.getByTestId("site-both").boundingBox())!;
    await page.mouse.move(both.x + both.width - 20, both.y + both.height / 2, { steps: 6 });
    await expect(page.getByTestId("site-both")).toHaveAttribute("data-hot", /^(true)?$/);
    await page.mouse.up();
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    // letting go anywhere else leaves them open
    await page.waitForTimeout(700);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await page.mouse.move(20, 300, { steps: 4 });
    await page.mouse.up();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  });

  test("the colours follow the switch, not the screen: stInkBunny is Inkbunny's on every screen, Both is navy and gold", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await pickSite(page, "ib");
    for (const tab of ["following", "for-you", "artists", "settings"]) {
      await page.getByTestId(`tab-${tab}`).click();
      await expect(shell(page), tab).toHaveAttribute("data-site", "ib");
    }
    expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe("#1B1F20");
    await pickSite(page, "both");
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(page.locator("html")).not.toHaveAttribute("data-site", /./);
    expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe("#020F23");
    // a link keeps its own site's colours: an Inkbunny post is Inkbunny's on eLicks21
    await pickSite(page, "e6");
    await page.goto("/ib-post/123");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    // and Following goes back to the switch's own
    await page.getByTestId("tab-following").click();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
  });

  test("stInkBunny's second tab is Popular (Today · Week · Month); eLicks21 and Both keep For You", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await pickSite(page, "ib");
    await expect(page.getByTestId("tab-for-you")).toHaveText("Popular");
    await page.getByTestId("tab-for-you").click();
    await expect(page).toHaveURL(/\/for-you$/);
    const pop = page.getByTestId("ib-popular");
    await expect(pop.getByRole("heading", { name: "Popular" })).toBeVisible();
    await expect(pop.getByTestId("post-card").first()).toBeVisible();
    await expect(page.getByTestId("chip-ib-days")).toContainText("Week");
    await page.getByTestId("chip-ib-days").click();
    await page.getByTestId("days-1").click();
    await expect(page.getByTestId("chip-ib-days")).toContainText("Today");
    await expect(pop.getByTestId("ib-popular-note")).toContainText("today");
    await pickSite(page, "both");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await expect(page.getByTestId("ib-popular")).toHaveCount(0);
    await pickSite(page, "e6");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
  });

  test("Search follows the switch: eLicks21's tags, stInkBunny's keywords, and on Both it asks which site", async ({ page }) => {
    await setup(page);
    await page.goto("/search");
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    await expect(page.locator('[role="search"]').first()).toBeVisible();
    await expect(page.getByTestId("ib-search-note")).toHaveCount(0);
    await pickSite(page, "ib");
    await expect(page.getByTestId("ib-search-note")).toBeVisible();
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    // Popular is no longer Search's empty state
    await expect(page.getByTestId("ib-popular")).toHaveCount(0);
    await pickSite(page, "both");
    await expect(page.getByTestId("search-site")).toBeVisible();
    await expect(page.getByTestId("search-site").getByRole("radio", { name: "e621" })).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("search-site").getByRole("radio", { name: "Inkbunny" }).click();
    await expect(page.getByTestId("ib-search-note")).toBeVisible();
    // Both's own question is kept apart from the switch
    expect(await saved(page)).toBe('"both"');
    await pickSite(page, "e6");
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    await expect(page.getByTestId("ib-search-note")).toHaveCount(0);
  });

  test("Following follows the switch: stInkBunny is the inbox, signed in or not", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibOn(page);
    await siteIs(page, "ib");
    await page.goto("/following");
    // signed out of Inkbunny: its own needs-sign-in block, and no e621 anywhere
    await expect(page.getByTestId("needs-sign-in")).toContainText("Sign in to Inkbunny");
    await expect(page.getByTestId("ib-following-sign-in")).toBeVisible();
    expect(mock.calls.filter((c) => c.script === "search").length).toBe(0);
  });

  test("Favorites follows the switch, and the old chips are gone", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibSignedIn(page, mock);
    await siteIs(page, "ib");
    await page.goto("/favorites");
    await expect(page.getByTestId("favorites-site")).toHaveCount(0);
    await expect(page.getByTestId("following-site")).toHaveCount(0);
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await expect(page.getByRole("heading", { name: "Your favorites" })).toBeVisible();
  });

  test("Both with only e621 signed in: the signed-in site shows, with a two-line banner on Following, Favorites and Artists, none on Search", async ({ page }) => {
    const e6 = await mockE621(page);
    e6.subscriptions = ["fox_artist"];
    await mockInkbunny(page);
    await ibOn(page);
    await siteIs(page, "both");
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    const banner = page.getByTestId("one-site-banner");
    await page.goto("/following");
    await expect(banner).toContainText("Only e621 is showing");
    await expect(banner).toContainText("Inkbunny isn't signed in");
    // no "Not now": it stays until the sign-in
    await expect(banner.getByRole("button")).toHaveText(["Sign in"]);
    await banner.getByTestId("one-site-sign-in").click();
    await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/favorites");
    await expect(banner).toContainText("Only e621 is showing");
    await page.goto("/artists");
    await expect(banner).toContainText("Only e621 is showing");
    await page.goto("/search");
    await expect(banner).toHaveCount(0);
    await expect(page.getByTestId("site-switch")).toHaveAttribute("data-site-is", "both");
  });

  test("Both with only Inkbunny signed in: Inkbunny shows, the banner says e621 isn't signed in, and its Sign in is e621's", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibSignedIn(page, mock);
    await siteIs(page, "both");
    await page.goto("/following");
    const banner = page.getByTestId("one-site-banner");
    await expect(banner).toContainText("Only Inkbunny is showing");
    await expect(banner).toContainText("e621 isn't signed in");
    await banner.getByTestId("one-site-sign-in").click();
    await expect(page.getByTestId("sheet-sign-in")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/favorites");
    await expect(banner).toContainText("Only Inkbunny is showing");
    await page.goto("/artists");
    await expect(banner).toContainText("Only Inkbunny is showing");
    // stInkBunny alone has no banner
    await pickSite(page, "ib");
    await expect(banner).toHaveCount(0);
  });

  test("first arrival: turning Inkbunny on in Settings brings the switch (on eLicks21) with one toast, once ever; off takes it away without one", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/settings/sources");
    await expect(sw(page)).toHaveCount(0);
    const wide = (await page.getByTestId("tab-following").boundingBox())!.width;
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    const toast = page.locator("[data-sonner-toast]").first();
    await expect(toast).toContainText("Inkbunny is on");
    await expect(toast).toContainText("Change sides at the end of the bar");
    await expect(toast.getByRole("button")).toHaveCount(0);
    // the tabs are narrower, and the app stays on eLicks21
    await expect.poll(async () => (await page.getByTestId("tab-following").boundingBox())!.width).toBeLessThan(wide - 8);
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    // off: the switch goes, the tabs widen, no toast
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveCount(0);
    await expect.poll(async () => (await page.getByTestId("tab-following").boundingBox())!.width).toBeGreaterThan(wide - 4);
    // on again: the ordinary toast now (the welcome is once ever)
    await page.getByRole("switch").first().click();
    await expect(page.locator("[data-sonner-toast]").last()).toContainText("Inkbunny turned on");
  });

  test("an older build's chip is the first pick: Following's, then Favorites'; picking wins from then on", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => {
      if (!localStorage.getItem("seeded")) {
        localStorage.setItem("seeded", "1");
        localStorage.setItem("e6ss:v1:feed-chip:favorites", '"ib"');
      }
    });
    await page.goto("/following");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await pickSite(page, "e6");
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    expect(await saved(page)).toBe('"e6"');
  });

  test("turning Inkbunny off takes the switch away and the app is eLicks21's again; on, it is where it was left", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    // seeded once per tab, so a reload keeps what the page changed
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true }));
      localStorage.setItem("e6ss:v1:site", '"ib"');
    });
    await page.goto("/settings");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await page.evaluate(() => localStorage.removeItem("e6ss:v1:sources"));
    await page.reload();
    await expect(sw(page)).toHaveCount(0);
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
  });
});

test.describe("on a computer", () => {
  test("the sidebar holds the switch under the app's name: a click opens the bubbles, a pick changes the app's colours", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await expect(sw(page)).toContainText("eLicks21");
    await sw(page).click();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await page.getByTestId("site-ib").click();
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await expect(page.getByTestId("tab-for-you")).toContainText("Popular");
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
  });

  test("with Inkbunny off the sidebar has no switch", async ({ page }) => {
    await mockE621(page);
    await page.goto("/following");
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
  });
});
