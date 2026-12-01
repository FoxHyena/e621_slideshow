import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, pickSite, test, type IbMock, type IbMockSub } from "./ib-mock";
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
const sw = (page: Page) => page.getByTestId("site-switch");

test("both signed in: the switch offers eLicks21 · stInkBunny · Both, Both by default (UX §16, §18)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/favorites");
  await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  await sw(page).click();
  await expect(page.getByTestId("site-menu").getByRole("menuitemradio")).toHaveText([/eLicks21/, /stInkBunny/, /Both/]);
  await expect(page.getByTestId("site-both")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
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

test("a switch pick changes the site, and it is kept across a reload (UX §10, §18)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/favorites");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await pickSite(page, "ib");
  await expect.poll(() => shown(page)).toEqual(["ib9001", "ib9002", "ib9003", "ib9004"]);
  await pickSite(page, "e6");
  await expect.poll(() => shown(page)).toEqual(["e5001", "e5002", "e5003"]);
  await pickSite(page, "both");
  await page.reload();
  await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  await expect.poll(() => shown(page)).toHaveLength(6);
});

test("Both with one side signed in shows that side (UX §16): e621 alone while Inkbunny is a guest", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ibSignedOut: true });
  await page.goto("/favorites");
  // no pick yet: eLicks21 (§16 row 5); Both is a pick that still gives e621's list
  await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
  await pickSite(page, "both");
  await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  await expect.poll(() => shown(page)).toEqual(["e5001", "e5002", "e5003"]);
  await expect(page.getByTestId("both-row")).toHaveCount(0);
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

// ---- Following on Both (S4b; UX §7, §10; P8; O8.2) ------------------------------------------------------------------

/** e621 follows fox_artist: 2003 (7 h) and 2002 (2 d) are above its marker (2001), 2001 (4 d) is below. Inkbunny's inbox: 9100 (2.4 h), 9101 (1 d) New, 9102 (10 d) older. */
async function followingSetup(page: Page, o: { ib?: IbMockSub[]; e6?: MockPostSpec[] } = {}) {
  const e6Specs = o.e6 ?? [
    { id: 2003, created_at: ago(0.3), artist: "fox_artist", tags: ["solo"] },
    { id: 2002, created_at: ago(2), artist: "fox_artist", tags: ["solo"] },
    { id: 2001, created_at: ago(4), artist: "fox_artist", tags: ["solo"] },
  ];
  const e6 = await mockE621(page, e6Specs);
  e6.subscriptions = ["fox_artist"];
  e6.lastSeen = 2001;
  const subs = o.ib ?? [
    { id: 9100, artist: "Fox_Painter", unread: 0.1 },
    { id: 9101, artist: "Fox_Painter", unread: 1 },
    { id: 9102, artist: "Fox_Painter", unread: 10, ageDays: 10 },
  ];
  const ib = await mockInkbunny(page, subs);
  await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return { e6, ib };
}
/** Inkbunny's first page may miss the 1.5 s first paint (a cold dev server): then it waits behind the new-posts pill, which this takes (UX §10). */
async function inkbunnyIn(page: Page) {
  const pill = page.getByTestId("new-posts-pill");
  await expect.poll(async () => ((await shown(page)).some((s) => s.startsWith("ib")) ? "in" : (await pill.count()) ? "pill" : "wait"), { timeout: 15_000 }).not.toBe("wait");
  if (await pill.count()) await pill.click();
}
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
/**
 * Inkbunny's inbox takes more than one request on its 1 req/s lane, so it sits right at the 1.5 s first paint and may come
 * late (behind the pill), while e621's posts are marked seen alone. Tests about the merged order hold e621's posts back
 * 2.5 s (the first page only): with nothing else to show, the merge waits for Inkbunny (the "never an empty feed" rule), so both are in the first paint.
 */
async function e621Slow(page: Page) {
  let first = true;
  await page.route("https://e621.net/posts.json**", async (r) => {
    // only the first page: marking seen reads posts too
    if (first) {
      first = false;
      await new Promise((res) => setTimeout(res, 2500));
    }
    await r.fallback();
  });
}

test("Following on Both: New posts of both sites on top in time order, one divider, the rest below (P8, UX §10)", async ({ page, hosts }) => {
  hosts.allowE621();
  await followingSetup(page);
  await e621Slow(page);
  await page.goto("/following");
  await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  // New: ib9100 (2.4 h), e2003 (7 h), ib9101 (1 d), e2002 (2 d); then the divider; then e2001 (4 d), ib9102 (10 d)
  await expect.poll(() => shown(page)).toEqual(["ib9100", "e2003", "ib9101", "e2002", "e2001", "ib9102"]);
  await expect(page.getByTestId("card-new")).toHaveCount(4);
  await expect(page.getByTestId("caught-up")).toHaveCount(1);
  await expect(page.getByTestId("following-status")).toContainText("4 new");
});

test("marking seen moves both markers in one go, with one toast (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await followingSetup(page);
  await e621Slow(page);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-mark-all").click();
  await page.getByTestId("mark-all-confirm").click();
  await expect(toasts(page)).toHaveCount(1);
  await expect(toasts(page).first()).toContainText("Marked as seen");
  await expect(toasts(page).first()).toContainText("On e621 and on this device");
  expect(e6.visits).toBe(1);
  const m = await page.evaluate(() => localStorage.getItem("e6ss:v1:ib-seen:some_one"));
  expect(JSON.parse(m!)).toMatch(/^\d{4}-\d\d-\d\d /);
});

test("Inkbunny's inbox can't be read: e621's Following shows with one row, Retry starts over (O8.2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { ib } = await followingSetup(page);
  ib.override = (script) => (script === "search" ? { status: 502, body: undefined } : null);
  await page.goto("/following");
  await expect.poll(() => shown(page)).toEqual(["e2003", "e2002", "e2001"]);
  await expect(page.getByTestId("both-row-ib")).toContainText("Inkbunny posts are missing");
  ib.override = null;
  await page.getByTestId("both-retry").click();
  await expect.poll(() => shown(page)).toContain("ib9100");
});

test("e621 couldn't give its marker: Inkbunny's inbox shows with an e621 row (P8: a failed side)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await followingSetup(page);
  e6.subscriptions = ["fox_artist"];
  const down = (r: import("@playwright/test").Route) => r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "{}" });
  await page.route("https://e621.net/saved_searches**", down);
  await page.route("https://e621.net/tag_subscriptions.json**", down);
  await page.goto("/following");
  await expect.poll(() => shown(page)).toContain("ib9100");
  await expect(page.getByTestId("both-row-e6")).toContainText("e621 posts are missing");
  // e621 comes back: Retry reads its marker again and the feed starts afresh with both sides (round 1)
  await page.unroute("https://e621.net/saved_searches**", down);
  await page.unroute("https://e621.net/tag_subscriptions.json**", down);
  await page.getByTestId("both-retry").click();
  await inkbunnyIn(page);
  await expect.poll(() => shown(page)).toContain("e2003");
});

test("e621 follows no one: Inkbunny's inbox shows with the 'You don't follow anyone on e621 yet' row, and marking says this device only (S4 merge review)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await followingSetup(page);
  e6.subscriptions = null;
  await page.goto("/following");
  await inkbunnyIn(page);
  await expect.poll(() => shown(page)).toContain("ib9100");
  await expect(page.getByTestId("both-e6-none")).toContainText("You don’t follow anyone on e621 yet");
  await expect(page.getByTestId("both-row-e6")).toHaveCount(0);
  // a filter on, so the short list doesn't mark itself after 0.5 s at rest while the menu is opened (main, 2026-12-01)
  await page.getByTestId("chip-hide-faved").click();
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-mark-all").click();
  await expect(page.getByText(/as seen on this device\?/)).toBeVisible();
  await expect(page.getByText(/on e621 and on this device/)).toHaveCount(0);
});

test("one heart favorites both sites on a matched post in Both (owner, 2026-11-30)", async ({ page, hosts }) => {
  hosts.allowE621();
  // 2003 is followed on e621 and also on Inkbunny as 9101 (same file): shown once, as the e621 post
  const { e6, ib } = await followingSetup(page, {
    e6: [
      { id: 2003, created_at: ago(0.3), artist: "fox_artist", md5: H(5001) },
      { id: 2001, created_at: ago(4), artist: "fox_artist" },
    ],
    ib: [
      { id: 9101, artist: "Fox_Painter", unread: 1, md5: [H(5001)] },
      // on e621 too (3001, not followed), so a bridged Inkbunny post in Both
      { id: 9100, artist: "Fox_Painter", unread: 0.1, md5: [H(5002)] },
    ],
  });
  e6.posts.push(mockPost({ id: 3001, md5: H(5002), artist: "someone_else", tags: ["solo"] }));
  await page.goto("/following");
  await inkbunnyIn(page);
  await expect.poll(() => shown(page)).toEqual(["ib9100", "e2003", "e2001"]);
  // the survivor says where else it is
  await expect(page.locator('[data-testid="post-card"][data-post-id="2003"]').getByTestId("post-also-ib")).toHaveText("Also on Inkbunny");
  await page.locator('[data-testid="post-card"][data-post-id="2003"]').getByTestId("card-fav").click();
  await expect.poll(() => e6.favorites).toEqual([{ method: "POST", postId: 2003 }]);
  await expect.poll(() => ib.webCalls.filter((c) => c.path === "fav").map((c) => c.fields.submission_id)).toEqual(["9101"]);
  // an Inkbunny post that is on e621: its heart favorites Inkbunny and e621's copy
  await page.locator(`[data-testid="post-card"][data-post-id="${-(9100 * 10_000)}"]`).getByTestId("card-fav").click();
  await expect.poll(() => e6.favorites.map((f) => f.postId)).toEqual([2003, 3001]);
  await expect.poll(() => ib.webCalls.filter((c) => c.path === "fav").map((c) => c.fields.submission_id)).toEqual(["9101", "9100"]);
});

test("one side has nothing New: marking the other clears the counts (round 3)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await followingSetup(page, { ib: [{ id: 9102, artist: "Fox_Painter", unread: 10, ageDays: 10 }] });
  await page.goto("/following");
  await expect(page.getByTestId("following-status")).toContainText("2 new");
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-mark-all").click();
  await page.getByTestId("mark-all-confirm").click();
  await expect(toasts(page).first()).toContainText("Marked as seen on e621");
  expect(e6.visits).toBe(1);
  await expect(page.getByTestId("following-status")).not.toContainText("since your last visit");
});
