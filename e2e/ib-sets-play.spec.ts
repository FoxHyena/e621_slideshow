import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, siteIs, test, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type MockPostSpec } from "./mock";

/**
 * Inkbunny sets in Play (DESIGN.md "Inkbunny sets in Play"; docs/path-a/INKBUNNY-SWITCH.md §12): the setting "Every page
 * in favorites", and what Play does with an Inkbunny post that has pages. In Your favorites (stInkBunny or Both) with the
 * setting on, every page plays in the post's order, and the capsule says "Page 3 of 5"; in every other feed, and with
 * the setting off, a post is one slide and the capsule says "5 pages". Against the mocks; `test` is ib-mock's, which fails
 * on a stray host.
 */
const A = "Fox_Painter";
const key = (sub: number, page = 0) => String(-(sub * 10_000 + page));
const SUBS = (): IbMockSub[] => [
  { id: 9000, artist: A, pages: 5, title: "Moonlit, five ways", ageDays: 1 },
  { id: 8999, artist: A, ageDays: 2 },
  { id: 8998, artist: A, pages: 3, comic: true, title: "A Typed Comic", ageDays: 3 },
  { id: 8997, artist: A, ageDays: 4 },
];
const PLAYBACK = "e6ss:v1:playback";

const player = (page: Page) => page.getByTestId("player");
const cap = (page: Page) => player(page).getByTestId("slide-comic");
const at = (page: Page, sub: number, n: number) => expect(player(page)).toHaveAttribute("data-post-id", key(sub, n));

/** Signed in to Inkbunny with every submission favorited, on stInkBunny */
async function favs(page: Page, playback?: Record<string, unknown>) {
  await mockE621(page);
  const mock = await mockInkbunny(page, SUBS());
  mock.favorites["4242"] = SUBS().map((s) => s.id);
  await ibSignedIn(page, mock);
  await siteIs(page, "ib");
  if (playback) await page.addInitScript(([k, v]) => localStorage.setItem(k as string, JSON.stringify(v)), [PLAYBACK, playback]);
  return mock;
}
async function playFrom(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.getByTestId("play-fab").click();
  await expect(player(page)).toBeVisible();
  await at(page, 9000, 0);
}

/**
 * Open Your favorites with `?play=` on it, as a reload or a link does: the feed loads first, then the address
 * changes under it. A bare cold `page.goto("/favorites?play=…")` on a signed-in Inkbunny profile hangs about
 * half the time with several workers, on origin/main too (the show opens over a feed the screen never binds),
 * so these tests go in by the address change instead.
 */
async function openAt(page: Page, play: string) {
  await page.goto("/favorites");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.evaluate((q) => {
    history.pushState(null, "", `/favorites?play=${q}`);
    dispatchEvent(new PopStateEvent("popstate"));
  }, play);
}

test.describe("the setting", () => {
  test("Every page in favorites: between Loop and Load ahead, on by default, kept, and only while Inkbunny is on", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page, SUBS());
    // Inkbunny off: no row
    await page.goto("/settings/slideshow");
    await expect(page.getByTestId("slideshow-loop")).toBeVisible();
    await expect(page.getByTestId("slideshow-every-page")).toHaveCount(0);
    // on: the row, the words, the place
    await page.evaluate(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true })));
    await page.reload();
    const row = page.getByTestId("slideshow-every-page");
    await expect(row).toBeChecked();
    const list = page.locator(".list-group").filter({ has: page.getByTestId("slideshow-loop") });
    await expect(list.locator(".list-row")).toContainText([/Loop at the end/, /Every page in favorites\s*Inkbunny posts\. Off plays the first page/, /Load ahead/]);
    // kept the way the others are
    await row.uncheck();
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").everyPage, PLAYBACK)).toBe(false);
    await page.reload();
    await expect(page.getByTestId("slideshow-every-page")).not.toBeChecked();
    // Reset to defaults turns it on again
    await page.getByTestId("slideshow-reset").click();
    await expect(page.getByTestId("slideshow-every-page")).toBeChecked();
  });

  test("it is not in Quick settings", async ({ page }) => {
    await favs(page);
    await playFrom(page, "/favorites");
    await page.getByTestId("quick-settings-button").click();
    await expect(page.getByTestId("sheet-quick-settings")).toContainText("Seconds per slide");
    await expect(page.getByTestId("sheet-quick-settings")).not.toContainText("Every page in favorites");
  });
});

test.describe("Your favorites, on: every page plays", () => {
  test("pages in the post's order, the count holds, Next skips the post, a typed Comic plays in full", async ({ page }) => {
    await favs(page);
    await playFrom(page, "/favorites");
    await expect(cap(page)).toContainText("Moonlit, five ways");
    await expect(cap(page)).toContainText("Page 1 of 5");
    await expect(page.getByTestId("counter")).toHaveText(/^1 \//);
    for (let n = 1; n < 5; n++) {
      await page.keyboard.press("ArrowRight");
      await at(page, 9000, n);
      await expect(cap(page)).toContainText(`Page ${n + 1} of 5`);
      await expect(page.getByTestId("counter")).toHaveText(/^1 \//);
    }
    // the count on screen is still posts, whole: "1 / 4", never "5 / 8" slides
    await expect(page.getByTestId("counter")).toBeVisible();
    await expect(page.getByTestId("counter")).toHaveText(/^1 \/ \d+\+?$/);
    const total = ((await page.getByTestId("counter").textContent()) ?? "").split("/")[1].trim();
    // after page 5 the show goes on to the next favorite
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
    await expect(page.getByTestId("counter")).toHaveText(new RegExp(`^2 / ${total.replace("+", "\\+")}$`));
    await expect(cap(page)).toHaveCount(0);
    // the Comic-typed favorite plays in full as well; Next skips what is left of it
    await page.keyboard.press("ArrowRight");
    await at(page, 8998, 0);
    await expect(cap(page)).toContainText("Page 1 of 3");
    await page.keyboard.press("ArrowRight");
    await at(page, 8998, 1);
    await expect(page.getByTestId("counter")).toHaveText(/^3 \//);
    await page.getByTestId("next-button").click();
    await at(page, 8997, 0);
    // Previous goes to the last post's start, not a page
    await page.getByRole("button", { name: "Previous" }).click();
    await at(page, 8998, 0);
  });

  test("the timer gives each page 'Seconds per slide', and the show goes on", async ({ page }) => {
    await favs(page, { intervalSec: 2 });
    await playFrom(page, "/favorites");
    await at(page, 9000, 1);
    await at(page, 9000, 2);
  });

  test("a tap on the capsule opens the reader on that page and holds the show", async ({ page }) => {
    await favs(page, { intervalSec: 2 });
    await playFrom(page, "/favorites");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 2);
    await cap(page).click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 5");
    // held: the timer does not turn a page under the reader
    await page.waitForTimeout(2600);
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 5");
    await page.getByTestId("viewer-close").click();
    await at(page, 9000, 2);
  });

  test("a favorites filter still plays every page", async ({ page }) => {
    await favs(page);
    await playFrom(page, "/favorites?m=i");
    await expect(cap(page)).toContainText("Page 1 of 5");
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
  });

  test("a reload on page 3 comes back to page 3", async ({ page }) => {
    await favs(page);
    await openAt(page, "ib9000.2");
    await at(page, 9000, 2);
    await expect(cap(page)).toContainText("Page 3 of 5");
  });
});

test.describe("every other feed, and the setting off: the first page", () => {
  test("an artist's page: one slide, the capsule says '5 pages' and opens the reader on page 1", async ({ page }) => {
    await favs(page);
    await playFrom(page, `/ib-artist/${A}`);
    await expect(cap(page)).toContainText("5 pages");
    await expect(cap(page)).not.toContainText("Page 1 of");
    await expect(cap(page)).toHaveAccessibleName("Moonlit, five ways. 5 pages. Read from page 1");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
    await expect(page.getByTestId("counter")).toHaveText(/^2 \//);
    await page.keyboard.press("ArrowRight");
    await at(page, 8998, 0);
    await expect(cap(page)).toContainText("3 pages");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await at(page, 9000, 0);
    await cap(page).click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("1 / 5");
  });

  test("Search results play the first page too", async ({ page }) => {
    await favs(page);
    await playFrom(page, "/search?site=ib&text=red+fox");
    await expect(cap(page)).toContainText("5 pages");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
  });

  test("Off: Your favorites plays the first page, as the other feeds do", async ({ page }) => {
    await favs(page, { everyPage: false });
    await playFrom(page, "/favorites");
    await expect(cap(page)).toContainText("5 pages");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
    await page.getByTestId("player").press("ArrowRight");
    await at(page, 8998, 0);
    await expect(cap(page)).toContainText("3 pages");
  });

  test("a reload on a page the show does not play on its own lands on its post's first page", async ({ page }) => {
    await favs(page, { everyPage: false });
    await openAt(page, "ib9000.3");
    await at(page, 9000, 0);
    // the address names the slide on screen
    await expect(page).toHaveURL(/play=ib9000\.0/);
    // and Next goes on from there, to the next post
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
  });

  test("Off: the reader opens on page 1 and closing lands back on the slide, which stays page 1", async ({ page }) => {
    await favs(page, { everyPage: false });
    await playFrom(page, "/favorites");
    await cap(page).click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("1 / 5");
    await page.getByTestId("reader").press("ArrowRight");
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 5");
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("reader")).toHaveCount(0);
    await at(page, 9000, 0);
    await expect(page).toHaveURL(/play=ib9000\.0(&|$)/);
  });

  test("a launch link (a play=first link on Search) stays on the first page with the setting on", async ({ page }) => {
    await favs(page);
    await page.goto("/search?site=ib&text=red+fox&play=first");
    await at(page, 9000, 0);
    await expect(cap(page)).toContainText("5 pages");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
  });

  test("Following plays the first page too", async ({ page }) => {
    await mockE621(page);
    const list: IbMockSub[] = SUBS().map((s, i) => ({ ...s, unread: 0.1 + i * 0.1 }));
    const mock = await mockInkbunny(page, list);
    await ibSignedIn(page, mock);
    await siteIs(page, "ib");
    await playFrom(page, "/following");
    await expect(cap(page)).toContainText("5 pages");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
  });
});

test.describe("Your favorites on Both", () => {
  test("an e621 favorite is one slide, an Inkbunny favorite plays in full", async ({ page, hosts }) => {
    hosts.allowE621();
    const e6: MockPostSpec[] = [{ id: 5001, created_at: new Date(Date.now() - 0.5 * 86_400_000).toISOString(), artist: "e6_artist" }];
    const e6mock = await mockE621(page, e6);
    e6mock.favSearch = e6.map(mockPost);
    const mock = await mockInkbunny(page, SUBS());
    mock.favorites["4242"] = SUBS().map((s) => s.id);
    await ibSignedIn(page, mock);
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    await ibOn(page);
    await page.goto("/favorites");
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    await page.getByTestId("play-fab").click();
    await expect(player(page)).toBeVisible();
    // newest uploaded first: e621's 5001, then Inkbunny's 9000 ...
    await expect(player(page)).toHaveAttribute("data-post-id", "5001");
    await expect(cap(page)).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 0);
    await expect(cap(page)).toContainText("Page 1 of 5");
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
    await expect(page.getByTestId("counter")).toHaveText(/^2 \//);
  });

  test("a reload mid-set on Both comes back to the same page", async ({ page, hosts }) => {
    hosts.allowE621();
    const e6: MockPostSpec[] = [{ id: 5001, created_at: new Date(Date.now() - 0.5 * 86_400_000).toISOString(), artist: "e6_artist" }];
    const e6mock = await mockE621(page, e6);
    e6mock.favSearch = e6.map(mockPost);
    const mock = await mockInkbunny(page, SUBS());
    mock.favorites["4242"] = SUBS().map((s) => s.id);
    await ibSignedIn(page, mock);
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    await ibOn(page);
    await openAt(page, "ib9000.2");
    await at(page, 9000, 2);
    await expect(cap(page)).toContainText("Page 3 of 5");
    await expect(page).toHaveURL(/play=ib9000\.2/);
  });
});
