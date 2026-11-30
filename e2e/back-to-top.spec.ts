import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/** DESIGN.md "Back to top" (owner-locked 2026-11-30): at the right on Play's line, past three screens down. */

const SHOTS = process.env.E6_SHOTS;
test.use({ viewport: { width: 375, height: 812 } });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};
const btn = (page: Page) => page.getByTestId("back-to-top");
const shown = (page: Page) => btn(page).evaluate((el) => el.hasAttribute("data-far") && !el.hasAttribute("data-away") && !(el as HTMLButtonElement).inert);

test("back to top shows past three screens down, steps aside with Play, and glides to the top", async ({ page }) => {
  await mockE621(page);
  await page.goto("/search?tags=wolf");
  await expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 15_000 });
  // near the top: not there, and out of the tab order
  expect(await shown(page)).toBe(false);
  await page.mouse.wheel(0, 812 * 2);
  await page.waitForTimeout(1200);
  expect(await shown(page)).toBe(false);

  // past three screens: it comes once you rest
  await page.mouse.wheel(0, 812 * 2);
  await expect.poll(() => shown(page), { timeout: 6000 }).toBe(true);
  await expect(btn(page)).toHaveCSS("opacity", "1");
  // at the right, 16 in, its centre on Play's centre line (128 up)
  const b = (await btn(page).boundingBox())!;
  expect(Math.round(375 - (b.x + b.width))).toBe(16);
  expect(Math.round(812 - (b.y + b.height / 2))).toBe(128);
  expect(Math.round(b.width)).toBe(44);
  const play = (await page.getByTestId("play-fab").boundingBox())!;
  expect(Math.round(play.y + play.height / 2)).toBe(Math.round(b.y + b.height / 2));
  await shot(page, "back-to-top");

  // scrolling down: it steps aside with Play
  await page.mouse.wheel(0, 300);
  await expect.poll(() => btn(page).evaluate((el) => el.hasAttribute("data-away"))).toBe(true);
  await expect(page.getByTestId("play-fab")).toHaveAttribute("data-away", "");
  await expect.poll(() => shown(page), { timeout: 6000 }).toBe(true);

  // a press: to the top, and it leaves
  await btn(page).click();
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBe(0);
  await expect.poll(() => shown(page)).toBe(false);
});

test("with reduced motion, back to top jumps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockE621(page);
  await page.goto("/search?tags=wolf");
  await expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 15_000 });
  await page.mouse.wheel(0, 812 * 4);
  await expect.poll(() => shown(page), { timeout: 6000 }).toBe(true);
  // from the keyboard: focus stays on it at the top (in sight, with its ring) until Tab moves on
  await btn(page).focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("back-to-top");
  await expect(btn(page)).toHaveCSS("opacity", "1");
  await page.keyboard.press("Tab");
  await expect.poll(() => btn(page).evaluate((el) => (el as HTMLButtonElement).inert)).toBe(true);
});
