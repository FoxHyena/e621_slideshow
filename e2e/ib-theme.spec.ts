import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/** The site themes (docs/inkbunny/UX.md §14, ENGINEERING §8b). */

const token = (page: Page, name: string) => page.locator(".shell").evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);
const themeColor = (page: Page) => page.locator('meta[name="theme-color"]').getAttribute("content");

test("the dev server runs against the fake Worker (ENGINEERING §9)", async ({ request }) => {
  const csp = (await request.get("/following")).headers()["content-security-policy"];
  expect(csp, "restart the dev server: a reused one keeps its own NEXT_PUBLIC_IB_WORKER").toContain("https://ib-worker.test");
});

test("an Inkbunny address wears Inkbunny's colours, the status bar too; e621's its own", async ({ page }) => {
  await mockE621(page);
  await page.goto("/ib-artist/some_artist");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  expect(await token(page, "--color-panel")).toBe("#2e3436");
  expect(await token(page, "--color-gold")).toBe("#73d216");
  expect(await themeColor(page)).toBe("#1B1F20");
  // tokens made from other tokens follow too (S1c round 1, #5), and the tab bar's blade (#3)
  expect(await token(page, "--shadow-sunk-art")).toContain("#1b1f20");
  expect(await token(page, "--color-blade")).toBe("#eeeeec");

  // Following: e621 again, at once (the artist page has no Not found screen's Home button since S1f)
  await page.getByRole("link", { name: "Following" }).first().click();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
  expect(await token(page, "--color-panel")).toBe("#152f56");
  expect(await themeColor(page)).toBe("#020F23");
  expect(await token(page, "--shadow-sunk-art")).toContain("#020f23");
});

test("a reload of an Inkbunny post page shows the same colours", async ({ page }) => {
  await mockE621(page);
  await page.goto("/ib-post/123/2");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await page.reload();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  expect(await token(page, "--color-raised")).toBe("#3b4245");
});

test("on a computer the window behind the sidebar wears the site too (S1c round 2, #1)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockE621(page);
  const bg = () => page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor]);
  await page.goto("/ib-artist/some_artist");
  await expect(page.locator("html")).toHaveAttribute("data-site", "ib");
  expect(await bg()).toEqual(["rgb(27, 31, 32)", "rgb(27, 31, 32)"]);
  await page.goto("/following");
  // e621's <html> carries no attribute: :root's tokens are e621's
  await expect(page.locator("html")).not.toHaveAttribute("data-site", /./);
  expect(await bg()).toEqual(["rgb(2, 15, 35)", "rgb(2, 15, 35)"]);
});
