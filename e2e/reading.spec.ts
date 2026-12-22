import { expect, test, type Page } from "@playwright/test";
import { mockE621, type E621Mock } from "./mock";

/**
 * Small things that got in a reader's way (audit 2026-12-21, slice 2): Play starts at the card in view, a post the list already has
 * opens at once, the grid stays a grid, a failed page loads by itself once back online, Following's status line keeps its room, and
 * "More from" is asked once a visit. Mocks only.
 */
test.use({ viewport: { width: 375, height: 812 } });

async function setup(page: Page, signedIn = false): Promise<E621Mock> {
  const mock = await mockE621(page);
  if (signedIn)
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return mock;
}
const cards = (page: Page) => page.locator("[data-testid=post-card]:visible");
const tiles = (page: Page) => page.locator("[data-testid=grid-tile]:visible");
/** The post whose card or tile holds the middle of the screen. */
const middle = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const y = innerHeight / 2;
    const e = [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length).find((x) => x.getBoundingClientRect().top <= y && x.getBoundingClientRect().bottom >= y);
    return e?.getAttribute("data-post-id") ?? null;
  }, sel);
const scroll = async (page: Page, by: number) => {
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, by);
  await page.waitForTimeout(1300); // Play steps aside while scrolling, and is back a second after
};

test("Play starts at the top of an unscrolled list, and at the card in the middle once scrolled", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=wolf");
  await expect(cards(page).first()).toBeVisible();
  const first = await cards(page).first().getAttribute("data-post-id");
  await page.getByTestId("play-fab").click();
  await expect(page).toHaveURL(new RegExp(`play=${first}\\b`));
  await page.goBack();
  await expect(page.getByTestId("player")).toHaveCount(0);
  await scroll(page, 3000);
  const mid = await middle(page, "[data-testid=post-card]");
  expect(mid).not.toBeNull();
  expect(mid).not.toBe(first);
  await page.getByTestId("play-fab").click();
  await expect(page).toHaveURL(new RegExp(`play=${mid}\\b`));
});

test("in the grid, Play starts in the row at the middle of the screen", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("grid-toggle").click();
  await expect(tiles(page).first()).toBeVisible();
  await scroll(page, 900);
  await page.getByTestId("play-fab").click();
  await expect(page).toHaveURL(/play=/);
  const id = new URL(page.url()).searchParams.get("play");
  await page.goBack();
  await expect(page.getByTestId("player")).toHaveCount(0);
  const box = (await page.locator(`[data-testid=grid-tile][data-post-id="${id}"]`).boundingBox())!;
  expect(Math.abs(box.y + box.height / 2 - 406)).toBeLessThan(box.height);
});

test("a post the list already has opens at once, without asking e621 for it", async ({ page }) => {
  const mock = await setup(page);
  await page.goto("/search?tags=wolf");
  const id = await cards(page).nth(1).getAttribute("data-post-id");
  mock.searchDelay = () => 3000;
  await cards(page).nth(1).getByTestId("card-open").evaluate((e: HTMLElement) => e.click());
  await expect(page).toHaveURL(new RegExp(`/post/${id}`));
  await expect(page.locator(`[data-testid=post-page]:visible, [data-testid=post-card][data-post-id="${id}"]:visible`).first()).toBeVisible({ timeout: 1000 });
  await page.waitForTimeout(500);
  expect(mock.searches.filter((s) => s.tags === `id:${id}`)).toEqual([]);
});

test("the grid stays a grid through a filter change and a new search", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("grid-toggle").click();
  await expect(tiles(page).first()).toBeVisible();
  await page.getByTestId("chip-media").click();
  await page.getByTestId("media-video").uncheck();
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/tags=wolf$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tiles(page).first()).toBeVisible();
  await expect(page.getByTestId("grid-toggle").filter({ visible: true })).toHaveAttribute("aria-label", "Show as feed");
});

test("a page that failed offline loads by itself once back online", async ({ page, context }) => {
  const mock = await setup(page);
  await page.goto("/search?tags=wolf");
  await expect(cards(page).first()).toBeVisible();
  mock.searchFails = () => true;
  await context.setOffline(true);
  await page.mouse.move(180, 400);
  const failed = page.getByTestId("feed-more-failed");
  await expect(async () => {
    await page.mouse.wheel(0, 4000);
    await expect(failed).toBeVisible({ timeout: 300 });
  }).toPass({ timeout: 20_000 });
  const asked = mock.searches.length;
  await page.waitForTimeout(1500);
  expect(mock.searches.length).toBe(asked); // offline, it doesn't keep asking
  mock.searchFails = () => false;
  await context.setOffline(false);
  await expect(failed).toHaveCount(0);
  await expect.poll(() => mock.searches.length).toBeGreaterThan(asked);
});

test("Following's status line keeps its room while the count is on its way", async ({ page }) => {
  const mock = await setup(page, true);
  mock.searchDelay = () => 900;
  mock.meDelay = 700;
  mock.subscriptions = ["mock_artist", "wolf"];
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.shift += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/following");
  await expect(cards(page).first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.005);
});

test("More from is asked once a visit: Back shows it as it was", async ({ page }) => {
  const mock = await setup(page);
  await page.goto("/post/1100");
  await page.getByTestId("post-more-tile").first().scrollIntoViewIfNeeded();
  await expect(page.getByTestId("post-more-tile").first()).toBeVisible();
  const asked = () => mock.searches.filter((s) => s.tags.includes("-id:1100")).length;
  const n = asked();
  await page.getByTestId("post-see-all").click();
  await expect(page).toHaveURL(/\/artist\//);
  await expect(cards(page).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/post\/1100/);
  await expect(page.locator("[data-testid=post-more-tile]:visible").first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked()).toBe(n);
});

for (const link of [false, true])
  test(`another account's copy of a post isn't used: signed out${link ? " of a shared link" : ""}, the page asks e621`, async ({ page }) => {
    const mock = await setup(page, !link);
    // (an account blacklist would leave with the account, and start every list over)
    await page.route(/users\/me\.json/, (r) =>
      r.request().headers().authorization ? r.fulfill({ json: { id: 42, name: "tester", blacklisted_tags: "", tag_query_limit: 40 }, headers: { "access-control-allow-origin": "*" } }) : r.fallback(),
    );
    await page.goto(`/search?tags=wolf${link ? "#u=tester&k=goodkey" : ""}`);
    await expect(cards(page).first()).toBeVisible();
    const id = await cards(page).nth(1).getAttribute("data-post-id");
    const to = (path: string) =>
      page.evaluate((p) => {
        history.pushState(null, "", p);
        dispatchEvent(new PopStateEvent("popstate"));
      }, path);
    await to("/settings/account");
    await page.getByTestId("sign-out").click();
    await page.getByTestId("sign-out-confirm-e6").click();
    await expect(page.getByTestId("sign-out")).toHaveCount(0);
    await to(`/post/${id}`);
    await expect.poll(() => mock.searches.filter((x) => x.tags === `id:${id}`).length).toBeGreaterThan(0);
  });

for (const hidden of [false, true])
  test(`a list whose next page failed offline ${hidden ? "after" : "before"} you opened a post asks again on coming back, once online`, async ({ page, context }) => {
    const mock = await setup(page);
    let fail = false;
    let asked = 0;
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/\/posts\.json/, async (route) => {
      if (!fail || !new URL(route.request().url()).searchParams.get("tags")?.includes("wolf")) return route.fallback();
      asked++;
      if (hidden) await gate;
      await route.abort("internetdisconnected");
    });
    await page.goto("/search?tags=wolf");
    await expect(cards(page).first()).toBeVisible();
    fail = true;
    await page.mouse.move(180, 400);
    await expect(async () => {
      await page.mouse.wheel(0, 4000);
      await page.waitForTimeout(200);
      expect(asked).toBeGreaterThan(0);
    }).toPass({ timeout: 20_000 });
    const failed = page.locator("[data-testid=feed-more-failed]:visible");
    if (!hidden) await expect(failed).toBeVisible();
    await cards(page).last().getByTestId("card-open").evaluate((e: HTMLElement) => e.click());
    await expect(page).toHaveURL(/\/post\//);
    await context.setOffline(true);
    release();
    await page.waitForTimeout(300);
    fail = false;
    const before = mock.searches.length;
    await context.setOffline(false);
    await page.goBack();
    await expect(page).toHaveURL(/tags=wolf/);
    await expect.poll(() => mock.searches.slice(before).filter((x) => x.tags.includes("wolf")).length).toBeGreaterThan(0);
    await expect(failed).toHaveCount(0);
  });

test("Following's Play says what it plays: the new posts at the top, from here once scrolled", async ({ page }) => {
  const mock = await setup(page, true);
  mock.subscriptions = ["mock_artist", "wolf"];
  await page.goto("/following");
  const play = page.getByTestId("play-fab");
  await expect(play).toHaveAttribute("aria-label", /^Play \d+ new posts$/);
  await scroll(page, 2500);
  await expect(play).toHaveAttribute("aria-label", "Play from here");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(play).toHaveAttribute("aria-label", /^Play \d+ new posts$/);
});
