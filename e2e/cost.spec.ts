import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/** What the app asks of e621 and of a slow connection (audit 2026-12-21, slice 4). Mocks only. */
test.use({ viewport: { width: 375, height: 812 } });

test("two tabs share e621's limit: their requests start half a second apart, not at once", async ({ context }) => {
  const at: number[] = [];
  const tabs: Page[] = [];
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await mockE621(page);
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    // (when the page let it go, not when the mock saw it)
    page.on("requestfinished", (r) => {
      if (new URL(r.url()).host === "e621.net" && r.method() !== "OPTIONS") at.push(r.timing().startTime);
    });
    tabs.push(page);
  }
  await Promise.all(tabs.map((p) => p.goto("/search?tags=wolf")));
  for (const p of tabs) await expect(p.locator("[data-testid=post-card]:visible").first()).toBeVisible();
  await tabs[0].waitForTimeout(2500);
  at.sort((a, b) => a - b);
  expect(at.length).toBeGreaterThanOrEqual(4);
  for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1], `requests ${i} and ${i + 1}`).toBeGreaterThan(400);
});

for (const c of [
  { name: "data saver on", connection: { saveData: true, effectiveType: "4g" }, ahead: 1 },
  { name: "a slow connection", connection: { saveData: false, effectiveType: "3g" }, ahead: 1 },
  { name: "a fast one", connection: { saveData: false, effectiveType: "4g" }, ahead: 4 },
])
  test(`the slideshow loads ${c.ahead} ahead with ${c.name}`, async ({ page }) => {
    await page.addInitScript((v) => Object.defineProperty(navigator, "connection", { configurable: true, value: { ...v, addEventListener() {}, removeEventListener() {} } }), c.connection);
    const mock = await mockE621(page);
    const asked = new Set<string>();
    page.on("request", (r) => void (r.url().startsWith("https://static1.e621.net/") && asked.add(r.url())));
    await page.goto("/search?tags=wolf");
    await expect(page.locator("[data-testid=post-card]:visible").first()).toBeVisible();
    const first = await page.locator("[data-testid=post-card]:visible").first().getAttribute("data-post-id");
    const order = [...mock.posts].sort((a, b) => Number(b.id) - Number(a.id));
    const from = order.findIndex((p) => String(p.id) === first);
    const originals = order.slice(from + 1, from + 6).map((p) => p.files.original.url!);
    await page.getByTestId("play-fab").click();
    await expect(page.getByTestId("player")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(originals.filter((u) => asked.has(u)).length).toBe(c.ahead);
  });

test("signing out takes the account's blacklist off the screen and the device", async ({ page }) => {
  await mockE621(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    localStorage.setItem("e6ss:v1:search", JSON.stringify({ blacklist: "my_own_rule\nyoung -rating:s" }));
  });
  await page.goto("/settings/content");
  const legacyMatch = page.getByRole("button", { name: "Remove young -rating:s", exact: true });
  await expect(page.getByRole("button", { name: "Remove account_rule" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove my_own_rule" })).toBeVisible();
  await expect(legacyMatch).toBeVisible();
  await page.goto("/settings/account");
  await page.getByTestId("sign-out").click();
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect(page.getByTestId("sign-out")).toHaveCount(0);
  await page.goto("/settings/content");
  await expect(page.getByRole("button", { name: "Remove my_own_rule" })).toBeVisible();
  await expect(legacyMatch).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove account_rule" })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("account_rule");
});

test("a post link with the picture open, or with something added to it, still opens its post; Back and a reload too", async ({ page }) => {
  await mockE621(page);
  await page.goto("/post/1149?utm_source=x");
  await expect(page.getByTestId("post-page")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("post-page")).toBeVisible();
  await page.goto("/post/1150?view=1150");
  await expect(page.getByTestId("viewer")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("post-page")).toBeVisible();
  await expect(page).toHaveURL(/\/post\/1150$/);
});
