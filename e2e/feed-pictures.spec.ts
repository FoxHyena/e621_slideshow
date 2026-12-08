import { expect, test } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The feed's first two pictures load eagerly (owner: "Second image down fails to load ... until I click into it").
 * A request the browser drops, or a file that errors once, is asked for again; the viewer is not the only way back
 * to the picture. Answers come from the mocks; nothing leaves for a real site.
 */

const posts = (): MockPostSpec[] => Array.from({ length: 8 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" }));

test("a second card's picture that errors once is asked for again, and shows", async ({ page }) => {
  await mockE621(page, posts());
  let seen = 0;
  await page.route("https://static1.e621.net/**", async (route) => {
    if (!route.request().url().includes("/1149.jpg")) return route.fallback();
    if (++seen === 1) return route.abort("connectionreset");
    return route.fallback();
  });
  await page.goto("/artist/fox_artist");
  const second = page.getByTestId("card-media").nth(1);
  await expect(second.getByTestId("card-image")).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  await expect(second).not.toContainText("Can’t show this one");
  await expect(second).not.toHaveAttribute("data-pic-wait", "");
  expect(seen).toBe(2);
});

test("a picture that errors twice says so", async ({ page }) => {
  await mockE621(page, posts());
  await page.route("https://static1.e621.net/**", async (route) => (route.request().url().includes("/1149.jpg") ? route.abort("connectionreset") : route.fallback()));
  await page.goto("/artist/fox_artist");
  const second = page.getByTestId("card-media").nth(1);
  await expect(second).toContainText("Can’t show this one");
});

test("a second card's request the browser never answers is asked for again after a while", async ({ page }) => {
  await mockE621(page, posts());
  await page.clock.install();
  let seen = 0;
  await page.route("https://static1.e621.net/**", async (route) => {
    if (!route.request().url().includes("/1149.jpg")) return route.fallback();
    // the first request hangs for good (never answered, never failed); the second is served
    if (++seen === 1) return;
    return route.fallback();
  });
  await page.goto("/artist/fox_artist");
  const second = page.getByTestId("card-media").nth(1);
  await expect(second).toHaveAttribute("data-pic-wait", "");
  await page.clock.runFor(16_000);
  await expect(second.getByTestId("card-image")).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  expect(seen).toBe(2);
});
