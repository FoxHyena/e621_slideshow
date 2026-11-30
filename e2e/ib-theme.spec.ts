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

  // Home goes to Following: e621 again, at once
  await page.getByRole("button", { name: /home|following/i }).first().click();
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
});
