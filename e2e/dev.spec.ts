import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/** Dev mode (docs/pred-mode/DEV.md): hidden until found; then For You shows how it ranked each post. */
test.use({ viewport: { width: 375, height: 812 } });

async function setup(page: Page, { pred = true, dev }: { pred?: boolean; dev?: boolean } = {}) {
  const mock = await mockE621(page, Array.from({ length: 40 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 500 - i })));
  mock.setFavorites(Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "toebeans", "solo"] })));
  mock.tagCounts = { pawpads: 5, toebeans: 5 };
  await page.addInitScript(
    ([pred, dev]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
      if (dev !== null) localStorage.setItem("e6ss:v1:dev", JSON.stringify(dev));
      if (pred) localStorage.setItem("e6ss:v1:search", JSON.stringify({ tags: "", blacklist: "", pred: true }));
    },
    [pred, dev ?? null] as const,
  );
}
const cards = (page: Page) => page.getByTestId("post-card");
const ready = (page: Page) => expect(cards(page).first()).toBeVisible({ timeout: 15_000 });

test("seven taps on the mark in Settings find it, seven more put it away; before that nothing says it's there", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await ready(page);
  await expect(page.getByTestId("dev-note")).toHaveCount(0);
  await page.getByTestId("for-you-more").click();
  await expect(page.getByTestId("for-you-refresh")).toBeVisible();
  await expect(page.getByTestId("for-you-dev")).toHaveCount(0);
  await page.goto("/settings");
  const mark = page.locator(".app-foot button");
  await mark.click({ clickCount: 6, delay: 20 });
  await expect(page.getByText("Dev mode is on")).toHaveCount(0);
  await page.waitForTimeout(800);
  await mark.click({ clickCount: 7, delay: 20 });
  await expect(page.getByText("Dev mode is on. Open For You.")).toBeVisible();
  await page.getByTestId("tab-for-you").click();
  await expect(page.getByTestId("dev-note").first()).toBeVisible();
  await page.goto("/settings");
  await mark.click({ clickCount: 7, delay: 20 });
  await expect(page.getByText("Dev mode is off")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:dev"))).toBeNull();
});

test("each card says its place, its score and why; a tap opens it all, and doesn't open the post", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setup(page, { dev: true });
  await page.goto("/for-you");
  await ready(page);
  const tall = await cards(page).first().evaluate((e) => (e as HTMLElement).offsetHeight);
  const top = page.getByTestId("dev-top");
  await top.getByTestId("dev-top-open").click();
  await expect(top).toContainText("40 posts ranked");
  await expect(top).toContainText("Likes");
  await top.getByTestId("dev-top-open").click();

  const note = page.getByTestId("dev-note").first();
  await expect(note).toContainText(/#1 \d\.\d\d\d+% fit/);
  await note.getByRole("button", { name: "Open the score breakdown" }).click();
  await expect(note).toContainText("Fits you better than");
  await expect(note).toContainText(/Raised by|Lowered by/);
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/for-you");
  expect(await cards(page).first().evaluate((e) => (e as HTMLElement).offsetHeight)).toBe(tall);
  await note.getByTestId("dev-copy").click();
  await expect(page.getByText("Copied the breakdown")).toBeVisible();
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied).toMatchObject({ place: 1, of: 40 });
  expect(copied.taste + copied.popular + copied.similar + copied.looks).toBeCloseTo(copied.value, 6);
});

test("the grid's badges, Post info, hiding it from the panel and showing it again from \u22ef", async ({ page }) => {
  await setup(page, { dev: true, pred: false });
  await page.goto("/for-you");
  await ready(page);
  await page.getByRole("button", { name: /grid/i }).first().click();
  await expect(page.getByTestId("dev-badge").first()).toHaveText(/^1 \d\.\d\d$/);
  // (a tile leads back to its card)
  await page.getByTestId("grid-tile").first().click();
  await page.getByTestId("card-image").first().click({ position: { x: 150, y: 180 } });
  await page.getByTestId("viewer-pic").waitFor();
  await page.keyboard.press("i");
  await expect(page.getByTestId("dev-info")).toContainText("Popular");
  await page.goto("/for-you");
  await page.getByTestId("dev-top-open").click();
  await page.getByTestId("dev-hide").click();
  await expect(page.getByTestId("dev-top")).toHaveCount(0);
  await expect(page.getByTestId("dev-note")).toHaveCount(0);
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-dev").click();
  await expect(page.getByTestId("dev-top")).toBeVisible();
});

test("when its notes can't be fetched (the page is from before an update) it says so, once, and a tap reloads", async ({ page }) => {
  await setup(page, { dev: true, pred: false });
  let gone = true;
  await page.route(/\.js(\?|$)/, async (route) => {
    if (!gone) return route.fallback();
    const res = await route.fetch();
    return (await res.text()).includes("dev-top-open") ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ response: res });
  });
  await page.goto("/for-you");
  await ready(page);
  await expect(page.getByTestId("dev-failed")).toHaveCount(1);
  await expect(page.getByTestId("dev-failed")).toContainText("Didn\u2019t load");
  gone = false;
  await page.getByTestId("dev-failed").getByRole("button").click();
  await expect(page.getByTestId("dev-note").first()).toBeVisible({ timeout: 15_000 });
});

test("after a reload it says the scores weren't kept, and Rank again brings them back", async ({ page }) => {
  await setup(page, { dev: true, pred: false });
  await page.goto("/for-you");
  await ready(page);
  await expect(page.getByTestId("dev-note").first()).toContainText("#1");
  await expect.poll(() => page.evaluate(() => !!localStorage.getItem("e6ss:v1:ranked:tester"))).toBe(true);
  await page.reload();
  await ready(page);
  await expect(page.getByTestId("dev-note").first()).toContainText("No score after a reload");
  await page.getByTestId("dev-top-open").click();
  await page.getByTestId("dev-rank").click();
  await expect(page.getByTestId("dev-note").first()).toContainText("#1", { timeout: 15_000 });
});
