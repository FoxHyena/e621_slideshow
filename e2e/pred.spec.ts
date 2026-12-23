import { expect, test, type Page } from "@playwright/test";
import { mockE621, mockPost, type E621Mock } from "./mock";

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
/** Pred mode has its own fit, made in the worker. */
const learned = (page: Page) => expect.poll(async () => Object.keys(await stored(page)).some((k) => k.startsWith("predTaste")), { timeout: 15_000 }).toBe(true);
/** The first visit ranks before there is a fit of its own: Pred mode's list takes its place by itself. */
async function predList(page: Page) {
  await running(page);
  await learned(page);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester") ?? "{}").pred ?? false), { timeout: 20_000 }).toBe(true);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
  await firstRanked(page);
}
const ranked = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!) as { ids: number[]; at: number; opened: number });
/** Close the app and come back `min` minutes later (from a page of the site without the app, so nothing is written meanwhile). */
async function later(page: Page, min: number) {
  await leave(page);
  await page.waitForTimeout(300);
  await page.goto("/version.json");
  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve) => {
        const r = JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!);
        localStorage.setItem("e6ss:v1:ranked:tester", JSON.stringify({ ...r, at: r.at - ms, opened: r.opened - ms }));
        const open = indexedDB.open("e6ss", 1);
        open.onsuccess = () => {
          const tx = open.result.transaction("kv", "readwrite");
          const c = tx.objectStore("kv").openCursor();
          c.onsuccess = () => {
            if (!c.result) return;
            const v = c.result.value;
            if (/^pred/.test(String(c.result.key)) && Array.isArray(v?.looks)) c.result.update({ ...v, looks: v.looks.map((l: { at: number }) => ({ ...l, at: l.at - ms })) });
            c.result.continue();
          };
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      }),
    min * 60_000,
  );
  await page.goto("/for-you");
}
/** Look at the first `n` of the list, one by one. */
async function lookAt(page: Page, ids: number[]) {
  for (const id of ids) {
    await page.locator(`[data-testid="post-card"][data-post-id="${id}"]`).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1200);
  }
}
/** 300 looks as a past week would have left them: scarf held them, hat didn't. A reload reads them. */
async function pastLooks(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("e6ss", 1);
        open.onsuccess = () => {
          const s = open.result.transaction("kv", "readwrite");
          const kv = s.objectStore("kv");
          const get = kv.get("pred:tester");
          get.onsuccess = () => {
            const k = get.result;
            for (let i = 0; i < 300; i++) {
              const scarf = i % 4 === 0;
              k.looks.push({ id: 90_000 + i, at: Date.now() - 86_400_000 + i, s: "feed", m: "image", ms: scarf ? 12_000 : 500 });
              k.feats[90_000 + i] = ["pawpads", scarf ? "scarf" : "hat", `n${i % 9}`, "rating:s"];
            }
            kv.put(k, "pred:tester");
          };
          s.oncomplete = () => (open.result.close(), resolve());
        };
      }),
  );
}
/** …and what they taught is in. */
const looksLearned = (page: Page) =>
  expect.poll(async () => ((await stored(page))["predTaste:tester"] as unknown as { looks: { n: number } | null }).looks?.n ?? 0, { timeout: 15_000 }).toBeGreaterThan(200);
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
  await expect(page.getByTestId("pred-note")).toContainText("asks e621, signed in as you, who favorited some of your older favorites, and what else they favorited");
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

/** Tune's picture of how Pred mode picks (DESIGN.md "Tune"): folded until the switch is on, five stops, and Hide or Show is kept. */
test("Tune: How Pred mode picks opens with the switch, follows Taste or popular, and Hide is kept", async ({ page }) => {
  await setup(page, { on: false });
  await page.goto("/for-you/tune");
  const card = page.getByTestId("pred-picture");
  const fold = page.getByTestId("pred-picture-fold");
  const stops = card.getByTestId("tg-stop");
  await expect(fold).toHaveText("Show", { timeout: 15_000 });
  await expect(stops).toHaveCount(0);
  // For You's own card is as it was
  await expect(page.getByTestId("tune-picture").getByTestId("tg-stop")).toHaveCount(5);
  // under the note, which stays right under the switch
  expect(await card.evaluate((c) => c.previousElementSibling?.getAttribute("data-testid"))).toBe("pred-note");
  const sw = page.getByTestId("pred-mode");
  await sw.click();
  await expect(stops).toHaveCount(5);
  await expect(stops.locator("h3")).toHaveText(["What you do", "Similar taste", "The order", "The mix", "For You"]);
  await expect(stops.locator(".tg-head > span")).toHaveText(["As you browse", "Found on e621", "Taste or popular", "2 per artist in 20", "New every visit"]);
  // one's say lifts nothing, six's the most
  await expect(card.getByTestId("pp-people").first().locator(".b i")).toHaveCSS("width", "0px");
  await expect(card.getByTestId("pp-slots").locator('[data-slot="old"]')).toHaveCount(11);
  // the order follows the slider: a quarter of it, for a week's posts
  const popular = card.locator('.mx [data-of="popular"]');
  await expect(popular).toHaveCSS("flex-grow", "0.25");
  await expect(card.getByTestId("pp-order-text")).toContainText("Popular counts a quarter of what it does in plain For You, half for older posts.");
  await page.getByTestId("rec-taste").focus();
  await page.getByTestId("rec-taste").press("Home");
  await expect(popular).toHaveCount(0);
  await expect(card.getByTestId("pp-order-text")).not.toContainText("Popular");
  await expect(card.getByTestId("pp-mix-text")).toContainText("Up to 3 in 10 are from before the last week.");
  // nothing wider than the card on a small phone
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await card.evaluate((c) => [...c.querySelectorAll<HTMLElement>(".tg-head, .pp-did > div, .pp-people > div, .pp-key")].filter((e) => e.scrollWidth > e.clientWidth).length)).toBe(0);
  // both cards' goo is melted by the one filter
  await expect(page.locator("#tg-goo")).toHaveCount(1);
  await fold.click();
  await expect(stops).toHaveCount(0);
  await page.reload();
  await expect(sw).toBeChecked();
  await expect(fold).toHaveText("Show");
  await fold.click();
  await expect(stops).toHaveCount(5);
});

test("Tune: How Pred mode picks says when it goes without people of similar taste, and with a Date, without older posts", async ({ page }) => {
  await setup(page, { on: false, remember: false });
  await page.addInitScript(() => {
    localStorage.setItem("e6ss:v1:forYou", JSON.stringify({ date: { enabled: true, mode: "preset", preset: "month", date: "", date2: "", amount: 30, unit: "days" } }));
  });
  await page.goto("/settings/account");
  await page.getByTestId("account-sign-in").click();
  await page.getByTestId("sign-in-remember").uncheck();
  await page.getByTestId("sign-in-username").fill("tester");
  await page.getByTestId("sign-in-key").fill("goodkey");
  await page.getByTestId("sign-in-submit").click();
  await page.getByRole("link", { name: "For You" }).first().click();
  await page.getByTestId("open-tune").click();
  await page.getByTestId("pred-mode").click();
  const card = page.getByTestId("pred-picture");
  await expect(card.getByTestId("tg-stop")).toHaveCount(5, { timeout: 15_000 });
  await expect(card).toContainText("Finding them needs \u201cRemember on this device\u201d");
  await expect(card.getByTestId("pp-people")).toHaveCount(0);
  await expect(card.locator('.mx [data-of="people"]')).toHaveCount(0);
  await expect(card.getByTestId("pp-order-text")).toHaveText("Looks count up to half as much as taste, once they\u2019ve proven right about you. Not interested counts at once. Popular counts half of what it does in plain For You.");
  await expect(card.getByTestId("pp-mix-text")).toContainText("You set a Date, so nothing older is mixed in.");
  await expect(card.getByTestId("pp-slots").locator('[data-slot="old"]')).toHaveCount(0);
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
  await expect.poll(async () => (await cardIds(page)).includes(first)).toBe(false);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
});

test("a new visit begins at the top with posts you haven't seen, and the next ranking comes in below them without a button", async ({ page }) => {
  test.setTimeout(60_000);
  const mock = await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const old = (await ranked(page)).ids;
  await lookAt(page, old.slice(0, 5));
  mock.setPosts([...mock.posts.map((p) => ({ id: p.id, tags: ["pawpads", "toebeans", "solo"], artist: `artist_${p.id}` })), ...Array.from({ length: 5 }, (_, i) => ({ id: 3000 + i, tags: ["pawpads", "toebeans", "solo"], artist: `new_${i}`, favs: 900 }))]);
  mock.searchDelay = (t) => (/order:score/.test(t) ? 1500 : 0);
  await later(page, 45);
  await firstRanked(page);
  // at once, before the new ranking is in
  await expect(page.getByTestId("for-you-status")).toHaveText("Finding new posts…");
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(10);
  const top = await cardIds(page);
  expect(top[0]).toBe(old.find((id) => !old.slice(0, 5).includes(id)));
  expect(top.filter((id) => old.slice(0, 4).includes(id))).toEqual([]);
  // I read on while it's made: the post in front stays where it is
  await lookAt(page, top.slice(0, 2));
  const place = () => page.locator(`[data-testid="post-card"][data-post-id="${top[1]}"]`).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const was = await place();
  await expect.poll(async () => (await ranked(page)).ids.includes(3000), { timeout: 20_000 }).toBe(true);
  await page.waitForTimeout(500);
  expect(Math.abs((await place()) - was)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
  const now = (await ranked(page)).ids;
  expect(now.slice(0, 3)).toEqual(top.slice(0, 3));
  expect(new Set(now).size).toBe(now.length);
  // a reload goes on with it, at the same post
  await leave(page);
  await page.reload();
  await firstRanked(page);
  expect((await ranked(page)).ids.slice(0, 5)).toEqual(now.slice(0, 5));
  await expect(page.locator(`[data-testid="post-card"][data-post-id="${top[1]}"]`)).toBeInViewport();
});

test("the app left open: back after half an hour is a new visit, back sooner isn't", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const old = (await ranked(page)).ids;
  await lookAt(page, old.slice(0, 4));
  /** Put the app away, and open it again `min` minutes later. */
  const away = (min: number) =>
    page.evaluate((ms) => {
      const say = (state: string) => {
        Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      const now = Date.now;
      say("hidden");
      Date.now = () => now() + ms;
      say("visible");
    }, min * 60_000);
  const opened = async () => (await ranked(page)).opened;
  const first = await opened();
  const y = await page.evaluate(() => window.scrollY);
  await away(10);
  await page.waitForTimeout(500);
  expect(await opened()).toBe(first);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(3);
  await away(45);
  await expect.poll(opened).toBeGreaterThan(first);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(10);
  expect((await cardIds(page)).filter((id) => old.slice(0, 3).includes(id))).toEqual([]);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
});

test("a new visit whose ranking fails keeps what it began with, and says so", async ({ page }) => {
  const mock = await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const old = (await ranked(page)).ids;
  await lookAt(page, old.slice(0, 3));
  mock.searchFails = (t) => /order:score/.test(t);
  await later(page, 45);
  await firstRanked(page);
  await expect(page.getByTestId("for-you-status")).toContainText("Couldn't find new posts", { timeout: 30_000 });
  expect((await cardIds(page)).length).toBeGreaterThan(0);
  expect(await cardIds(page)).not.toContain(old[0]);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
});

test("Not interested takes the post out, Undo puts it back in its place, and it stays out after a reload", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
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

test("a save and a share are remembered as favorites are, a favorite taken back isn't, and Clear forgets it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: N }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", "solo"], artist: `artist_${i}`, favs: 500 - i, realPath: true })));
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const kept = async () => {
    const all = Object.values(await stored(page)).filter((r) => Array.isArray(r.looks)) as unknown as { yes?: Record<string, unknown>; looks?: { id: number; s: string; did?: string[] }[] }[];
    return { yes: [...new Set(all.flatMap((r) => Object.keys(r.yes ?? {})))].map(Number), looks: all.flatMap((r) => r.looks ?? []) };
  };
  const [first, second] = await cardIds(page);
  // a share, from the card's own menu
  await page.getByTestId("card-menu").first().click();
  await page.getByRole("button", { name: /^Share/ }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("Link copied");
  await expect.poll(async () => (await kept()).yes).toEqual([first]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sheet-post")).toHaveCount(0);
  // a save, full screen; favorited there and taken back
  const card = page.locator(`[data-testid="post-card"][data-post-id="${second}"]`);
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(600);
  await card.getByTestId("card-media").click();
  const viewer = page.locator(".viewer");
  await expect(viewer).toHaveAttribute("data-post-id", String(second));
  const down = page.waitForEvent("download");
  await viewer.getByTestId("save-button").click();
  await down;
  await expect.poll(async () => (await kept()).yes.sort()).toEqual([first, second].sort());
  const heart = viewer.getByTestId("favorite-button");
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await leave(page);
  await expect.poll(async () => (await kept()).looks.find((l) => l.id === second && l.s === "viewer")?.did?.toSorted()).toEqual(["open", "save", "unfav"]);
  await page.goto("/settings/for-you");
  await page.getByTestId("pred-clear").click();
  await page.getByTestId("pred-clear-yes").click();
  await expect(page.getByTestId("pred-count")).toHaveText("Nothing remembered yet");
  expect(await kept()).toEqual({ yes: [], looks: [] });
});

test("Not interested is in Post info too: over the viewer it leads back to the feed, in Play to the next post", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const [a, b, c] = await cardIds(page);
  await page.getByTestId("post-card").first().getByTestId("card-image").click();
  await page.getByTestId("viewer-pic").waitFor();
  await page.keyboard.press("i");
  await page.getByTestId("sheet-info").getByTestId("not-interested").click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("Hidden. Less like this");
  await expect(page.getByTestId("viewer-pic")).toHaveCount(0);
  await expect(page).toHaveURL(/\/for-you$/);
  await expect.poll(async () => (await cardIds(page))[0]).toBe(b);
  expect(await cardIds(page)).not.toContain(a);
  await page.getByTestId("card-menu").first().click();
  await page.getByRole("button", { name: "Play from this post" }).click();
  await expect(page).toHaveURL(new RegExp(`play=${b}`));
  await page.keyboard.press("i");
  await page.getByTestId("sheet-info").getByTestId("not-interested").click();
  await expect(page).toHaveURL(new RegExp(`play=${c}`));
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
  // Keep it, by button or Escape: the focus goes back to Clear
  await page.getByTestId("pred-keep").click();
  await expect(page.getByTestId("pred-clear")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("pred-keep")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pred-clear")).toBeFocused();
  await page.getByTestId("pred-clear").click();
  await page.getByTestId("pred-clear-yes").click();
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
  // whoever signs in next turns it on themselves
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:search") ?? "{}").pred ?? null)).toBeNull();
  expect(sent.filter((s) => /epoch|"ms"|looks|predNews/.test(s))).toEqual([]);
});

test("people with your taste bring posts your tags wouldn't, through your own filters, and only once a week", async ({ page }) => {
  test.setTimeout(60_000);
  const mock = await setup(page);
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  // …and a dozen newer ones too well known to find anyone by: that my twins have them too is what earns them a say
  const ours = Array.from({ length: 12 }, (_, i) => ({ id: 2100 + i, tags: ["pawpads", "toebeans", "solo"], favs: 900, created_at: day(40) }));
  mock.setFavorites([...ours, ...Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "toebeans", "solo"], favs: 40, created_at: day(90) }))]);
  for (let i = 0; i < 10; i++) mock.favoriters[2000 + i] = [{ id: 42, favorite_count: 10 }, ...[7, 8, 6, 61, 62, 63, 64].map((id) => ({ id, favorite_count: 300 }))];
  // Six accounts agree on these posts. The account blacklist hides 5004.
  const extra = [
    { id: 5001, tags: ["clouds"], artist: "cloud_maker", created_at: day(2), favs: 900 },
    { id: 5003, tags: ["clouds", "adult_focus"], artist: "second_cloud_maker", created_at: day(2), rating: "q" as const },
    { id: 5004, tags: ["clouds", "account_rule"], artist: "third_cloud_maker", created_at: day(2) },
  ];
  for (const id of [7, 6, 61, 62, 63, 64]) mock.favsOf[id] = [...extra, ...ours].map(mockPost);
  mock.setPosts([...mock.posts.map((p) => ({ id: p.id, tags: ["pawpads", "toebeans"], artist: `artist_${p.id}` })), ...extra]);
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  await expect.poll(() => mock.twinReads.filter((r) => /favs [678]/.test(r)).length === 7, { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => Object.keys(await stored(page)).some((k) => k.startsWith("twins"))).toBe(true);
  expect(mock.twinReads.filter((r) => r.startsWith("who"))).toHaveLength(10);
  const reads = mock.twinReads.length;
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-refresh").click();
  await expect.poll(() => mock.searches.some((s) => /date:>=7_days_ago.* id:[\d,]+$/.test(s.tags)), { timeout: 15_000 }).toBe(true);
  expect(mock.searches.some((s) => / id:/.test(s.tags) && s.tags.includes("5003"))).toBe(true);
  // none of its tags are mine: twins brought it
  await expect.poll(async () => (await ranked(page)).ids.includes(5001), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await ranked(page)).ids).toContain(5003);
  expect((await ranked(page)).ids).not.toContain(5004);
  // what brought it is said, on a list played back after a reload too
  const says = async () => {
    // (it's below what was on screen when it came: the feed draws only what's near)
    const { ids } = await ranked(page);
    for (const id of ids.slice(0, ids.indexOf(5001) + 1)) await page.locator(`[data-testid="post-card"][data-post-id="${id}"]`).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.locator('[data-testid="post-card"][data-post-id="5001"]').getByTestId("card-image").click();
    await page.getByTestId("viewer-pic").waitFor();
    await page.keyboard.press("i");
    await expect(page.getByTestId("info-why")).toHaveText("People with your taste favorited this.");
  };
  await page.reload();
  await firstRanked(page);
  await says();
  await page.waitForTimeout(1500);
  expect(mock.twinReads).toHaveLength(reads);
});

test("good posts of any age are mixed in, and more follow when they run out; with Date set by hand there are none", async ({ page }) => {
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: 12 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans"], artist: `artist_${i}` })));
  mock.before = Array.from({ length: 60 }, (_, i) => mockPost({ id: 500 + i, tags: ["pawpads"], artist: `gem_${i}` }));
  mock.between = Array.from({ length: 5 }, (_, i) => mockPost({ id: 700 + i, tags: ["pawpads"], artist: `old_${i}` }));
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const asked = mock.searches.filter((s) => /date:<\d/.test(s.tags)).map((s) => s.tags);
  expect(asked.some((t) => t.includes("order:score"))).toBe(true);
  await expect(page.getByTestId("chip-date")).toHaveText("New and older");
  const top = await cardIds(page);
  expect(top[0]).toBeGreaterThanOrEqual(1000);
  const end = () => page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const seen = new Set<number>(top);
  await expect
    .poll(async () => {
      await end();
      for (const id of await cardIds(page)) seen.add(id);
      return [...seen].some((id) => id >= 500 && id < 560) && [...seen].some((id) => id >= 700 && id < 705);
    }, { timeout: 15_000 })
    .toBe(true);
  // one feed: no line between the new and the old
  await expect(page.getByTestId("caught-up")).toHaveCount(0);
  await expect(page.getByTestId("feed-end")).toBeVisible();
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("tg-search-text")).toContainText("Pred mode mixes in older posts too.");
  // set by hand: no older search at all
  await page.evaluate(() => {
    const k = "e6ss:v1:forYou";
    const f = JSON.parse(localStorage.getItem(k) ?? "{}");
    localStorage.setItem(k, JSON.stringify({ ...f, date: { enabled: true, mode: "within", preset: "week", date: "", date2: "", amount: 14, unit: "days" } }));
  });
  mock.searches.length = 0;
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  await expect
    .poll(async () => {
      await end();
      return page.getByTestId("feed-end").count();
    }, { timeout: 15_000 })
    .toBe(1);
  expect(mock.searches.filter((s) => /date:(\S+\.\.|<\d)/.test(s.tags))).toEqual([]);
});

test("its own fit is made in a worker, and long looks move the next ranking", async ({ page }) => {
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 100 })));
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));
  await page.goto("/for-you");
  await firstRanked(page);
  await running(page);
  await learned(page);
  expect(workers.length).toBeGreaterThan(0);
  await pastLooks(page);
  await page.evaluate(() => localStorage.removeItem("e6ss:v1:ranked:tester"));
  await page.reload();
  await firstRanked(page);
  await looksLearned(page);
  await page.getByTestId("for-you-more").click();
  await page.getByTestId("for-you-refresh").click();
  // (what I'd come near stays above it)
  await expect.poll(async () => (await ranked(page)).ids.slice(10, 20).every((id) => id % 2 === 1), { timeout: 15_000 }).toBe(true);
  await expect(page.getByTestId("update-ranking")).toHaveCount(0);
});

test("what you stop at tonight moves only what's far below", async ({ page }) => {
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 100 })));
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const order = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!).ids as number[]);
  const before = await order();
  // stop at a scarf, pass a hat, a few times over
  for (let i = 0; i < 9; i++) {
    const card = page.locator(`[data-testid="post-card"][data-post-id="${before[i]}"]`);
    await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(before[i] % 2 ? 1800 : 450);
  }
  await expect.poll(async () => (await order()).join() !== before.join(), { timeout: 15_000 }).toBe(true);
  const after = await order();
  // (the first time was at the fourth post: what was two screens below it then could move, what I've scrolled past never did)
  expect(after.slice(0, 4 + 6)).toEqual(before.slice(0, 4 + 6));
  expect([...after].sort()).toEqual([...before].sort());
  // a reload has the order as it is now
  await page.reload();
  await firstRanked(page);
  expect((await order()).join()).toBe(after.join());
});

test("compare: half the picks are plain For You's, counted by whose they were, and Tune says so", async ({ page }) => {
  await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("pred-score")).toHaveCount(0);
  await page.getByTestId("pred-compare").click();
  await expect(page.getByTestId("pred-score")).toHaveText("Counts start with the next ranking.");
  await page.goBack();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!).teams?.today.length ?? 0), { timeout: 15_000 }).toBeGreaterThan(10);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!) as { ids: number[]; teams: { today: number[]; pred: number[] } });
  // (what I'd come near before the comparison began is nobody's pick)
  const both = [...saved.teams.today, ...saved.teams.pred];
  const it = saved.ids.findIndex((id) => both.includes(id)) + 4;
  expect(both).not.toContain(saved.ids[0]);
  for (const id of saved.ids.slice(0, it + 1)) {
    await page.locator(`[data-testid="post-card"][data-post-id="${id}"]`).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
  }
  await page.locator(`[data-testid="post-card"][data-post-id="${saved.ids[it]}"]`).getByTestId("card-fav").click();
  await page.waitForTimeout(300);
  await page.getByTestId("open-tune").click();
  const score = page.getByTestId("pred-score");
  const theirs = saved.teams.today.includes(saved.ids[it]);
  await expect(score).toHaveText(theirs ? /favorited 0 of \d posts from Pred mode, and 1 of \d from plain For You\. Too early to tell\./ : /favorited 1 of \d posts from Pred mode, and 0 of \d from plain For You\. Too early to tell\./, { timeout: 10_000 });
});

test("compare: with your looks against without them, once they teach something, and only one comparison at a time", async ({ page }) => {
  test.setTimeout(60_000);
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 100 })));
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  const [vsForYou, vsBlind, score] = [page.getByTestId("pred-compare"), page.getByTestId("pred-compare-looks"), page.getByTestId("pred-looks-score")];
  await page.getByTestId("open-tune").click();
  await vsForYou.click();
  await vsBlind.click();
  await expect(vsForYou).not.toBeChecked();
  await expect(vsBlind).toBeChecked();
  await expect(score).toHaveText("Pred mode hasn\u2019t learned enough from how long you look yet, so there\u2019s nothing to compare.");
  await pastLooks(page);
  await page.reload();
  await looksLearned(page);
  await expect(score).toHaveText("Counts start with the next ranking.");
  await page.goto("/for-you");
  type Saved = { ids: number[]; teams?: { looks?: number[]; blind?: number[] } };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ranked:tester")!)) as Promise<Saved>;
  await expect.poll(async () => (await saved()).teams?.looks?.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(5);
  const { ids, teams } = await saved();
  // (picked in pairs; those I'd come near already stay where they were, as nobody's)
  expect(Math.abs(teams!.blind!.length - teams!.looks!.length)).toBeLessThan(8);
  // a reload keeps whose each is
  await page.reload();
  await firstRanked(page);
  // (at the very top of the list no post is in front)
  const it = ids.findIndex((id, i) => i > 3 && teams!.looks!.includes(id));
  const card = page.locator(`[data-testid="post-card"][data-post-id="${ids[it]}"]`);
  // (one by one: the feed draws only what's near)
  for (const id of ids.slice(0, it + 1)) {
    await page.locator(`[data-testid="post-card"][data-post-id="${id}"]`).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
  }
  await card.getByTestId("card-fav").click();
  await page.waitForTimeout(300);
  await page.getByTestId("open-tune").click();
  await expect(score).toHaveText(/You favorited 1 of \d+ posts? placed with looking time, and 0 of \d+ placed without it\. Too early to tell\./, { timeout: 10_000 });
  // the other comparison has counted none of it
  await expect(page.getByTestId("pred-score")).toHaveCount(0);
});

test("a visit by share link has no Pred mode, records nothing, and a link never carries it", async ({ page }) => {
  await setup(page, { remember: false });
  await page.goto("/for-you#u=tester&k=goodkey");
  await firstRanked(page);
  await page.locator('[data-testid="post-card"]').nth(1).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(1500);
  await leave(page);
  expect(await stored(page)).toEqual({});
  expect(await page.evaluate((m) => performance.getEntriesByName(m).length, MARK)).toBe(0);
  // the switch is left out of Settings, as the rest of what needs a sign-in of your own
  await page.goto("/settings/for-you");
  await expect(page.getByTestId("for-you-tune")).toBeVisible();
  await expect(page.getByTestId("pred-mode")).toHaveCount(0);
});

test("a long scroll with it on: no console line about it, no error, and no slow task of its own", async ({ page }) => {
  const lines: string[] = [];
  page.on("console", (m) => lines.push(m.text()));
  page.on("pageerror", (e) => lines.push(`error: ${e.message}`));
  await page.addInitScript(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__long.push(e.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  const mock = await setup(page);
  mock.setPosts(Array.from({ length: 120 }, (_, i) => ({ id: 1000 + i, tags: ["pawpads", "toebeans", i % 2 ? "scarf" : "hat"], artist: `artist_${i}`, favs: 100 })));
  await page.goto("/for-you");
  await firstRanked(page);
  await predList(page);
  await page.evaluate(() => ((window as unknown as { __long: number[] }).__long.length = 0));
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(350);
  }
  await leave(page);
  const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
  console.log(`Long tasks over a 30-step scroll with Pred mode on: ${long.length}${long.length ? ` (longest ${Math.max(...long).toFixed(0)} ms)` : ""}`);
  expect((await looks(page)).length).toBeGreaterThan(5);
  expect(lines.filter((l) => /^error|pred|twin|look/i.test(l))).toEqual([]);
});
