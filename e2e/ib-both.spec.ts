import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type E621Mock, type MockPostSpec } from "./mock";

/**
 * Both (S4a; docs/inkbunny/UX.md §8, §10, §16; PLAN P8, P9; O8.1, O8.2, O9.1 to O9.3): the three-way chip, Favorites
 * on Both merged by upload date, a cross-post shown once, one site failing as a row. Against the mocks; `test` is
 * ib-mock's, which fails on a stray host. The e621 side is asked, so each test says so.
 */

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const H = (n: number) => n.toString(16).padStart(32, "0");

/** e621 favorites, newest uploaded first; Inkbunny favorites, ditto. One cross-post: e621 5002 is Inkbunny 9002. */
const e6Favs = (): MockPostSpec[] => [
  { id: 5001, created_at: ago(0.5), artist: "e6_artist" },
  { id: 5002, created_at: ago(2), md5: H(9002), artist: "e6_artist" },
  { id: 5003, created_at: ago(4), artist: "e6_artist" },
];
const ibSubs = (): IbMockSub[] => [
  { id: 9001, artist: "Fox_Painter", ageDays: 1 },
  { id: 9002, artist: "Fox_Painter", ageDays: 2.1, md5: [H(9002)] },
  { id: 9003, artist: "Fox_Painter", ageDays: 3 },
  { id: 9004, artist: "Fox_Painter", ageDays: 5, pages: 2, md5: [H(9004), H(9005)] },
];

/** A tall window, so the feed's windowing leaves every card in the page (it only draws what is in view) */
test.use({ viewport: { width: 700, height: 4000 } });

async function setup(page: Page, o: { ib?: IbMockSub[]; e6?: MockPostSpec[]; ibSignedOut?: boolean } = {}): Promise<{ e6: E621Mock; ib: IbMock }> {
  const e6 = await mockE621(page, o.e6 ?? e6Favs());
  e6.favSearch = (o.e6 ?? e6Favs()).map(mockPost);
  const ib = await mockInkbunny(page, o.ib ?? ibSubs());
  ib.favorites["4242"] = (o.ib ?? ibSubs()).map((s) => s.id);
  if (o.ibSignedOut) await ibOn(page);
  else await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return { e6, ib };
}

const shown = (page: Page) =>
  page.getByTestId("post-card").evaluateAll((els) =>
    els.map((e) => {
      const id = Number(e.getAttribute("data-post-id"));
      return id < 0 ? `ib${Math.floor(-id / 10_000)}` : `e${id}`;
    }),
  );
const chip = (page: Page) => page.getByTestId("favorites-site");

test("both signed in: the chip offers e621 · Inkbunny · Both, Both by default (UX §16)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/favorites");
  await expect(chip(page).getByRole("radio")).toHaveText(["e621", "Inkbunny", "Both"]);
  await expect(chip(page).getByRole("radio", { name: "Both" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
});

test("Favorites on Both: both sites' favorites in one list, newest uploaded first, a cross-post once (O8.1, O9.1)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { ib } = await setup(page);
  await page.goto("/favorites");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // by upload date: e5001 (0.5 d), i9001 (1 d), e5002 (2 d; its Inkbunny copy i9002 is the same file and is dropped), i9003 (3 d), e5003 (4 d), i9004 (5 d, two pages: kept)
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9003", "e5003", "ib9004"]);
  // Inkbunny was asked for them by upload date, not the order they were favorited
  // (a first paint before e621's sign-in is checked may ask for the Inkbunny-only list; Both's own asks by upload date)
  expect(ib.calls.some((c) => c.script === "search" && c.fields.favs_user_id && c.fields.orderby === "create_datetime")).toBe(true);
  // the order chip says how the list is ordered
  await expect(page.getByTestId("chip-order-fixed")).toHaveText("Newest uploads");
});

test("a chip tap switches the site and is kept for Favorites (UX §10)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/favorites");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await chip(page).getByRole("radio", { name: "Inkbunny" }).click();
  await expect.poll(() => shown(page)).toEqual(["ib9001", "ib9002", "ib9003", "ib9004"]);
  await chip(page).getByRole("radio", { name: "e621" }).click();
  await expect.poll(() => shown(page)).toEqual(["e5001", "e5002", "e5003"]);
  await chip(page).getByRole("radio", { name: "Both" }).click();
  await page.reload();
  await expect(chip(page).getByRole("radio", { name: "Both" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => shown(page)).toHaveLength(6);
});

test("only Inkbunny signed in (or a guest): the chip has no Both (UX §16)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ibSignedOut: true });
  await page.goto("/favorites");
  await expect(chip(page).getByRole("radio")).toHaveText(["e621", "Inkbunny"]);
});

test("Inkbunny can't be reached: e621's favorites show with one row, and Retry starts the feed over (O8.2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { ib } = await setup(page);
  ib.override = (script) => (script === "search" ? { status: 502, body: undefined } : null);
  await page.goto("/favorites");
  await expect.poll(() => shown(page)).toEqual(["e5001", "e5002", "e5003"]);
  const row = page.getByTestId("both-row");
  await expect(row).toContainText("Inkbunny posts are missing");
  // nothing slots into the list: Retry is a new feed
  ib.override = null;
  await page.getByTestId("both-retry").click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9003", "e5003", "ib9004"]);
});

test("e621 can't be reached: Inkbunny's favorites show with an e621 row (O8.2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  e6.searchFails = (tags) => tags.includes("fav:");
  await page.goto("/favorites");
  await expect.poll(() => shown(page)).toEqual(["ib9001", "ib9002", "ib9003", "ib9004"]);
  await expect(page.getByTestId("both-row-e6")).toContainText("e621 posts are missing");
});
