import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/**
 * The features page, "What's inside" (UX.md "Features `/features`", DESIGN.md "The features page"):
 * its two ways in, its rows and where each leads, Play on Following's feed, and the glyph nudges in
 * a row's round well (DESIGN.md "Sunk").
 */

const SHOTS = process.env.E6_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};
const phone = { viewport: { width: 375, height: 812 } };

const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });

const page_ = (page: Page) => page.getByTestId("features");
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

test.describe("on a phone", () => {
  test.use(phone);

  test("signed out: the landing's quiet button opens it; three groups, twelve rows, two of them plain; Back returns", async ({ page }) => {
    await mockE621(page);
    await page.goto("/following");
    const quiet = page.getByTestId("following-features");
    await expect(quiet).toHaveText("See what it does");
    // 4 under the gold button
    const gold = (await page.getByTestId("following-sign-in").boundingBox())!;
    const q = (await quiet.boundingBox())!;
    expect(Math.round(q.y - (gold.y + gold.height))).toBe(4);
    await quiet.click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(heading(page, "What’s inside")).toBeVisible();
    await expect(page_(page).locator(".screen-lede")).toHaveText("An unofficial browser for e621. This is what it does.");
    await expect(page_(page).locator(".list-label")).toHaveText(["Feeds", "Watch", "Yours"]);
    await expect(page_(page).locator(".row-text > b")).toHaveText([
      "Following",
      "For You",
      "Pred mode",
      "Artists",
      "Search",
      "Play",
      "Pictures",
      "Comics",
      "Private",
      "Ratings and blacklist",
      "Install",
      "e621 button",
    ]);
    // ten lead somewhere; Pictures and Comics are plain rows: no button, no chevron
    await expect(page_(page).locator("button.list-row")).toHaveCount(10);
    for (const id of ["feature-pictures", "feature-comics"]) {
      await expect(page.getByTestId(id).locator("button, .row-chev")).toHaveCount(0);
    }
    // every second line fits one line on a phone
    for (const small of await page_(page).locator(".row-text > small").all()) {
      const box = (await small.boundingBox())!;
      expect(box.height, await small.textContent() ?? "").toBeLessThan(24);
    }
    await shot(page, "features-phone");
    await page.getByRole("button", { name: "Back" }).filter({ visible: true }).click();
    await expect(page.getByTestId("following-signed-out")).toBeVisible();
    await expect(page).toHaveURL(/\/following$/);
  });

  test("rows lead to their screens: a tab, Search, a Settings page", async ({ page }) => {
    await mockE621(page);
    await page.goto("/features");
    await page.getByTestId("feature-artists").click();
    await expect(page).toHaveURL(/\/artists$/);
    await page.goto("/features");
    await page.getByTestId("feature-search").click();
    await expect(page).toHaveURL(/\/search$/);
    await page.goBack();
    await expect(page_(page)).toBeVisible();
    await page.getByTestId("feature-content").click();
    await expect(page).toHaveURL(/\/settings\/content$/);
    await page.goBack();
    await page.getByTestId("feature-install").click();
    await expect(page).toHaveURL(/\/settings\/app$/);
  });

  test("Play opens the slideshow, playing, on Popular today when signed out; closing it leaves you on Following", async ({ page }) => {
    await mockE621(page);
    await page.goto("/features");
    await page.getByTestId("feature-play").click();
    await expect(page.getByTestId("player")).toBeVisible();
    await expect(page).toHaveURL(/\/following\?play=\d+$/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("player")).toBeHidden();
    await expect(page).toHaveURL(/\/following$/);
    await expect(page.getByTestId("following-signed-out")).toBeVisible();
  });

  test("signed in: Settings › App › About opens it from its first row; Play plays Following", async ({ page }) => {
    const mock = await mockE621(page);
    mock.subscriptions = ["mock_artist"];
    await signIn(page);
    await page.goto("/settings/app");
    const about = page.getByTestId("app-features");
    await expect(about).toHaveText("What’s inside");
    await about.click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(heading(page, "What’s inside")).toBeVisible();
    await page.getByTestId("feature-play").click();
    await expect(page.getByTestId("player")).toBeVisible();
    await expect(page).toHaveURL(/\/following\?play=\d+$/);
  });

  test("a glyph in a row's round well: 0.5 below centre, and the leaning ones nudged (DESIGN.md \"Sunk\")", async ({ page }) => {
    await mockE621(page);
    await page.goto("/features");
    const offset = (id: string) =>
      page.getByTestId(id).locator(".row-well").evaluate((well) => {
        const w = well.getBoundingClientRect();
        const g = well.querySelector("svg")!.getBoundingClientRect();
        return [g.x + g.width / 2 - (w.x + w.width / 2), g.y + g.height / 2 - (w.y + w.height / 2)];
      });
    expect(await offset("feature-for-you")).toEqual([0, 0.5]);
    expect(await offset("feature-following")).toEqual([1, -0.5]);
    expect(await offset("feature-artists")).toEqual([0, 0]);
    expect(await offset("feature-play")).toEqual([-0.5, 0.5]);
    expect(await offset("feature-install")).toEqual([0, -0.5]);
    // the tab bar's glyphs keep their own place
    const tabRss = await page
      .getByRole("navigation", { name: "Tabs" })
      .locator("svg.lucide-rss")
      .first()
      .evaluate((g) => getComputedStyle(g).translate);
    expect(tabRss).not.toContain("1px");
  });
});

test("on a computer: the 600 column, and the sidebar keeps the tab you came from", async ({ page }) => {
  await mockE621(page);
  await signIn(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings");
  await page.getByTestId("app-features").click();
  await expect(page).toHaveURL(/\/features$/);
  const group = (await page_(page).locator(".list-group").first().boundingBox())!;
  expect(Math.round(group.width)).toBe(600);
  await expect(page.locator(".side-tab[aria-current='page']")).toContainText("Settings");
  await shot(page, "features-desktop");
});
