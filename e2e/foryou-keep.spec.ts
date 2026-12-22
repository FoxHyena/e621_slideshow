import { expect, test, type Page } from "@playwright/test";
import { defaultSpecs, mockE621, type E621Mock, type MockPostSpec } from "./mock";

/**
 * For You keeps its list while it ranks again, and ranks once with what you favorited (docs/path-a/UX.md §5, audit 2026-12-21):
 * a return visit waits for the favorites check and its fit, Update ranking swaps when the new ranking is ready, a failure keeps
 * the list, hearts given in the app reach the next ranking, and a filter undone brings its ranking back. Mocks only.
 */

test.use({ viewport: { width: 375, height: 812 } });

const RANK = /order:score/;
const OLD: MockPostSpec[] = Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "toebeans", "solo"] }));
const NEW: MockPostSpec[] = [...Array.from({ length: 6 }, (_, i) => ({ id: 3000 + i, tags: ["whiskers", "solo"] })), ...OLD];

async function setup(page: Page): Promise<E621Mock> {
  const specs = defaultSpecs().map((s) => {
    if (s.id === 1100) return { ...s, tags: ["pawpads", "solo"] };
    if (s.id === 1050) return { ...s, tags: ["pawpads", "toebeans", "solo"] };
    if (s.id === 1040) return { ...s, tags: ["whiskers", "solo"] };
    return s;
  });
  const mock = await mockE621(page, specs);
  mock.setFavorites(OLD);
  mock.tagCounts = { pawpads: 5, toebeans: 5, whiskers: 5 };
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });
  return mock;
}

const cards = (page: Page) => page.locator("[data-testid=post-card]:visible");
const ids = (page: Page) => cards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
const pill = (page: Page) => page.getByTestId("update-ranking");
const status = (page: Page) => page.getByTestId("for-you-status");
const ranks = (m: E621Mock) => m.searches.filter((s) => RANK.test(s.tags) && s.tags.startsWith("~")).length;

/** For You ranked, and its sync (the fit too) over. */
async function open(page: Page) {
  await page.goto("/for-you");
  await expect(cards(page).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1200);
}
/** The saved ranking is past its 30 minutes. */
const expire = (page: Page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.includes("ranked:"))!;
    const v = JSON.parse(localStorage.getItem(k)!);
    (v.at ? v : v.v).at = Date.now() - 45 * 60_000;
    localStorage.setItem(k, JSON.stringify(v));
  });

/** From now on: the fewest cards a painted frame showed, and whether the pill ever stood. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { fewest: number; pill: boolean; on?: boolean };
    w.fewest = Infinity;
    w.pill = false;
    if (w.on) return;
    w.on = true;
    const look = () => {
      w.fewest = Math.min(w.fewest, [...document.querySelectorAll("[data-testid=post-card]")].filter((e) => e.getClientRects().length > 0).length);
      w.pill ||= !!document.querySelector("[data-testid=update-ranking]");
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const seen = (page: Page) => page.evaluate(() => ({ fewest: (window as unknown as { fewest: number }).fewest, pill: (window as unknown as { pill: boolean }).pill }));

test("a return visit with new favorites ranks once, with them, and offers no pill for them", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  await expire(page);
  mock.setFavorites(NEW);
  mock.favoritesDelay = 600;
  const n = ranks(mock);
  await page.reload();
  await watch(page);
  await expect(cards(page).first()).toBeVisible({ timeout: 20_000 });
  expect(await ids(page)).toContain(1040);
  const once = ranks(mock) - n;
  await page.waitForTimeout(3000);
  expect((await seen(page)).pill).toBe(false);
  expect(ranks(mock) - n).toBe(once);
});

test("a slow favorites check holds For You for 8 seconds at most: it ranks with last visit's profile", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  await expire(page);
  mock.favoritesDelay = 10_000;
  mock.setFavorites(NEW);
  await page.reload();
  await expect(cards(page).first()).toBeVisible({ timeout: 15_000 });
  expect(await ids(page)).toEqual([1050, 1100]);
});

test("Update ranking keeps the list until the new one is ready, then swaps by itself", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  mock.setFavorites(NEW);
  await page.reload();
  await expect(pill(page)).toContainText("6 new favorites", { timeout: 15_000 });
  mock.searchDelay = (t) => (RANK.test(t) ? 700 : 0);
  await watch(page);
  await pill(page).click();
  await expect(status(page)).toHaveText("Ranking again…");
  await expect(pill(page)).toHaveCount(0);
  await expect.poll(() => ids(page), { timeout: 15_000 }).toContain(1040);
  expect((await seen(page)).fewest).toBeGreaterThan(0);
  await expect(pill(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("Ranked just now");
});

test("Update ranking that fails keeps the list, says why, and can be tapped again", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  mock.setFavorites(NEW);
  await page.reload();
  await expect(pill(page)).toContainText("6 new favorites", { timeout: 15_000 });
  mock.searchFails = (t) => RANK.test(t);
  await watch(page);
  await pill(page).click();
  await expect(status(page)).toContainText("Couldn't rank again");
  expect(await ids(page)).toEqual([1050, 1100]);
  expect((await seen(page)).fewest).toBeGreaterThan(0);
  mock.searchFails = () => false;
  await pill(page).click();
  await expect.poll(() => ids(page), { timeout: 15_000 }).toContain(1040);
});

test("⋯ › Refresh reads the favorites given since, and ranks with them", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  mock.setFavorites(NEW);
  const reads = mock.favoritePages.length;
  await watch(page);
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-refresh").click();
  await expect.poll(() => mock.favoritePages.length).toBeGreaterThan(reads);
  await expect(pill(page)).toBeVisible({ timeout: 15_000 });
  await pill(page).click();
  await expect.poll(() => ids(page)).toContain(1040);
  expect((await seen(page)).fewest).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await expect(pill(page)).toHaveCount(0);
});

test("a heart given in the app is known to For You on coming back: the pill says so", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  await page.getByTestId("tab-artists").click();
  await page.getByTestId("tab-for-you").click();
  await expect(cards(page).first()).toBeVisible();
  await page.waitForTimeout(300);
  const reads = mock.favoritePages.length;
  await cards(page).first().getByTestId("card-fav").click();
  await expect.poll(() => mock.favorites.length).toBe(1);
  mock.setFavorites([{ id: 1050, tags: ["pawpads", "toebeans", "solo"] }, ...OLD]);
  // here, nothing is read or offered
  await page.waitForTimeout(800);
  expect(mock.favoritePages.length).toBe(reads);
  await page.getByTestId("tab-artists").click();
  await page.getByTestId("tab-for-you").click();
  await expect(pill(page)).toContainText("1 new favorite", { timeout: 15_000 });
  expect(await ids(page)).toEqual([1050, 1100]);
});

test("a filter undone brings its ranking back, without ranking again", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  const set = async (n: number | "any") => {
    await page.getByTestId("chip-score").click();
    await page.getByTestId(`score-${n}`).click();
  };
  await set(50);
  await expect.poll(() => mock.searches.some((s) => s.tags.includes("score:>=50") && RANK.test(s.tags))).toBe(true);
  await page.waitForTimeout(1500);
  const n = ranks(mock);
  await set("any");
  await expect.poll(() => ids(page)).toEqual([1050, 1100]);
  await page.waitForTimeout(800);
  expect(ranks(mock)).toBe(n);
});

test("a saved ranking still coming in as you scroll is brought back by a filter undone, too", async ({ page }) => {
  const mock = await setup(page);
  await open(page);
  // a long ranking: its first batch of ids shows, the rest waits for the scroll
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.includes("ranked:"))!;
    const v = JSON.parse(localStorage.getItem(k)!);
    (v.at ? v : v.v).ids = Array.from({ length: 150 }, (_, i) => 1150 - i);
    localStorage.setItem(k, JSON.stringify(v));
  });
  await page.reload();
  await expect.poll(() => ids(page)).toContain(1150);
  await page.waitForTimeout(1200);
  await page.getByTestId("chip-score").click();
  await page.getByTestId("score-50").click();
  await expect.poll(() => mock.searches.some((s) => s.tags.includes("score:>=50") && RANK.test(s.tags))).toBe(true);
  await page.waitForTimeout(1500);
  const n = ranks(mock);
  await page.getByTestId("chip-score").click();
  await page.getByTestId("score-any").click();
  await expect.poll(() => ids(page)).toContain(1150);
  await page.waitForTimeout(800);
  expect(ranks(mock)).toBe(n);
});

/** Favorites changed, so the pill stands, and each search of the next ranking takes `ms`. */
async function stale(page: Page, ms: number) {
  const mock = await setup(page);
  await open(page);
  mock.setFavorites(NEW);
  await page.reload();
  await expect(pill(page)).toContainText("6 new favorites", { timeout: 15_000 });
  mock.searchDelay = (t) => (RANK.test(t) ? ms : 0);
  return mock;
}

test("scrolled on since the tap: the new ranking doesn't take the view away, the pill offers it", async ({ page }) => {
  await stale(page, 900);
  await pill(page).click();
  await expect(status(page)).toHaveText("Ranking again…");
  await page.waitForTimeout(500); // the tap's own scroll to the top
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 400);
  await expect(pill(page)).toBeVisible({ timeout: 15_000 });
  expect(await ids(page)).not.toContain(1040);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await pill(page).click();
  await expect.poll(() => ids(page)).toContain(1040);
});

test("left while it ranks again: coming back has the new list, never an empty one", async ({ page }) => {
  await stale(page, 700);
  await pill(page).click();
  await page.getByTestId("tab-artists").click();
  await page.waitForTimeout(400);
  await page.getByTestId("tab-for-you").click();
  await expect(cards(page).first()).toBeVisible();
  await watch(page);
  await expect.poll(() => ids(page), { timeout: 15_000 }).toContain(1040);
  expect((await seen(page)).fewest).toBeGreaterThan(0);
});

test("the player open when the new ranking is ready: it takes over once the player closes", async ({ page }) => {
  const mock = await stale(page, 700);
  const n = ranks(mock);
  await pill(page).click();
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("player")).toBeVisible();
  await expect.poll(() => ranks(mock)).toBeGreaterThan(n);
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("player")).toBeVisible();
  await expect(page).toHaveURL(/play=1050/);
  await page.goBack();
  await expect.poll(() => ids(page), { timeout: 10_000 }).toContain(1040);
});

test("signed out while it ranks again: nothing of it shows, and it stops asking", async ({ page }) => {
  const mock = await stale(page, 1200);
  await pill(page).click();
  await expect(status(page)).toHaveText("Ranking again…");
  await page.getByTestId("tab-settings").click();
  await page.evaluate(() => {
    history.pushState(null, "", "/settings/account");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByTestId("sign-out").click();
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect(page.getByTestId("sign-out")).toHaveCount(0);
  await page.waitForTimeout(1500);
  const n = ranks(mock);
  await page.waitForTimeout(1500);
  expect(ranks(mock)).toBe(n);
  await page.goto("/for-you");
  await expect(page.getByTestId("for-you-signed-out")).toBeVisible();
});
