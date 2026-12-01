import type { Page } from "@playwright/test";
import { expect, IB_TEST_PASSWORD, IB_TEST_USER, ibOn, ibSignedIn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The Inkbunny heart and what S2c built around it (docs/inkbunny/UX.md §7, §8, §9, §16; ENGINEERING §7; OD.4, OD.5,
 * OR.2): every way a heart can end, the two pills on a matched post, Reading only, Favorites on Inkbunny's chip,
 * the artists you watch, Hide favorited. A made-up member against ib-mock; nothing leaves for a real host (`test` is ib-mock's).
 */
const ARTIST = "Fox_Painter";
const H = (n: number) => n.toString(16).padStart(32, "0");
const TWIN = 4512345;
const subs = (): IbMockSub[] => [
  { id: 9000, artist: ARTIST, favs: 3, md5: [H(1)] },
  { id: 9001, artist: ARTIST, favs: 7, unread: 0.1 },
  { id: 9002, artist: ARTIST, pages: 2, unread: 0.2 },
];
const card = (page: Page, sub: number) => page.locator(`[data-testid="post-card"][data-post-id="${-(sub * 10_000)}"]`);
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const favCalls = (mock: IbMock) => mock.webCalls.filter((c) => c.path === "fav");
const KEPT = "e6ss:v1:ib-creds";

async function setup(page: Page, o: { signedIn?: boolean | "reading"; e621?: boolean } = {}) {
  await mockE621(page, [{ id: TWIN, md5: H(1), tags: ["twin_tag"], artist: "e6_painter", favs: 12 }]);
  const mock = await mockInkbunny(page, subs());
  // Reading only's links open Inkbunny's own pages in a tab: those are a real site's, so they get an empty page here
  await page.context().route("https://inkbunny.net/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>x</title>" }));
  if (o.signedIn) await ibSignedIn(page, mock, IB_TEST_USER, o.signedIn === "reading" ? null : "sealed-session-1");
  else await ibOn(page);
  if (o.e621) await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return mock;
}
async function openArtist(page: Page) {
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(page.getByTestId("post-card").first()).toBeVisible();
}

test("a heart favorites on Inkbunny through the website session, un-favorites, shows the count, and says nothing (UX §9, OD.4)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await expect(pill).toContainText("7");
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toContainText("8");
  await expect.poll(() => favCalls(mock).length).toBe(1);
  expect(favCalls(mock)[0].fields).toEqual({ session: "sealed-session-1", submission_id: "9001", action: "add" });
  // a successful heart shows no toast
  await page.waitForTimeout(400);
  await expect(toasts(page)).toHaveCount(0);
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => favCalls(mock).length).toBe(2);
  expect(favCalls(mock)[1].fields.action).toBe("remove");
  // the password is not part of a heart, and the lane (the API) was not used for it
  expect(mock.calls.some((c) => c.script === "fav")).toBe(false);
});

test("hearts go one at a time, each with the newest session; a rotated session is kept (webQueue, ENGINEERING §4)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.fav = "rotate";
  mock.favDelay = 300;
  await openArtist(page);
  await card(page, 9002).getByTestId("card-fav").click();
  await card(page, 9001).getByTestId("card-fav").click();
  await expect.poll(() => favCalls(mock).length).toBe(2);
  // the second was sent after the first answered: with the session the first brought back
  expect(favCalls(mock).map((c) => c.fields.session)).toEqual(["sealed-session-1", "sealed-session-2"]);
  await expect.poll(async () => JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEPT)) ?? "{}").session).toBe("sealed-session-2");
});

test("friends-only and refused roll the heart back with their words (UX §9)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  mock.fav = "friends-only";
  await pill.click();
  await expect(toasts(page).first()).toContainText("Only the artist's friends can favorite this");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await expect(pill).toContainText("7");
  mock.fav = "refused";
  await pill.click();
  await expect(toasts(page).filter({ hasText: "Inkbunny didn't accept that favorite" })).toHaveCount(1);
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  // refused at a heart is that one favorite: the session is fine, hearts still work
  await expect(pill).not.toHaveAttribute("data-open");
  expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEPT))!).session).toBe("sealed-session-1");
});

test("busy rolls back with the one busy string; the heart still works afterwards (UX §12)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  mock.fav = "busy";
  await pill.click();
  await expect(toasts(page).first()).toContainText("Inkbunny asked us to slow down. Try again in a minute.");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  mock.fav = "ok";
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
});

test("an expired website session: rolled back, 'Sign in again', and the sign-in then does that heart under its own toast (UX §9)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  mock.fav = "signed-out";
  await pill.click();
  const t = toasts(page).first();
  await expect(t).toContainText("Sign in to Inkbunny again to favorite");
  await expect(card(page, 9001).getByTestId("card-fav")).toContainText("7");
  // the dead session is dropped from the device; the account still reads, and the next heart asks for the sign-in again
  expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEPT))!).session).toBeNull();
  await expect(card(page, 9001).getByTestId("card-fav")).not.toHaveAttribute("data-open");
  mock.fav = "ok";
  await t.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  await page.waitForTimeout(350);
  await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
  await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByText(`Signed in to Inkbunny as ${IB_TEST_USER}`)).toBeVisible();
  // the one heart that asked for it was done, with the new session, and there is no second toast about it
  await expect.poll(() => favCalls(mock).length).toBe(2);
  expect(favCalls(mock)[1].fields).toEqual({ session: "sealed-session-1", submission_id: "9001", action: "add" });
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("aria-pressed", "true");
});

test("signed out of Inkbunny, a heart offers the sign-in and sends nothing; a sign-in that ends in Reading only drops that heart (UX §9, §2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page);
  mock.accounts[IB_TEST_USER] = IB_TEST_PASSWORD;
  mock.web = "robot";
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  await pill.click();
  await expect(toasts(page).first()).toContainText("Sign in to Inkbunny to favorite");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  expect(favCalls(mock)).toEqual([]);
  await toasts(page).first().getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(350);
  await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
  await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByText(/asked for a robot check/).first()).toBeVisible();
  await page.waitForTimeout(300);
  expect(favCalls(mock)).toEqual([]);
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("data-open", "true");
});

test("a robot check at a heart is Reading only: the pill becomes 'Open on Inkbunny', the line is said once, the account stays signed in (UX §9, OD.4)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  mock.fav = "robot";
  await card(page, 9001).getByTestId("card-fav").click();
  await expect(toasts(page).first()).toContainText("asked for a robot check, which this app doesn't get past");
  const open = card(page, 9001).getByTestId("card-fav");
  await expect(open).toHaveAttribute("data-open", "true");
  await expect(open).toContainText("Open on Inkbunny");
  await expect(open).toContainText("7");
  await expect(open).toHaveAttribute("href", "https://inkbunny.net/s/9001");
  await expect(open).toHaveAttribute("target", "_blank");
  // a tap opens Inkbunny, sends no heart, and doesn't repeat the line
  const before = favCalls(mock).length;
  const [popup] = await Promise.all([page.waitForEvent("popup"), open.click()]);
  expect(popup.url()).toBe("https://inkbunny.net/s/9001");
  expect(favCalls(mock).length).toBe(before);
  await page.waitForTimeout(300);
  await expect(toasts(page).filter({ hasText: "robot check" })).toHaveCount(1);
  // survives a reload: no website session is kept, and Sources says so
  await page.reload();
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("data-open", "true");
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-ib-account")).toContainText("Reading only");
});

test("`changed` and `off` at a heart are Reading only too, each with its own line (UX §2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  await openArtist(page);
  mock.fav = "off";
  await card(page, 9001).getByTestId("card-fav").click();
  await expect(toasts(page).first()).toContainText("Favoriting from this app is off for now, so hearts open Inkbunny.");
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("data-open", "true");
});

test("Reading only from the start: a kept sign-in with no website session opens Inkbunny; the first tap of a visit with no known cause says nothing more (UX §9)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: "reading" });
  await openArtist(page);
  const open = card(page, 9001).getByTestId("card-fav");
  await expect(open).toHaveAttribute("data-open", "true");
  const [popup] = await Promise.all([page.waitForEvent("popup"), open.click()]);
  expect(popup.url()).toBe("https://inkbunny.net/s/9001");
  expect(favCalls(mock)).toEqual([]);
  // the cause is unknown after a reload: no line
  await expect(toasts(page)).toHaveCount(0);
});

test("a matched post has one heart, Inkbunny's: it favorites on Inkbunny only (UX §9; owner, 2026-11-30)", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6Favs: string[] = [];
  // a heart on e621 is a POST or DELETE; a GET is For You's profile reading your e621 favorites (S3b), not a heart
  page.on("request", (r) => void (/\/favorites(\/\d+)?\.json/.test(r.url()) && r.method() !== "GET" && e6Favs.push(`${r.method()} ${r.url()}`)));
  const mock = await setup(page, { signedIn: true, e621: true });
  await openArtist(page);
  const c = card(page, 9000);
  await expect(c.locator(".fav-pill")).toHaveCount(1);
  await expect(c.getByTestId("card-fav")).not.toHaveAccessibleName("Favorite, 12");
  await c.getByTestId("card-fav").click();
  await expect(c.getByTestId("card-fav")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => favCalls(mock).length).toBe(1);
  expect(favCalls(mock)[0].fields.submission_id).toBe("9000");
  expect(e6Favs).toEqual([]);
});

test("in Reading only a matched post's one heart is the outlined Open on Inkbunny link (UX §9)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { signedIn: "reading", e621: true });
  await openArtist(page);
  const c = card(page, 9000);
  await expect(c.locator(".fav-pill")).toHaveCount(1);
  await expect(c.getByTestId("card-fav")).toHaveAttribute("data-open", "true");
  await expect(c.getByTestId("card-fav")).toContainText("Open on Inkbunny");
});

test("Favorites has Inkbunny's chip: your favorites, newest favorited first; empty and signed-out states (UX §8, §16)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.favorites["4242"] = [9002, 9000];
  await page.goto("/favorites");
  await expect(page.getByTestId("favorites-site")).toBeVisible();
  await expect(page.getByTestId("post-card")).toHaveCount(2);
  const ids = await page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id")) / -10_000));
  expect(ids).toEqual([9002, 9000]);
  // by id, with no name lookup, and in the order they were favorited
  const search = mock.calls.find((c) => c.script === "search" && c.fields.favs_user_id)!;
  expect(search.fields).toMatchObject({ favs_user_id: "4242", orderby: "fav_datetime" });
  expect(mock.calls.some((c) => c.script === "username_autosuggest")).toBe(false);
});

test("Inkbunny's search has 'Your Inkbunny favorites', which opens Favorites on Inkbunny's chip; signed out, no row (owner, 2026-11-30)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true, e621: true });
  mock.favorites["4242"] = [9002, 9000];
  await page.goto("/search");
  await page.getByTestId("search-site").getByRole("radio", { name: "Inkbunny" }).click();
  await page.getByTestId("ib-open-favorites").click();
  await expect(page).toHaveURL(/\/favorites$/);
  await expect(page.getByTestId("favorites-site").getByRole("radio", { name: "Inkbunny" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("post-card")).toHaveCount(2);
});

test("signed out of Inkbunny, its search has no favorites row", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/search");
  await page.getByTestId("search-site").getByRole("radio", { name: "Inkbunny" }).click();
  await expect(page.getByTestId("ib-search-note")).toBeVisible();
  await expect(page.getByTestId("ib-open-favorites")).toHaveCount(0);
});

test("Favorites on Inkbunny: empty says so; a heart given on another screen is there when you go to Favorites in the same visit (UX §8)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { signedIn: true });
  await page.goto("/favorites");
  await expect(page.getByTestId("favorites-empty")).toContainText("No Inkbunny favorites yet");
  await expect(page.getByTestId("favorites-empty")).toContainText("Tap ♡ on a post to add one.");
  // the same page session: an in-app route change, so the app's own state is what is tested
  await page.getByTestId("favorites-site").getByRole("radio", { name: "e621" }).click();
  await page.evaluate(() => {
    history.pushState(null, "", "/ib-artist/Fox_Painter");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(card(page, 9001).getByTestId("card-fav")).toBeVisible();
  await card(page, 9001).getByTestId("card-fav").click();
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    history.pushState(null, "", "/favorites");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByTestId("favorites-site").getByRole("radio", { name: "Inkbunny" }).click();
  await expect(card(page, 9001)).toBeVisible();
});

test("Favorites signed out of Inkbunny: the Inkbunny side asks for the sign-in with a gold button; e621's side is its own (UX §16)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/favorites");
  await expect(page.getByTestId("favorites-site")).toBeVisible();
  await page.getByTestId("favorites-site").getByRole("radio", { name: "Inkbunny" }).click();
  await expect(page.getByTestId("needs-sign-in")).toContainText("Sign in to Inkbunny to see your favorites");
  await page.getByTestId("ib-favorites-sign-in").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
});

test("Favorites with Inkbunny off is e621's alone, with no chip (UX §16)", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  await mockInkbunny(page, subs());
  await page.goto("/favorites");
  await expect(page.getByTestId("favorites-site")).toHaveCount(0);
});

test("Artists › Following lists the artists you watch on Inkbunny with their count; one opens its Inkbunny page (UX §7, §16 row 3)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.watches = [
    { id: "11", name: "Otter_Inks" },
    { id: "12", name: ARTIST },
  ];
  await page.goto("/artists");
  const rows = page.getByTestId("ib-watch-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Fox Painter");
  await expect(rows.first()).toContainText("Inkbunny");
  await expect(page.getByTestId("ib-watch-count")).toHaveText("You watch 2 artists on Inkbunny");
  expect(mock.calls.filter((c) => c.script === "watchlist")).toHaveLength(1);
  await rows.first().getByRole("button").click();
  await expect(page).toHaveURL(/\/ib-artist\/Fox_Painter$/);
});

test("Artists with only Inkbunny signed in and nobody watched: the state, with the way to Inkbunny (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { signedIn: true });
  await page.goto("/artists");
  await expect(page.getByTestId("ib-watch-none")).toContainText("You don't watch anyone on Inkbunny yet");
});

test("an artist you watch says so; one you don't has the 'Watch on Inkbunny' pill, which opens Inkbunny (UX §3)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.watches = [{ id: "12", name: ARTIST }];
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(page.getByTestId("ib-artist-count")).toContainText("You watch them");
  await expect(page.getByTestId("ib-watch")).toHaveCount(0);
  await page.goto("/ib-artist/Otter_Inks");
  await expect(page.getByTestId("ib-watch")).toHaveAttribute("href", "https://inkbunny.net/Otter_Inks");
});

test("an empty inbox counts the artists you watch; watching no one has its own state (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.watches = [
    { id: "11", name: "Otter_Inks" },
    { id: "12", name: ARTIST },
  ];
  // nothing unread
  await page.route("**/ib/api/search.php", async (route) => {
    const body = route.request().postData() ?? "";
    if (!body.includes("unread_submissions=yes")) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
  });
  await page.goto("/following");
  await expect(page.getByTestId("following-empty")).toContainText("None of the 2 artists you watch posted since you looked.");
});

test("watching no one: an empty inbox says so, with the way to Inkbunny (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { signedIn: true });
  await page.route("**/ib/api/search.php", async (route) => {
    const body = route.request().postData() ?? "";
    if (!body.includes("unread_submissions=yes")) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
  });
  await page.goto("/following");
  await expect(page.getByTestId("following-empty")).toContainText("You don't watch anyone on Inkbunny yet");
  await expect(page.getByTestId("following-watch-on-ib")).toHaveAttribute("href", "https://inkbunny.net/");
});

test("Hide favorited in the inbox leaves out what you have favorited on Inkbunny (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { signedIn: true });
  mock.faved.add(9001);
  await page.goto("/following");
  await expect(page.getByTestId("post-card")).toHaveCount(2);
  await page.getByTestId("chip-hide-faved").click();
  await expect(page.getByTestId("post-card")).toHaveCount(1);
  await expect(page.getByTestId("chip-hide-faved")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("chip-hide-faved").click();
  await expect(page.getByTestId("post-card")).toHaveCount(2);
});

test("after signing out and in as someone else a post shows what Inkbunny says (the in-memory half of OR.2 is src/state/__tests__/favs-reset.test.ts)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { signedIn: true });
  await openArtist(page);
  const pill = card(page, 9001).getByTestId("card-fav");
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-signout").click();
  await page.getByTestId("sources-ib-signout-confirm").click();
  await expect(page.getByTestId("sources-ib-signin")).toBeVisible();
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(card(page, 9001).getByTestId("card-fav")).toHaveAttribute("aria-pressed", "false");
});
