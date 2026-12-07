import type { Page } from "@playwright/test";
import { expect, IB_TEST_USER, ibSignedIn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Watch on an Inkbunny artist's page (owner-locked 2026-12-01, "Yes, lock it"; DESIGN.md "Watch on an Inkbunny
 * artist's page"): the wide Watch / Watching button, Undo, Unwatch asking first, the failures, and "Inkbunny
 * suggests" as artist cards. Made-up members against ib-mock; nothing leaves for a real host.
 */
const ARTIST = "Fox_Painter";
const ICON = (n: string) => `https://sf.ib.metapix.net/usericons/large/1/${n}.png`;
const subs = (): IbMockSub[] => [
  { id: 9000, artist: ARTIST },
  { id: 9001, artist: ARTIST },
  { id: 9100, artist: "Otter_Inks" },
  { id: 9101, artist: "Otter_Inks" },
  { id: 9102, artist: "Otter_Inks" },
  { id: 9103, artist: "Otter_Inks" },
];
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const watchCalls = (mock: IbMock) => mock.webCalls.filter((c) => c.path === "watch");

async function setup(page: Page, session: string | null = "sealed-session-1") {
  await mockE621(page, []);
  const mock = await mockInkbunny(page, subs());
  mock.users = [
    { id: "501", value: ARTIST },
    { id: "502", value: "Otter_Inks" },
    { id: "503", value: "Quiet_One" },
  ];
  mock.suggested = [
    { name: "Otter_Inks", icon: ICON("otter") },
    { name: "Quiet_One", icon: ICON("quiet") },
  ];
  await ibSignedIn(page, mock, IB_TEST_USER, session);
  return mock;
}
async function openArtist(page: Page, name = ARTIST) {
  await page.goto(`/ib-artist/${name}`);
  await expect(page.getByTestId("post-card").first()).toBeVisible();
}
const button = (page: Page) => page.getByTestId("ib-watch-button");

test("Watch: the button changes at once, the toast says so with Undo, and Inkbunny suggests opens as artist cards", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  await openArtist(page);
  await expect(button(page)).toHaveText("Watch");
  await expect(button(page)).toHaveAttribute("aria-pressed", "false");
  // the wide button replaces the small pill, and the line under the name no longer says who you watch
  await expect(page.getByTestId("ib-watch")).toHaveCount(0);
  await button(page).click();
  await expect(button(page)).toHaveText("Watching");
  await expect(button(page)).toHaveAttribute("aria-pressed", "true");
  await expect(toasts(page).first()).toContainText("Watching Fox Painter");
  await expect(toasts(page).first().getByRole("button", { name: "Undo" })).toBeVisible();
  await expect.poll(() => watchCalls(mock).length).toBe(1);
  expect(watchCalls(mock)[0].fields).toEqual({ session: "sealed-session-1", name: ARTIST, user_id: "501", mode: "add", suggest: "yes" });
  await expect(page.getByTestId("ib-artist-count")).not.toContainText("You watch them");

  const row = page.getByTestId("ib-suggests");
  await expect(row).toBeVisible();
  await expect(row.getByRole("heading", { name: "Inkbunny suggests" })).toBeVisible();
  const cards = row.getByTestId("ib-sugg-card");
  await expect(cards).toHaveCount(2);
  const otter = row.locator('[data-artist="Otter_Inks"]');
  // the card fills when it comes into view: three pictures and the count
  await expect(otter.getByTestId("ib-sugg-line")).toHaveText("4 submissions");
  await expect(otter.locator(".sugg-tile img")).toHaveCount(3);
  await expect(otter.locator(".post-avatar img")).toHaveAttribute("src", /\/img\/usericons\/large\/1\/otter\.png$/);
  // nothing of theirs to see: an empty collage in Well, "Inkbunny", and its Watch still there
  const quiet = row.locator('[data-artist="Quiet_One"]');
  await quiet.scrollIntoViewIfNeeded();
  await expect.poll(() => mock.calls.some((c) => c.script === "search" && c.fields.username === "Quiet_One")).toBe(true);
  await expect(quiet.getByTestId("ib-sugg-line")).toHaveText("Inkbunny");
  await expect(quiet.locator(".sugg-tile img")).toHaveCount(0);
  await expect(quiet.getByTestId("ib-watch-pill")).toHaveText("Watch");
  // Hide closes it
  await row.getByTestId("ib-suggests-hide").click();
  await expect(row).toHaveCount(0);
});

test("Undo unwatches without asking and closes the suggestions", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  await openArtist(page);
  await button(page).click();
  await expect(page.getByTestId("ib-suggests")).toBeVisible();
  await toasts(page).first().getByRole("button", { name: "Undo" }).click();
  await expect(button(page)).toHaveText("Watch");
  await expect(page.getByTestId("ib-suggests")).toHaveCount(0);
  await expect(page.getByTestId("sheet-ib-unwatch")).toHaveCount(0);
  await expect.poll(() => watchCalls(mock).length).toBe(2);
  expect(watchCalls(mock)[1].fields).toEqual({ session: "sealed-session-1", name: ARTIST, user_id: "501", mode: "remove" });
  expect(mock.watches).toEqual([]);
});

test("Undo before Inkbunny answers: the watch ends unwatched and the suggestions never open (review round 1)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.watchDelay = 800;
  await openArtist(page);
  await button(page).click();
  await toasts(page).first().getByRole("button", { name: "Undo" }).click();
  await expect(button(page)).toHaveText("Watch");
  await expect.poll(() => watchCalls(mock).length, { timeout: 5000 }).toBe(2);
  await page.waitForTimeout(1200);
  expect(watchCalls(mock).map((c) => c.fields.mode)).toEqual(["add", "remove"]);
  expect(mock.watches).toEqual([]);
  await expect(button(page)).toHaveText("Watch");
  await expect(page.getByTestId("ib-suggests")).toHaveCount(0);
});

test("Unwatch asks first; Close keeps the watch; Unwatch then Undo watches again without suggestions", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.watches = [{ id: "501", name: ARTIST }];
  await openArtist(page);
  await expect(button(page)).toHaveText("Watching");
  await button(page).click();
  const sheet = page.getByTestId("sheet-ib-unwatch");
  await expect(sheet).toContainText("Unwatch Fox Painter?");
  await expect(sheet).toContainText("Their new posts stop coming to Following. Notice settings you chose for them on Inkbunny are lost.");
  await sheet.getByTestId("sheet-close").click();
  await expect(sheet).toHaveCount(0);
  await expect(button(page)).toHaveText("Watching");
  expect(watchCalls(mock)).toHaveLength(0);

  await button(page).click();
  const lookups = () => mock.calls.filter((c) => c.script === "username_autosuggest").length;
  const before = lookups();
  await page.getByTestId("ib-unwatch").click();
  await expect(page.getByTestId("sheet-ib-unwatch")).toHaveCount(0);
  await expect(button(page)).toHaveText("Watch");
  await expect(toasts(page).first()).toContainText("Unwatched Fox Painter");
  await expect.poll(() => watchCalls(mock).length).toBe(1);
  // the id came from the watch list: no lookup by name
  expect(watchCalls(mock)[0].fields).toEqual({ session: "sealed-session-1", name: ARTIST, user_id: "501", mode: "remove" });
  expect(lookups()).toBe(before);
  await toasts(page).first().getByRole("button", { name: "Undo" }).click();
  await expect(button(page)).toHaveText("Watching");
  await expect.poll(() => watchCalls(mock).length).toBe(2);
  expect(watchCalls(mock)[1].fields).toEqual({ session: "sealed-session-1", name: ARTIST, user_id: "501", mode: "add" });
  await expect(page.getByTestId("ib-suggests")).toHaveCount(0);
});

test("when it fails the button goes back and the toast says why", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  await openArtist(page);
  const cases: [IbMock["watch"], string, string | null][] = [
    ["refused", "Couldn't watch Fox Painter", "Inkbunny didn't answer. Nothing was changed."],
    ["busy", "Inkbunny asked us to slow down", "Try again in a minute."],
  ];
  for (const [answer, title, sub] of cases) {
    mock.watch = answer;
    await button(page).click();
    await expect(toasts(page).first()).toContainText(title);
    if (sub) await expect(toasts(page).first()).toContainText(sub);
    await expect(button(page)).toHaveText("Watch");
    await expect(page.getByTestId("ib-suggests")).toHaveCount(0);
  }
  expect(mock.watches).toEqual([]);
});

test("a website session that ended: the toast offers Sign in, and the page goes back to the small pill", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.watch = "signed-out";
  await openArtist(page);
  await button(page).click();
  await expect(toasts(page).first()).toContainText("Sign in again to watch");
  await expect(toasts(page).first().getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByTestId("ib-watch")).toHaveAttribute("href", "https://inkbunny.net/Fox_Painter");
});

test("a robot check ends in Reading only: the small pill, no wide button", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.watch = "robot";
  await openArtist(page);
  await button(page).click();
  await expect(toasts(page).first()).toContainText("robot check");
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByTestId("ib-watch")).toBeVisible();
});

test("a card's Watch watches without asking for more suggestions; its name opens that artist in the app", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  await openArtist(page);
  await button(page).click();
  const otter = page.getByTestId("ib-suggests").locator('[data-artist="Otter_Inks"]');
  await otter.getByTestId("ib-watch-pill").click();
  await expect(otter.getByTestId("ib-watch-pill")).toHaveText("Watching");
  await expect.poll(() => watchCalls(mock).length).toBe(2);
  expect(watchCalls(mock)[1].fields).toEqual({ session: "sealed-session-1", name: "Otter_Inks", user_id: "502", mode: "add" });
  // a card's Watching asks first too
  await otter.getByTestId("ib-watch-pill").click();
  await expect(page.getByTestId("sheet-ib-unwatch")).toContainText("Unwatch Otter Inks?");
  await page.getByTestId("sheet-close").click();
  await otter.locator(".sugg-who").click();
  await expect(page).toHaveURL(/\/ib-artist\/Otter_Inks$/);
});

test("a card left mid-read (another screen opened over the page) is still waiting, not done with nothing, and fills on the way back", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  // Otter_Inks's card read (a preview: 6 a page) is held until released
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let asked = 0;
  await page.route("**/ib/api/search.php", async (route) => {
    const body = new URLSearchParams(route.request().postData() ?? "");
    if (body.get("username") === "Otter_Inks" && body.get("submissions_per_page") === "6" && asked++ === 0) await held;
    await route.fallback();
  });
  await openArtist(page);
  await button(page).click();
  const otter = page.locator('[data-testid="ib-sugg-card"][data-artist="Otter_Inks"]');
  await expect.poll(() => asked).toBe(1);
  await expect(otter.locator(".sugg-tile[data-pic-wait]")).toHaveCount(3);
  // another screen over the page: the card's read is dropped with its queue
  await page.locator('[data-artist="Quiet_One"] .sugg-who').click();
  await expect(page).toHaveURL(/\/ib-artist\/Quiet_One$/);
  await page.waitForTimeout(1000);
  // the card under it hasn't been read: still waiting (its wells), not "done" with no posts
  await expect(otter.locator(".sugg-tile[data-pic-wait]")).toHaveCount(3);
  release();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/ib-artist/${ARTIST}$`));
  await expect(otter.getByTestId("ib-sugg-line")).toHaveText("4 submissions");
  await expect(otter.locator(".sugg-tile img")).toHaveCount(3);
  expect(mock.calls.filter((c) => c.script === "search" && c.fields.username === "Otter_Inks").length).toBeGreaterThanOrEqual(1);
});

test("no suggestions: nothing opens", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.suggested = [];
  await openArtist(page);
  await button(page).click();
  await expect.poll(() => watchCalls(mock).length).toBe(1);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("ib-suggests")).toHaveCount(0);
});

test("on stInkBunny the dim behind a sheet is grey", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.watches = [{ id: "501", name: ARTIST }];
  await openArtist(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-site", "ib"));
  await button(page).click();
  await expect(page.locator(".sheet-dim")).toHaveCSS("background-color", "rgba(14, 16, 17, 0.6)");
});
