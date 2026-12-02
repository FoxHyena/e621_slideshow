import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, ibSubs, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type E621Mock, type MockPostSpec } from "./mock";

/**
 * The notices of Both and stInkBunny (DESIGN.md "A site that is still coming, on Both", "The hour's limit on stInkBunny", "Notices on
 * Both: a toast, or a row with a button"; docs/inkbunny/INKBUNNY-SWITCH.md §10; owner: "A. Chip", "A. Foot of the feed", "A. Yes,
 * toasts"): a site still loading is a chip on Following's status line; the hour's limit is a block at stInkBunny's foot that counts
 * down and goes at zero; on Both the limit and "isn't available" are toasts, and the notices with a button stay rows. Against the
 * mocks only; `test` is ib-mock's, which fails on a stray host.
 */
const DAY = 86_400_000;
const MIN = 60_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** A tall window, so the feed's windowing leaves every card in the page */
test.use({ viewport: { width: 700, height: 4000 } });

const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const cards = (page: Page) => page.getByTestId("post-card");

/** e621 follows fox_artist (2003, 2002 above its marker, 2001 below); Inkbunny's inbox holds three. */
async function followingSetup(page: Page): Promise<{ e6: E621Mock; ib: IbMock }> {
  const e6 = await mockE621(page, [
    { id: 2003, created_at: ago(0.3), artist: "fox_artist", tags: ["solo"] },
    { id: 2002, created_at: ago(2), artist: "fox_artist", tags: ["solo"] },
    { id: 2001, created_at: ago(4), artist: "fox_artist", tags: ["solo"] },
  ]);
  e6.subscriptions = ["fox_artist"];
  e6.lastSeen = 2001;
  const ib = await mockInkbunny(page, [
    { id: 9100, artist: "Fox_Painter", unread: 0.1 },
    { id: 9101, artist: "Fox_Painter", unread: 1 },
    { id: 9102, artist: "Fox_Painter", unread: 10, ageDays: 10 },
  ]);
  await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return { e6, ib };
}

/** Both's Favorites: e621's three and Inkbunny's three. */
async function favoritesSetup(page: Page): Promise<{ e6: E621Mock; ib: IbMock }> {
  const specs: MockPostSpec[] = [
    { id: 5001, created_at: ago(0.5), artist: "e6_artist" },
    { id: 5003, created_at: ago(4), artist: "e6_artist" },
  ];
  const e6 = await mockE621(page, specs);
  e6.favSearch = specs.map(mockPost);
  const subs: IbMockSub[] = [
    { id: 9001, artist: "Fox_Painter", ageDays: 1 },
    { id: 9003, artist: "Fox_Painter", ageDays: 3 },
  ];
  const ib = await mockInkbunny(page, subs);
  ib.favorites["4242"] = subs.map((s) => s.id);
  await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return { e6, ib };
}

/** Inkbunny's search held until the test lets it go, then answered by the mock (200) or with a status. */
async function holdInkbunny(page: Page) {
  let release!: (status: number) => void;
  const gate = new Promise<number>((r) => (release = r));
  await page.route(/\/ib\/api\/search\.php$/, async (route) => {
    const status = await gate;
    if (status === 200) await route.fallback();
    else await route.fulfill({ status, body: "" });
  });
  return release;
}

/**
 * The hour's count already at its limit but for `free` places, with the hundred oldest counted 57 minutes before `at`: the places
 * come back at `at` + 3 min (visit.ts: a page of 100 is free when the 100th oldest ages out).
 */
async function nearlyCapped(page: Page, at: number, free = 5) {
  const rows = Array.from({ length: 600 - free }, (_, i) => [i + 1, i < 100 ? at - 57 * MIN : at - 10 * MIN]);
  await page.addInitScript((r) => sessionStorage.setItem("e621.ib.seen", JSON.stringify(r)), rows);
}

// ---- A site still coming, on Both: the chip ------------------------------------------------------------------------

test.describe("a site that is still coming, on Both: a chip on the status line", () => {
  test("Inkbunny past the 1.5 s: a chip with its mark, name and ring, 28 tall; not the plain line; it goes when Inkbunny answers and the pill rises", async ({ page, hosts }) => {
    hosts.allowE621();
    await followingSetup(page);
    const release = await holdInkbunny(page);
    await page.goto("/following");
    const chip = page.getByRole("status", { name: "Loading Inkbunny" });
    await expect(chip).toBeVisible({ timeout: 15_000 });
    await expect(chip).toContainText("Inkbunny");
    await expect(chip.locator(".sitemark")).toHaveAttribute("data-site-mark", "ib");
    await expect(chip.locator(".late-chip-spin")).toBeVisible();
    // e621's posts are there, and nothing plain stands under the chips any more
    await expect(cards(page).first()).toBeVisible();
    await expect(page.getByText("Loading Inkbunny…")).toHaveCount(0);
    await expect(page.getByTestId("both-row")).toHaveCount(0);
    // a capsule 28 tall at the right end of the status line, on the line (it takes no room of its own)
    const [c, line] = await Promise.all([chip.boundingBox(), page.getByTestId("following-status").boundingBox()]);
    expect(Math.round(c!.height)).toBe(28);
    expect(c!.x + c!.width).toBeGreaterThan(line!.x + 300);
    await expect(chip).not.toHaveRole("button");
    release(200);
    await expect(chip).toHaveCount(0);
    await expect(page.getByTestId("new-posts-pill")).toBeVisible({ timeout: 15_000 });
  });

  test("Inkbunny fails: the chip goes and the row with Retry stands under the chips", async ({ page, hosts }) => {
    hosts.allowE621();
    await followingSetup(page);
    const release = await holdInkbunny(page);
    await page.goto("/following");
    const chip = page.getByTestId("both-loading");
    await expect(chip).toBeVisible({ timeout: 15_000 });
    release(502);
    await expect(chip).toHaveCount(0);
    const row = page.getByTestId("both-row-ib");
    await expect(row).toContainText("Inkbunny posts are missing");
    await expect(row.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  test("Inkbunny answers inside the wait: the chip never shows", async ({ page, hosts }) => {
    hosts.allowE621();
    await followingSetup(page);
    // every appearance of the chip is counted from the first paint
    await page.addInitScript(() => {
      (window as unknown as { chips: number }).chips = 0;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="both-loading"]')) (window as unknown as { chips: number }).chips++;
      }).observe(document, { childList: true, subtree: true });
    });
    // e621's first page is held 2.5 s: with nothing else to show, the merge waits for Inkbunny, so it is in the first paint
    let first = true;
    await page.route("https://e621.net/posts.json**", async (r) => {
      if (first) {
        first = false;
        await new Promise((res) => setTimeout(res, 2500));
      }
      await r.fallback();
    });
    await page.goto("/following");
    await expect.poll(async () => cards(page).evaluateAll((els) => els.some((e) => Number(e.getAttribute("data-post-id")) < 0))).toBe(true);
    await expect(page.getByTestId("both-loading")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { chips: number }).chips)).toBe(0);
  });
});

// ---- The hour's limit at stInkBunny's foot -------------------------------------------------------------------------

test.describe("the hour's limit on stInkBunny: a block at the foot of the feed", () => {
  const ARTIST = "Fox_Painter";
  const AT = Date.parse("2026-12-01T12:00:00Z");

  test("the posts end on a clock, the headline and the minutes; they count down once a minute and the block goes at zero while the feed goes on by itself", async ({ page }) => {
    test.setTimeout(120_000);
    await mockE621(page);
    const mock = await mockInkbunny(page, ibSubs(40).map((s) => ({ ...s, artist: ARTIST })));
    mock.users = [{ id: "77", value: ARTIST }];
    await ibOn(page);
    await page.clock.install({ time: AT });
    await nearlyCapped(page, AT);
    await page.goto(`/ib-artist/${ARTIST}`);
    await expect(cards(page).first()).toBeVisible();
    const foot = page.getByTestId("ib-state-cap");
    await expect(foot).toBeVisible({ timeout: 20_000 });
    // the end-of-feed shape: a clock in a disc, the headline, the minutes; nothing to press, not a row
    await expect(foot).toContainText("You've seen a lot from Inkbunny this hour");
    await expect(foot).toContainText("More in 3 min.");
    await expect(foot.getByRole("button")).toHaveCount(0);
    await expect(foot.locator(".feed-limit-mark svg")).toBeVisible();
    expect(await foot.evaluate((el) => el.classList.contains("feed-more-row"))).toBe(false);
    expect(Math.round((await foot.locator(".feed-limit-mark").boundingBox())!.width)).toBe(40);
    await expect(page.getByTestId("feed-end")).toHaveCount(0);
    const shown = await cards(page).count();
    expect(shown).toBe(5);
    // not by the second: half a minute on, it still says 3
    await page.clock.fastForward(30_000);
    await expect(foot).toContainText("More in 3 min.");
    // rounded up, redrawn when the minute turns
    await page.clock.fastForward(31_000);
    await expect(foot).toContainText("More in 2 min.");
    await page.clock.fastForward(60_000);
    await expect(foot).toContainText("More in under a minute.");
    // zero: the block goes by itself, nothing is said, and the feed loads more
    await page.clock.fastForward(60_000);
    await expect(foot).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => cards(page).count(), { timeout: 20_000 }).toBeGreaterThan(shown);
    await expect(toasts(page)).toHaveCount(0);
  });
});

// ---- On Both: toasts for what has nothing to press, rows for what has a button ---------------------------------------

test.describe("notices on Both", () => {
  const AT = Date.now();

  test("the hour's limit is a toast with a clock and the minutes, once: no row, no button, e621's posts go on", async ({ page, hosts }) => {
    hosts.allowE621();
    await favoritesSetup(page);
    await nearlyCapped(page, AT, 0);
    // every toast that appears is counted: one, however many renders and refills come after
    await page.addInitScript(() => {
      (window as unknown as { told: number }).told = 0;
      const seen = new WeakSet<Element>();
      new MutationObserver(() => {
        for (const el of document.querySelectorAll("[data-sonner-toast]")) {
          if (seen.has(el)) continue;
          seen.add(el);
          (window as unknown as { told: number }).told++;
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/favorites");
    await expect(cards(page).first()).toBeVisible();
    const toast = toasts(page).first();
    await expect(toast).toContainText("You've seen a lot from Inkbunny this hour", { timeout: 20_000 });
    await expect(toast).toContainText(/More in [23] min\./);
    await expect(toast.locator(".toast6-mark svg")).toBeVisible();
    await expect(toast.locator(".toast6-undo")).toHaveCount(0);
    // no row for it, and nothing at the foot (that is stInkBunny's)
    await expect(page.getByTestId("both-row")).toHaveCount(0);
    await expect(page.getByTestId("ib-state-cap")).toHaveCount(0);
    await expect(page.getByText("You've seen a lot from Inkbunny this hour")).toHaveCount(1);
    // e621's posts go on
    await expect.poll(() => cards(page).count()).toBe(2);
    // once: it leaves after its 4 s and nothing brings it back
    await expect(toasts(page)).toHaveCount(0, { timeout: 15_000 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { told: number }).told)).toBe(1);
  });

  test("'Inkbunny isn't available right now' is a toast with an info mark, and no row", async ({ page, hosts }) => {
    hosts.allowE621();
    const { ib } = await favoritesSetup(page);
    ib.override = (s) => (s === "search" ? { status: 503, body: { result: "off" } } : null);
    await page.goto("/favorites");
    await expect(cards(page).first()).toBeVisible();
    const toast = toasts(page).first();
    await expect(toast).toContainText("Inkbunny isn't available right now", { timeout: 20_000 });
    await expect(toast.locator(".toast6-mark svg")).toBeVisible();
    await expect(toast.locator(".toast6-undo")).toHaveCount(0);
    await expect(page.getByTestId("both-row")).toHaveCount(0);
    await expect(page.getByText("Inkbunny isn't available right now")).toHaveCount(1);
  });

  test("what has a button stays a row: posts are missing (Retry), asked us to slow down (a second line, Retry); no toast", async ({ page, hosts }) => {
    hosts.allowE621();
    const { ib } = await favoritesSetup(page);
    // posts are missing
    ib.override = (s) => (s === "search" ? { status: 502, body: undefined } : null);
    await page.goto("/favorites");
    const row = page.getByTestId("both-row-ib");
    await expect(row).toContainText("Inkbunny posts are missing", { timeout: 20_000 });
    await expect(row.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(await row.evaluate((el) => el.classList.contains("nobody-banner"))).toBe(true);
    // asked us to slow down: the second line, and the same Retry
    ib.override = (s) => (s === "search" ? { status: 429, body: undefined } : null);
    await row.getByRole("button", { name: "Retry" }).click();
    await expect(row).toContainText("Inkbunny asked us to slow down", { timeout: 20_000 });
    await expect(row).toContainText(/Trying again in (30|29|28) s\./);
    await expect(row.getByRole("button", { name: "Retry" })).toBeVisible();
    // none of these is a toast
    await expect(toasts(page)).toHaveCount(0);
  });
});

test.describe("the chip on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("at 375 the line's words give way to the chip: they do not run under it, and the chip stays on the line", async ({ page, hosts }, info) => {
    hosts.allowE621();
    await followingSetup(page);
    const release = await holdInkbunny(page);
    await page.goto("/following");
    const chip = page.getByTestId("both-loading");
    await expect(chip).toBeVisible({ timeout: 15_000 });
    // the longest line the status can say
    const line = page.getByTestId("following-status");
    await line.evaluate((el) => {
      el.textContent = "12 new from 5 artists since your last visit";
    });
    const [c, l, wrap] = await Promise.all([chip.boundingBox(), line.boundingBox(), page.locator(".both-status").boundingBox()]);
    expect(l!.x + l!.width).toBeLessThanOrEqual(c!.x + 1);
    expect(Math.round(c!.height)).toBe(28);
    expect(c!.y).toBeGreaterThanOrEqual(wrap!.y - 0.5);
    expect(c!.y + c!.height).toBeLessThanOrEqual(wrap!.y + wrap!.height + 0.5);
    await page.screenshot({ path: process.env.E6_SHOT_DIR ? `${process.env.E6_SHOT_DIR}/chip-375.png` : info.outputPath("chip-375.png") });
    release(200);
  });
});
