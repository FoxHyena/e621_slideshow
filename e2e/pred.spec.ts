import { expect, test, type Page } from "@playwright/test";
import { mockE621, type E621Mock } from "./mock";

/** Pred mode (docs/pred-mode): off it is today's For You; on, it keeps looks on the device, and nowhere else. */
test.use({ viewport: { width: 375, height: 812 } });

const MARK = "pred-mode-chunk";
const N = 40;

async function setup(page: Page, { on = true, remember = true } = {}): Promise<E621Mock> {
  const posts = Array.from({ length: N }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", "solo"], artist: `artist_${i}`, favs: 500 - i }));
  const mock = await mockE621(page, posts);
  mock.setFavorites(Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "toebeans", "solo"] })));
  mock.tagCounts = { pawpads: 5, toebeans: 5 };
  await page.addInitScript(
    ([on, remember]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      if (remember) localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
      if (on) localStorage.setItem("e6ss:v1:search", JSON.stringify({ tags: "", blacklist: "", pred: true }));
    },
    [on, remember] as const,
  );
  return mock;
}

/** Everything Pred mode has on the device. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, { looks: { id: number; ms?: number; s: string; did?: string[] }[]; no: Record<string, unknown> }>>((resolve, reject) => {
        const open = indexedDB.open("e6ss", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("kv");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const out: Record<string, never> = {};
          const c = open.result.transaction("kv").objectStore("kv").openCursor();
          c.onsuccess = () => {
            if (!c.result) {
              open.result.close();
              return resolve(out);
            }
            if (/^(pred|twins)/.test(String(c.result.key))) out[String(c.result.key)] = c.result.value as never;
            c.result.continue();
          };
        };
      }),
  );
const looks = async (page: Page) => Object.values(await stored(page)).flatMap((r) => r.looks ?? []);
const running = (page: Page) => expect.poll(() => page.evaluate((m) => performance.getEntriesByName(m).length, MARK)).toBe(1);
const firstRanked = (page: Page) => expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 15_000 });
const cardIds = (page: Page) => page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
/** Write what is waiting, as leaving the page does. */
const leave = (page: Page) => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));

test("off: none of its code is fetched and nothing is kept, through For You, a post and Play", async ({ page }) => {
  await setup(page, { on: false });
  const code: Promise<string>[] = [];
  page.on("response", (r) => {
    if (/\.js(\?|$)/.test(r.url())) code.push(r.text().catch(() => ""));
  });
  await page.goto("/for-you");
  await firstRanked(page);
  await page.mouse.wheel(0, 1500);
  await page.waitForTimeout(800);
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("player")).toBeVisible();
  await page.waitForTimeout(500);
  await page.goBack();
  expect((await Promise.all(code)).filter((t) => t.includes(`"${MARK}"`))).toHaveLength(0);
  expect(await stored(page)).toEqual({});
});

test("the switch is in Tune and in Settings, says what it does, and moves nothing until Update ranking", async ({ page }) => {
  await setup(page, { on: false });
  await page.goto("/for-you");
  await firstRanked(page);
  const before = await cardIds(page);
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-pred").click();
  await expect(page).toHaveURL(/\/for-you\/tune$/);
  const sw = page.getByTestId("pred-mode");
  await expect(sw).not.toBeChecked();
  await expect(page.locator("label", { has: sw })).toContainText("Learns from how long you look at posts. That stays on this device.");
  await expect(page.getByTestId("pred-note")).toContainText("asks e621 who favorited some of your older favorites");
  await sw.click();
  await expect(sw).toBeChecked();
  await running(page);
  await page.goBack();
  await expect(page.getByTestId("update-ranking")).toHaveText(/Update ranking.*Pred mode on/);
  expect(await cardIds(page)).toEqual(before);
  await page.getByTestId("update-ranking").click();
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
  await firstRanked(page);
  await page.goto("/settings/for-you");
  await expect(page.getByTestId("pred-mode")).toBeChecked();
});

test("looks are kept, a seen post isn't in the next ranking, and a reload keeps the order", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  const first = (await cardIds(page))[0];
  await page.waitForTimeout(1500);
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(700);
  await leave(page);
  await expect.poll(async () => (await looks(page)).find((l) => l.id === first)?.ms ?? 0).toBeGreaterThan(1200);
  await page.reload();
  await firstRanked(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await cardIds(page))[0]).toBe(first);
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-refresh").click();
  await page.getByTestId("update-ranking").click({ timeout: 15_000 });
  await expect.poll(async () => (await cardIds(page)).includes(first)).toBe(false);
});

test("Not interested takes the post out, Undo puts it back in its place, and it stays out after a reload", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  const before = await cardIds(page);
  const menu = () => page.getByTestId("card-menu").first().click();
  await menu();
  await page.getByTestId("not-interested").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("Hidden. Less like this");
  await expect.poll(async () => (await cardIds(page))[0]).toBe(before[1]);
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await cardIds(page))[0]).toBe(before[0]);
  await menu();
  await page.getByTestId("not-interested").click();
  await expect.poll(async () => (await cardIds(page))[0]).toBe(before[1]);
  await leave(page);
  await page.reload();
  await firstRanked(page);
  expect((await cardIds(page))[0]).toBe(before[1]);
  await page.goto("/settings/for-you");
  await expect(page.getByTestId("pred-kept")).toContainText("1 post hidden");
});

test("Play turning by itself keeps nothing; pausing does", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ intervalSec: 1 })));
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("player")).toBeVisible();
  const at = () => new URL(page.url()).searchParams.get("play");
  const start = at();
  await expect.poll(at, { timeout: 15_000 }).not.toBe(start);
  await leave(page);
  expect((await looks(page)).filter((l) => l.s === "play")).toEqual([]);
  await page.keyboard.press("Space");
  await page.waitForTimeout(200);
  await leave(page);
  await expect.poll(async () => (await looks(page)).filter((l) => l.s === "play").map((l) => l.did)).toEqual([["pause"]]);
});

test("a sign-out deletes it all, Clear asks first, and no request ever carries it", async ({ page }) => {
  await setup(page);
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  await page.waitForTimeout(1200);
  await leave(page);
  await expect.poll(async () => (await looks(page)).length).toBeGreaterThan(0);
  await page.goto("/settings/for-you");
  await expect(page.getByTestId("pred-count")).toContainText("remembered on this device");
  await page.getByTestId("pred-clear").click();
  await expect(page.getByTestId("pred-kept")).toContainText("Posts you’ve seen or hidden can show up again");
  expect((await looks(page)).length).toBeGreaterThan(0);
  await page.getByTestId("pred-clear").click();
  await expect(page.getByTestId("pred-count")).toHaveText("Nothing remembered yet");
  expect(await looks(page)).toEqual([]);
  await page.goto("/for-you");
  await firstRanked(page);
  await page.waitForTimeout(1200);
  await leave(page);
  await expect.poll(async () => (await looks(page)).length).toBeGreaterThan(0);
  await page.goto("/settings/account");
  await page.getByTestId("sign-out").click();
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect.poll(() => stored(page)).toEqual({});
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("pred")))).toEqual([]);
  expect(sent.filter((s) => /epoch|"ms"|looks|predNews/.test(s))).toEqual([]);
});
