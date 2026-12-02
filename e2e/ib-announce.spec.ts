import type { Page } from "@playwright/test";
import { expect, mockInkbunny, switchTold, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The one-time "Inkbunny is here" sheet (docs/inkbunny/UX.md "The announcement"; owner, 2026-12-01: "sheet, once, but want it to
 * also bring user to page to be able to sign in to inkbunny"), with its release gate OPEN. This spec runs on the "announce"
 * project (playwright.config.ts): the app served with NEXT_PUBLIC_IB_ANNOUNCE=1 on its own port. Every other spec runs with the
 * gate off, and e2e/ib-announce-off.spec.ts says what that looks like. Against the mocks; nothing leaves for Inkbunny.
 */
const PHONE = { width: 375, height: 812 };
const SEEN = "e6ss:v1:ib-announced";
const SOURCES = "e6ss:v1:sources";
test.use({ viewport: PHONE });
test.beforeEach(({ hosts }) => hosts.allowE621());

const sheet = (page: Page) => page.getByTestId("sheet-ib-announce");
const kept = (page: Page, k: string) => page.evaluate((x) => localStorage.getItem(x), k);
const setup = async (page: Page) => {
  await mockE621(page);
  return mockInkbunny(page);
};
/** Open the app on a clear first screen and wait for the announcement. */
async function first(page: Page) {
  const mock = await setup(page);
  await page.goto("/");
  await expect(sheet(page)).toBeVisible();
  return mock;
}
/** A reload: it does not come back, and is not about to (it would have been up within a few seconds). */
async function gone(page: Page) {
  await page.reload();
  await expect(page.getByTestId("tab-following")).toBeVisible();
  await page.waitForTimeout(4500);
  await expect(sheet(page)).toHaveCount(0);
  expect(await kept(page, SEEN)).toBe("1");
}

test("shows once, on the first open: the app's sheet with stInkBunny's mark, the words and one wide button", async ({ page }) => {
  await first(page);
  const s = sheet(page);
  await expect(page.getByRole("dialog", { name: "Inkbunny is here" })).toBeVisible();
  await expect(s).toContainText("Inkbunny is here");
  await expect(s).toContainText("New in this app");
  await expect(s).toContainText("You can now browse Inkbunny here: on its own side, or mixed with e621 on Both.");
  await expect(s).toContainText("Turning it on takes you to Account, where you can sign in to Inkbunny.");
  await expect(s).toContainText("Later, it is in Settings › Sources.");
  // the mark, 24, in a 44 disc
  const mark = await s.locator(".announce-well .sitemark").boundingBox();
  const well = await s.locator(".announce-well").boundingBox();
  expect(Math.round(mark!.width)).toBe(24);
  expect(Math.round(well!.width)).toBe(44);
  // one wide raised button, not gold (gold stays Play's)
  const btn = page.getByTestId("ib-announce-turn-on");
  await expect(btn).toHaveClass(/btn-tonal/);
  await expect(btn).toHaveClass(/sheet-wide/);
  await expect(btn).not.toHaveClass(/gold/);
  await expect(page.getByTestId("sheet-close")).toBeVisible();
  // it is on eLicks21's navy, and Inkbunny is still off
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
  expect(await kept(page, SOURCES)).toBeNull();
  // once: a reload does not show it again
  await gone(page);
});

test("Turn on Inkbunny: Inkbunny is on, Account opens with Inkbunny's Sign in row, the toast plays, nothing is pressed", async ({ page }) => {
  const mock = await first(page);
  await page.getByTestId("ib-announce-turn-on").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings\/account$/);
  // the switch grew in at the bar's end, the app stays on eLicks21
  await expect(page.getByTestId("site-switch")).toBeVisible();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
  expect(JSON.parse((await kept(page, SOURCES))!).ib).toBe(true);
  // the first arrival's toast, as when it is turned on anywhere
  await expect(page.getByText("Inkbunny is on")).toBeVisible();
  await expect(page.getByText("Change sides at the end of the bar")).toBeVisible();
  // Inkbunny's row, signed out, with its Sign in
  const row = page.getByTestId("account-ib-out");
  await expect(row).toContainText("Sign in to Inkbunny");
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
  // nothing is pressed for the person: no sign-in sheet, no login call
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(mock.calls.filter((c) => c.script === "login")).toEqual([]);
  // Back leaves without signing in
  await page.goBack();
  await expect(page.getByTestId("account-ib-out")).toHaveCount(0);
  await expect(page).not.toHaveURL(/settings/);
  await gone(page);
});

test("after Turn on Inkbunny, Sign in is the person's own press: it opens Inkbunny's sign-in", async ({ page }) => {
  await first(page);
  await page.getByTestId("ib-announce-turn-on").click();
  await page.getByTestId("account-ib-signin").click();
  await expect(page.getByRole("dialog", { name: /Inkbunny/ })).toBeVisible();
});

test("Close is not now: never shown again, Inkbunny stays off", async ({ page }) => {
  await first(page);
  await page.getByTestId("sheet-close").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/settings/);
  expect(await kept(page, SOURCES)).toBeNull();
  await gone(page);
  await expect(page.getByTestId("site-switch")).toHaveCount(0);
});

test("a tap outside is not now: never shown again", async ({ page }) => {
  await first(page);
  await page.locator(".sheet-dim").click({ position: { x: 187, y: 40 } });
  await expect(sheet(page)).toHaveCount(0);
  expect(await kept(page, SOURCES)).toBeNull();
  await gone(page);
});

test("a drag down is not now: never shown again", async ({ page }) => {
  await first(page);
  // the sheet rises into place first: the grabber is where the finger is only once it has stopped
  await page.waitForTimeout(800);
  const g = (await page.locator(".sheet-grab").boundingBox())!;
  const [x, y] = [g.x + g.width / 2, g.y + g.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60);
  await page.mouse.move(x, y + 200);
  await page.mouse.up();
  await expect(sheet(page)).toHaveCount(0);
  expect(await kept(page, SOURCES)).toBeNull();
  await gone(page);
});

test("Back closes it the same way, and it does not come back", async ({ page }) => {
  await first(page);
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await gone(page);
});

test("never shown when Inkbunny is already on", async ({ page }) => {
  await setup(page);
  await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ e6: true, ib: true })), SOURCES);
  await switchTold(page);
  await page.goto("/");
  await expect(page.getByTestId("tab-following")).toBeVisible();
  await page.waitForTimeout(4500);
  await expect(sheet(page)).toHaveCount(0);
  // and not held back for later: it was never marked either
  expect(await kept(page, SEEN)).toBeNull();
});

test("not over the player: a link that opens Play gets no sheet at this opening", async ({ page }) => {
  await setup(page);
  await page.goto("/?play=first&tags=cat");
  await page.waitForTimeout(4500);
  await expect(sheet(page)).toHaveCount(0);
});

/** Signed in to e621 as the made-up account, once per profile. */
const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });

test("Back while Turn on is still working: Inkbunny ends up on, and the person stays where Back took them", async ({ page }) => {
  await first(page);
  // the switch's code is slow to come, so there is a moment to press Back in
  await page.route("**/_next/static/chunks/**", async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  const btn = page.getByTestId("ib-announce-turn-on");
  await btn.click();
  await expect(btn).toHaveAttribute("aria-disabled", "true");
  // focus stays on the pressed button while it works (aria-disabled, not disabled)
  await expect(btn).toBeFocused();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect.poll(async () => JSON.parse((await kept(page, SOURCES)) ?? "{}").ib, { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(1000);
  await expect(page).not.toHaveURL(/settings/);
  await expect(page.getByTestId("account-ib-out")).toHaveCount(0);
});

test("on Following it waits for the follows to be read, and shows once they have been", async ({ page }) => {
  const mock = await mockE621(page);
  await mockInkbunny(page);
  mock.subscriptions = ["a", "b"];
  mock.subscriptionsDelay = 1500;
  await signIn(page);
  const asked = page.waitForRequest((r) => r.url().includes("/tag_subscriptions.json"));
  await page.goto("/following");
  await asked;
  // the follows are asked for and not here yet: nothing is up, and nothing is used up
  await expect(sheet(page)).toHaveCount(0);
  expect(await kept(page, SEEN)).toBeNull();
  await expect(sheet(page)).toBeVisible({ timeout: 10_000 });
  expect(mock.subscriptionReads).toBeGreaterThan(0);
});

test("over Following's first-run list it is not shown at this opening, and not used up", async ({ page }) => {
  const mock = await mockE621(page);
  await mockInkbunny(page);
  mock.setFavorites(Array.from({ length: 20 }, (_, i) => ({ id: 5000 + i, artist: "artist_01" })));
  await signIn(page);
  await page.goto("/following");
  await expect(page.getByTestId("first-run-read").or(page.getByTestId("first-run-pick"))).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(5500);
  await expect(sheet(page)).toHaveCount(0);
  expect(await kept(page, SEEN)).toBeNull();
});

test("when Inkbunny's code won't load, the toast says so and the sheet stays; a second try works", async ({ page }) => {
  await first(page);
  // the toasts' own code comes at idle: let it in first, then nothing new
  await page.waitForTimeout(3500);
  await page.route("**/_next/static/chunks/**", (route) => route.abort());
  await page.getByTestId("ib-announce-turn-on").click();
  await expect(page.getByText("Couldn't load Inkbunny. Check your connection and try again.")).toBeVisible();
  await expect(sheet(page)).toBeVisible();
  await expect(page).not.toHaveURL(/settings/);
  expect(await kept(page, SOURCES)).toBeNull();
  // the button is back for another try
  await expect(page.getByTestId("ib-announce-turn-on")).not.toHaveAttribute("aria-disabled", "true");
  await page.unroute("**/_next/static/chunks/**");
  await page.getByTestId("ib-announce-turn-on").click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByTestId("account-ib-out")).toBeVisible();
});
