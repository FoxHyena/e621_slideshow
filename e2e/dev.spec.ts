import { expect, test, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/** Dev mode (docs/pred-mode/DEV.md): hidden until found; then For You shows how it ranked each post. */
test.use({ viewport: { width: 375, height: 812 } });

const POSTS: MockPostSpec[] = Array.from({ length: 40 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 500 - i }));
async function setup(page: Page, { pred = true, dev, posts = POSTS }: { pred?: boolean; dev?: boolean; posts?: MockPostSpec[] } = {}) {
  const mock = await mockE621(page, posts);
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
  return mock;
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
  expect(copied.taste + copied.popular + copied.similar + copied.looks + copied.artist).toBeCloseTo(copied.value, 6);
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

test("Pred mode: after a reload the scores come back by themselves, once, also for posts already seen, and nothing in view moves", async ({ page }) => {
  await setup(page, { dev: true });
  await page.goto("/for-you");
  await ready(page);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester") ?? "{}") as { pred?: boolean; ids: number[] });
  await expect.poll(async () => (await saved()).pred ?? false, { timeout: 20_000 }).toBe(true);
  // looked at long enough to be left out of the next ranking
  await page.waitForTimeout(2500);
  const first = await cards(page).first().getAttribute("data-post-id");
  const asked: string[] = [];
  page.on("request", (r) => {
    const tags = new URL(r.url()).searchParams.get("tags") ?? "";
    if (/^~/.test(tags) && /order:score/.test(tags)) asked.push(tags);
  });
  await page.reload();
  await ready(page);
  await expect(page.getByTestId("dev-note").first()).toContainText(/#1 \d\.\d\d/, { timeout: 20_000 });
  expect(await cards(page).first().getAttribute("data-post-id")).toBe(first);
  await expect(page.getByTestId("dev-note").filter({ hasText: "no score" })).toHaveCount(0);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
  const n = asked.length;
  expect(n).toBeGreaterThan(0);
  await page.waitForTimeout(2500);
  expect(asked).toHaveLength(n);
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

test("an artist you follow comes up and one you snoozed goes down, from the first list, and the notes say so", async ({ page }) => {
  const mock = await setup(page, { dev: true });
  mock.subscriptions = ["artist_20"];
  await page.addInitScript((until) => localStorage.setItem("e6ss:v1:snoozes", JSON.stringify({ "e6:artist_3": until })), Date.now() + 86_400_000);
  await page.goto("/for-you");
  await ready(page);
  await expect.poll(() => page.evaluate(() => !!JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester") ?? "{}").pred)).toBe(true);
  const ids = await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!).ids as number[]);
  expect(ids).toHaveLength(40);
  // (by favorites alone, all fitting alike: 21st and 4th)
  expect(ids.indexOf(1020)).toBeLessThan(15);
  expect(ids.indexOf(1003)).toBeGreaterThan(5);
  await page.getByTestId("dev-top-open").click();
  await expect(page.getByTestId("dev-top")).toContainText("One you follow adds 0.20, one you snoozed takes 0.30");
  for (const [id, says] of [[1020, "+0.20You follow them"], [1003, "\u22120.30You snoozed them"]] as const) {
    const card = page.locator(`[data-testid="post-card"][data-post-id="${id}"]`);
    for (let i = 0; i < 60 && !(await card.count()); i++) {
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(80);
    }
    await card.getByRole("button", { name: "Open the score breakdown" }).evaluate((e) => (e as HTMLElement).click());
    await expect(card.getByTestId("dev-note")).toContainText(says);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
});

test("reading a post's breakdown isn't looking at the post", async ({ page }) => {
  await setup(page, { dev: true });
  await page.goto("/for-you");
  await ready(page);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester") ?? "{}").pred ?? false), { timeout: 20_000 }).toBe(true);
  // (at the very top no post is in front)
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(300);
  const card = cards(page).filter({ has: page.getByTestId("dev-note") }).first();
  const id = Number(await card.getAttribute("data-post-id"));
  await card.getByRole("button", { name: "Open the score breakdown" }).click();
  await expect(card.getByTestId("dev-note")).toContainText("No say yet");
  await page.waitForTimeout(5000);
  await card.getByRole("button", { name: "Close the score breakdown" }).click();
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  const ms = () =>
    page.evaluate(
      (id) =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open("e6ss", 1);
          open.onsuccess = () => {
            const get = open.result.transaction("kv").objectStore("kv").getAll();
            get.onsuccess = () => {
              open.result.close();
              const looks = get.result.flatMap((v: { looks?: unknown }) => (Array.isArray(v?.looks) ? (v.looks as { id: number; ms?: number }[]) : []));
              resolve(looks.filter((l) => l.id === id).reduce((s, l) => s + (l.ms ?? 0), 0));
            };
          };
        }),
      id,
    );
  await expect.poll(ms).toBeGreaterThan(800);
  expect(await ms()).toBeLessThan(4000);
});

for (const pred of [false, true])
  test(`${pred ? "Pred mode" : "For You"}: a card's marked tags are the ones the breakdown says raised it most, the artist aside, also after a reload`, async ({ page }) => {
    // everyone has pawpads; the painter's are liked most of all; the rare gem says less than the common scarf
    const mock = await setup(page, {
      dev: true,
      pred,
      posts: Array.from({ length: 40 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", ...(i % 2 ? ["scarf"] : ["hat"]), ...(i % 3 ? [] : ["toebeans"]), ...(i % 5 ? [] : ["gem"])], artist: i % 4 === 1 ? "painter" : `artist_${i}`, favs: 500 - i })),
    });
    mock.setFavorites(Array.from({ length: 24 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", ...(i % 4 ? ["scarf"] : []), ...(i % 2 ? ["toebeans"] : []), ...(i % 6 ? [] : ["gem"])], artist: i % 2 ? "painter" : "someone" })));
    // (the site is as big as its newest id: 1039)
    mock.tagCounts = { pawpads: 100, scarf: 60, toebeans: 20, gem: 2, hat: 60, painter: 3, someone: 3 };
    await page.goto("/for-you");
    await ready(page);
    await expect(page.getByTestId("dev-note").first()).toContainText("#1", { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester") ?? "null")?.shares?.length ?? 0), { timeout: 20_000 }).toBeGreaterThan(0);
    const marks = () =>
      cards(page).evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute("data-post-id")!, [...e.querySelectorAll("[data-testid=card-tag][data-marked]")].map((t) => t.getAttribute("data-tag")!)])));
    const first = await marks();
    expect(Object.keys(first).length).toBeGreaterThan(1);
    let painted = false;
    for (const id of Object.keys(first)) {
      const card = cards(page).and(page.locator(`[data-post-id="${id}"]`));
      await card.scrollIntoViewIfNeeded();
      await card.getByRole("button", { name: "Open the score breakdown" }).click();
      const row = await card.getByTestId("dev-note").locator("dt", { hasText: "Raised by" }).locator("xpath=following-sibling::dd[1]").locator(".dev-tag").allTextContents();
      await card.getByRole("button", { name: "Close the score breakdown" }).click();
      const raised = row.map((t) => t.replace(/\s*\+[\d.]+$/, "").replaceAll(" ", "_"));
      painted ||= raised.includes("painter");
      const shown = raised.filter((t) => !/^rating|^painter$|^artist_|^someone$/.test(t));
      expect(first[id], `post ${id}: ${row}`).toEqual(shown.slice(0, 2));
    }
    expect(painted).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.reload();
    await ready(page);
    const again = await marks();
    for (const id of Object.keys(again)) if (first[id]) expect(again[id]).toEqual(first[id]);
  });
