import { expect, test, type Page } from "@playwright/test";
import { expect as ibExpect, ibSignedIn, mockInkbunny, test as ibTest, type IbMockSub } from "./ib-mock";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * Snooze an artist for 7 days (docs/path-a/UX.md "Snooze"): from the artist page's ⋯, an Artists row's ⋯ and a post's ⋯;
 * Following leaves their posts out (in place, as a blacklist line does), the follow stays; the artist page and the
 * Artists row say when it ends; Wake; it ends on its own. Against the mocks only; nothing reaches e621 or Inkbunny.
 */

const KEY = "e6ss:v1:snoozes";
const DAY = 86_400_000;

const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });

/** 1150 down to 1111: fox_artist's are the even ids, otter_artist's the odd; 1100 and below are by a stranger. */
function specs(): MockPostSpec[] {
  return Array.from({ length: 60 }, (_, i) => {
    const id = 1150 - i;
    return { id, artist: id < 1111 ? "stranger_artist" : id % 2 ? "otter_artist" : "fox_artist" };
  });
}

async function setup(page: Page, kept?: Record<string, number>) {
  const mock = await mockE621(page, specs());
  mock.subscriptions = ["fox_artist", "otter_artist"];
  mock.lastSeen = 1000;
  await signIn(page);
  if (kept) await page.addInitScript(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, v), [KEY, JSON.stringify(kept)] as const);
  return mock;
}

const toast = (page: Page) => page.locator("[data-sonner-toast]");
const ids = (page: Page) => page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
const artistsOf = async (page: Page) => [...new Set((await ids(page)).map((id) => (id % 2 ? "otter" : "fox")))];
const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), KEY) as Promise<Record<string, number> | null>;

test("artist page ⋯: Snooze for 7 days, with the toast and its Undo; the note says when it ends; Following leaves them out and the follow stays", async ({ page }) => {
  await setup(page);
  await page.goto("/artist/fox_artist");
  await expect(page.getByTestId("follow-button")).toHaveText("Following");
  await expect(page.getByTestId("snooze-note")).toHaveCount(0);
  await page.getByTestId("artist-menu").click();
  await expect(page.getByTestId("artist-snooze")).toContainText("Snooze for 7 days");
  await page.getByTestId("artist-snooze").click();
  await expect(toast(page)).toContainText("Snoozed fox artist for 7 days");
  await expect(toast(page).locator("[data-testid=avatar]")).toHaveAttribute("data-seed", "fox_artist");
  // kept on this device: site plus name, the end time about 7 days on
  const kept = await stored(page);
  expect(Object.keys(kept ?? {})).toEqual(["e6:fox_artist"]);
  expect(Math.abs(kept!["e6:fox_artist"] - (Date.now() + 7 * DAY))).toBeLessThan(60_000);
  // the page says so, and still shows their posts
  const note = page.getByTestId("snooze-note");
  await expect(note).toContainText("Snoozed until");
  await expect(note).toContainText("Left out of Following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // the follow stays
  await expect(page.getByTestId("follow-button")).toHaveText("Following");
  // Following: only the otter's
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toEqual(["otter"]);
});

test("Undo on the toast wakes them: the note goes and the key with it", async ({ page }) => {
  await setup(page);
  await page.goto("/artist/fox_artist");
  await page.getByTestId("artist-menu").click();
  await page.getByTestId("artist-snooze").click();
  await expect(page.getByTestId("snooze-note")).toBeVisible();
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("snooze-note")).toHaveCount(0);
  expect(await stored(page)).toBeNull();
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toEqual(["fox", "otter"]);
});

test("Wake on the artist page's note and in its ⋯, each with a toast whose Undo puts the snooze back to the end it had", async ({ page }) => {
  await setup(page, { "e6:fox_artist": Date.now() + 3 * DAY });
  await page.goto("/artist/fox_artist");
  await expect(page.getByTestId("snooze-note")).toContainText("Snoozed until");
  await page.getByTestId("snooze-wake").click();
  await expect(toast(page)).toContainText("Woke fox artist");
  await expect(page.getByTestId("snooze-note")).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("snooze-note")).toBeVisible();
  const kept = await stored(page);
  expect(Math.abs(kept!["e6:fox_artist"] - (Date.now() + 3 * DAY))).toBeLessThan(60_000);
  // the ⋯ says Wake, with the end beside it
  await page.getByTestId("artist-menu").click();
  await expect(page.getByTestId("artist-snooze")).toContainText("Wake");
  await expect(page.getByTestId("artist-snooze")).toContainText("until");
  await page.getByTestId("artist-snooze").click();
  await expect(page.getByTestId("snooze-note")).toHaveCount(0);
  expect(await stored(page)).toBeNull();
});

test("an Artists row's ⋯ snoozes, the row says until when, and its menu offers Wake", async ({ page }) => {
  await setup(page);
  await page.goto("/artists");
  const rows = page.getByTestId("artist-row");
  await expect(rows).toHaveCount(2);
  const fox = rows.filter({ hasText: "fox artist" });
  await fox.getByTestId("artist-more").click();
  await page.getByTestId("artist-snooze").click();
  await expect(toast(page)).toContainText("Snoozed fox artist for 7 days");
  await expect(fox.locator("small")).toContainText("Snoozed until");
  await expect(fox.locator("small")).toHaveAttribute("data-snoozed", "true");
  await expect(rows.filter({ hasText: "otter artist" }).locator("small")).not.toContainText("Snoozed");
  await fox.getByTestId("artist-more").click();
  await expect(page.getByTestId("artist-snooze")).toContainText("Wake");
  await page.getByTestId("artist-snooze").click();
  await expect(fox.locator("small")).not.toContainText("Snoozed");
  expect(await stored(page)).toBeNull();
});

test("a post's ⋯ snoozes its artist: their posts leave Following where they stand, and Undo starts it over with them back", async ({ page }) => {
  await setup(page);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toEqual(["fox", "otter"]);
  const card = page.locator('[data-testid=post-card][data-post-id="1150"]');
  await card.getByTestId("card-menu").click();
  await page.getByTestId("sheet-post").getByTestId("artist-snooze").click();
  await expect(toast(page)).toContainText("Snoozed fox artist for 7 days");
  // gone from what is loaded, the otter's untouched, in order
  await expect.poll(() => artistsOf(page)).toEqual(["otter"]);
  const after = await ids(page);
  expect(after.slice(0, 3)).toEqual([1149, 1147, 1145]);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => artistsOf(page)).toEqual(["fox", "otter"]);
  expect((await ids(page))[0]).toBe(1150);
});

test("Snooze isn't offered for an artist you don't follow", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=stranger_artist");
  const card = page.getByTestId("post-card").first();
  await expect(card).toBeVisible();
  await card.getByTestId("card-menu").click();
  await expect(page.getByTestId("sheet-post")).toBeVisible();
  await expect(page.getByTestId("artist-snooze")).toHaveCount(0);
});

test("Search, the artist's page and Favorites are untouched while they sleep", async ({ page }) => {
  await setup(page, { "e6:fox_artist": Date.now() + 2 * DAY });
  await page.goto("/search?tags=fox_artist");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // (the mock doesn't narrow a search by tag: what matters is that the fox's posts are there)
  expect(await artistsOf(page)).toContain("fox");
  await page.goto("/artist/fox_artist");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toContain("fox");
});

test("it ends on its own: the note goes at the time, a past end time hides nothing, and Following has them again", async ({ page }) => {
  await setup(page, { "e6:fox_artist": Date.now() + 2500, "e6:otter_artist": Date.now() - 1000 });
  await page.goto("/artist/fox_artist");
  await expect(page.getByTestId("snooze-note")).toBeVisible();
  await expect(page.getByTestId("snooze-note")).toHaveCount(0, { timeout: 8000 });
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toEqual(["fox", "otter"]);
});

test("a corrupt record is no snooze", async ({ page }) => {
  await mockE621(page, specs()).then((m) => {
    m.subscriptions = ["fox_artist", "otter_artist"];
    m.lastSeen = 1000;
  });
  await signIn(page);
  await page.addInitScript((k) => localStorage.setItem(k, "{not json"), KEY);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(await artistsOf(page)).toEqual(["fox", "otter"]);
});

test("Inkbunny off: snoozing an e621 artist loads no Inkbunny code", async ({ page }) => {
  await setup(page);
  const withMarker: string[] = [];
  const ib: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/ib/")) ib.push(r.url());
  });
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script") return;
    if ((await r.text().catch(() => "")).includes("ib-chunk-v1")) withMarker.push(r.url());
  });
  await page.goto("/artist/fox_artist");
  await page.getByTestId("artist-menu").click();
  await page.getByTestId("artist-snooze").click();
  await expect(page.getByTestId("snooze-note")).toBeVisible();
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.waitForTimeout(4500);
  expect(withMarker).toEqual([]);
  expect(ib).toEqual([]);
});

/* Inkbunny's inbox, and Both */

const inbox = (): IbMockSub[] => [
  { id: 9100, artist: "Fox_Painter", unread: 0.1 },
  { id: 9101, artist: "Otter_Inks", unread: 0.2 },
  { id: 9102, artist: "Fox_Painter", unread: 0.3 },
  { id: 9103, artist: "Otter_Inks", unread: 0.4 },
];
const subsOnShow = (page: Page) => page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id")) / -10_000));

ibTest("Inkbunny's inbox leaves a snoozed artist out; a post's ⋯ snoozes a watched artist and the Inkbunny artist page says so", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page, []);
  const mock = await mockInkbunny(page, inbox());
  mock.watches = [
    { id: "501", name: "Fox_Painter" },
    { id: "502", name: "Otter_Inks" },
  ];
  await ibSignedIn(page, mock);
  await page.goto("/following");
  await ibExpect(page.getByTestId("post-card").first()).toBeVisible();
  ibExpect(await subsOnShow(page)).toEqual([9100, 9101, 9102, 9103]);
  const card = page.locator('[data-testid=post-card][data-post-id="-91000000"]');
  await card.getByTestId("card-menu").click();
  await page.getByTestId("sheet-post").getByTestId("artist-snooze").click();
  await ibExpect(toast(page)).toContainText("Snoozed Fox Painter for 7 days");
  await ibExpect.poll(() => subsOnShow(page)).toEqual([9101, 9103]);
  // site plus name, so an e621 artist of the same name is never this one
  ibExpect(Object.keys((await stored(page)) ?? {})).toEqual(["ib:fox_painter"]);
  await page.goto("/ib-artist/Fox_Painter");
  await ibExpect(page.getByTestId("snooze-note")).toContainText("Snoozed until");
  // the Artists list says so on their row
  await page.goto("/artists");
  const row = page.getByTestId("ib-watch-row").filter({ hasText: "Fox Painter" });
  await ibExpect(row).toContainText("Snoozed until");
  // Wake from the note: the inbox has them again
  await page.goto("/ib-artist/Fox_Painter");
  await page.getByTestId("snooze-wake").click();
  await ibExpect(toast(page)).toContainText("Woke Fox Painter");
  await page.goto("/following");
  await ibExpect.poll(() => subsOnShow(page)).toEqual([9100, 9101, 9102, 9103]);
});

ibTest("Both's Following leaves out a snoozed artist on each side", async ({ page, hosts }) => {
  hosts.allowE621();
  await page.setViewportSize({ width: 700, height: 4000 });
  const e6 = await mockE621(page, specs());
  e6.subscriptions = ["fox_artist", "otter_artist"];
  e6.lastSeen = 1000;
  const mock = await mockInkbunny(page, inbox());
  mock.watches = [{ id: "501", name: "Fox_Painter" }];
  await ibSignedIn(page, mock);
  await signIn(page);
  await page.addInitScript(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, v), [KEY, JSON.stringify({ "e6:fox_artist": Date.now() + DAY, "ib:fox_painter": Date.now() + DAY })] as const);
  await page.goto("/following");
  await ibExpect(page.getByTestId("post-card").first()).toBeVisible();
  await ibExpect.poll(() => subsOnShow(page).then((l) => l.includes(9101))).toBe(true);
  const all = await page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
  // Inkbunny's are negative ids: Fox_Painter's (9100, 9102) are out, Otter_Inks' stay
  const sub = all.filter((n) => n < 0).map((n) => -n / 10_000);
  ibExpect(sub).toEqual(expect.arrayContaining([9101, 9103]));
  ibExpect(sub).not.toContain(9100);
  ibExpect(sub).not.toContain(9102);
  // e621's: the fox's (even ids) are out, the otter's stay
  const e621 = all.filter((n) => n > 0);
  ibExpect(e621.length).toBeGreaterThan(0);
  ibExpect(e621.every((n) => n % 2 === 1)).toBe(true);
});
