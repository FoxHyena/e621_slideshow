import { expect, test, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The Artists tab (UX.md "Artists"): Following (when each last posted, who's new, filter, sort, ⋯
 * Unfollow) and Suggested (artist cards, Follow, Not interested, Follow from favorites as a sheet).
 */

const SHOTS = process.env.E6_SHOTS;
if (process.env.E6_MOBILE) test.use({ viewport: { width: 375, height: 812 } });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};

const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });

const SUGGEST = ["sugg_a", "sugg_b", "sugg_c", "sugg_d"];

/** fox has a post above the marker (1100); otter's are older; quiet_artist has none in the page. */
function posts(): MockPostSpec[] {
  return [
    { id: 1150, artist: "fox_artist" },
    { id: 1090, artist: "otter_artist" },
    { id: 1080, artist: "fox_artist" },
    ...SUGGEST.flatMap((a, i) => [0, 1, 2].map((k) => ({ id: 900 - i * 10 - k, artist: a }))),
  ];
}

function favorites(): MockPostSpec[] {
  const out: MockPostSpec[] = [];
  let id = 5000;
  for (let k = 0; k < 6; k++) out.push({ id: id++, artist: "fox_artist" });
  SUGGEST.forEach((a, i) => {
    for (let k = 0; k < 8 - i; k++) out.push({ id: id++, artist: a });
  });
  return out;
}

async function setup(page: Page, signedIn = true) {
  const mock = await mockE621(page, posts());
  mock.subscriptions = ["fox_artist", "otter_artist", "quiet_artist"];
  mock.lastSeen = 1100;
  mock.setFavorites(favorites());
  mock.tagCounts = Object.fromEntries([...SUGGEST, "fox_artist"].map((a) => [a, 140]));
  if (signedIn) await signIn(page);
  return mock;
}

const rows = (page: Page) => page.getByTestId("artist-row");

test("signed out: your artists live here, with Sign in", async ({ page }) => {
  await setup(page, false);
  await page.goto("/artists");
  await expect(page.getByTestId("needs-sign-in")).toContainText("Your artists live here");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("Following lists who you follow: newest poster first, a dot for new, filter, sort, Unfollow with Undo", async ({ page }) => {
  const mock = await setup(page);
  await page.goto("/artists");
  await expect(page.getByTestId("artists-seg")).toContainText("Following 3");
  await expect(rows(page)).toHaveCount(3);
  // one page of search:subscriptions for "posted …"
  // (the list can show before it: the sidebar on a computer already asked for the follows)
  await expect.poll(() => mock.searches.filter((s) => s.tags.startsWith("search:subscriptions order:id_desc") && s.limit === 320).length).toBe(1);
  await expect(rows(page).nth(0)).toHaveAttribute("data-artist", "fox_artist");
  await expect(rows(page).nth(0)).toContainText("you faved 6");
  await expect(rows(page).nth(2)).toHaveAttribute("data-artist", "quiet_artist");
  await expect(rows(page).nth(2)).toContainText("posted a while ago");
  await expect(page.getByTestId("artists-count")).toHaveText("3 of 500 follows");
  // fox posted above the marker: a dot
  await expect(rows(page).nth(0).locator(".mark")).toHaveAttribute("data-new", "true");
  await expect(rows(page).nth(1).locator(".mark")).not.toHaveAttribute("data-new", "true");
  await shot(page, "artists-following");

  await page.getByTestId("artists-filter").fill("ott");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toHaveAttribute("data-artist", "otter_artist");
  await expect(page.getByTestId("artists-count")).toHaveText("1 of 3");
  await page.getByTestId("artists-filter").fill("zz");
  await expect(page.getByTestId("artists-no-match")).toHaveText("No artist you follow matches \u201czz\u201d.");
  await page.getByTestId("artists-filter").fill("");

  await page.getByTestId("artists-sort").click();
  await page.getByTestId("sort-az").click();
  await expect(page.getByTestId("artists-sort")).toContainText("A–Z");
  await expect(rows(page).nth(0)).toHaveAttribute("data-artist", "fox_artist");
  await expect(rows(page).nth(1)).toHaveAttribute("data-artist", "otter_artist");

  // opening an artist clears their dot for the session
  await rows(page).nth(0).getByRole("button", { name: /fox artist/ }).first().click();
  await expect(page).toHaveURL(/\/artist\/fox_artist/);
  await page.goBack();
  await expect(rows(page).nth(0).locator(".mark")).not.toHaveAttribute("data-new", "true");

  await rows(page).nth(1).getByTestId("artist-more").click();
  const menu = page.getByTestId("sheet-artist");
  await expect(menu.locator(".well-row")).toHaveText(["Share artist", "Open on e621e621.net", "Snooze for 7 days", "Unfollow"]);
  await expect(menu.getByTestId("artist-e621")).toHaveAttribute("href", "https://e621.net/posts?tags=otter_artist");
  await expect(menu.getByTestId("artist-unfollow")).not.toHaveAttribute("data-danger");
  await shot(page, "artists-row-menu");
  await page.getByTestId("artist-unfollow").click();
  await expect(rows(page)).toHaveCount(2);
  await expect.poll(() => mock.followWrites.filter((w) => w.method === "DELETE").length).toBe(1);
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await expect(rows(page)).toHaveCount(3);
});

test("Suggested: artist cards with their newest posts; Follow keeps the card; Not interested hides it, with Undo", async ({ page }) => {
  const mock = await setup(page);
  mock.subscriptions = ["fox_artist"];
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const cards = page.getByTestId("sugg-card");
  await expect(cards).toHaveCount(4, { timeout: 15_000 });
  await expect(cards.first()).toHaveAttribute("data-artist", "sugg_a");
  await expect(cards.first()).toContainText("You faved 8 of 140");
  await expect(cards.first().locator(".sugg-tile img")).toHaveCount(3);
  await expect(page.getByTestId("follow-favs")).toContainText("4 artists you favorite a lot");
  await shot(page, "artists-suggested");

  await cards.first().getByTestId("follow-pill").click();
  await expect(cards.first().getByTestId("follow-pill")).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(4);
  await expect.poll(() => mock.followWrites.length).toBe(1);

  await cards.nth(1).getByTestId("sugg-more").click();
  await expect(page.getByTestId("sheet-artist").locator(".well-row")).toHaveText(["Not interested", "Open on e621e621.net"]);
  await page.getByTestId("artist-hide").click();
  await expect(cards).toHaveCount(3);
  await expect(page.locator('[data-testid="sugg-card"][data-artist="sugg_b"]')).toHaveCount(0);
  // when, for Settings' "Hidden 2 days ago" (DESIGN.md Hidden artists), kept beside the list
  const at = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:hiddenArtistsAt:tester") ?? "{}"));
  expect(Object.keys(await at())).toEqual(["sugg_b"]);
  await page.locator("[data-sonner-toast]").filter({ hasText: "Hidden from suggestions" }).getByRole("button", { name: "Undo" }).click();
  await expect(cards).toHaveCount(4);
  expect(await at()).toEqual({});
  // your favorites, read for this, are counted on Search's "Your favorites" row (DESIGN.md "1,284 posts")
  if (!process.env.E6_MOBILE) {
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("/");
    await expect(page.getByTestId("favorites-count")).toHaveText(`${mock.favPosts.length} posts`);
  }
});

test("Suggested with too few favorites says so, with Search", async ({ page }) => {
  const mock = await setup(page);
  mock.setFavorites([{ id: 5000, artist: "fox_artist" }]);
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const none = page.getByTestId("suggested-none");
  await expect(none).toContainText("Not enough favorites yet", { timeout: 15_000 });
  await expect(none).toContainText("Suggestions come from the artists you favorite.");
  await none.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/search/);
});

test("Follow from favorites opens as a sheet and follows the picked ones in one request", async ({ page }) => {
  const mock = await setup(page);
  mock.subscriptions = ["fox_artist"];
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  await page.getByTestId("follow-favs").click({ timeout: 15_000 });
  const sheet = page.getByTestId("sheet-follow-favorites");
  await expect(sheet.getByTestId("pick-row")).toHaveCount(4);
  // a sheet's rows are unchanged by the rows fix (designer, 2026-11-27): the line runs to the body's edge
  expect(await sheet.getByTestId("pick-row").nth(1).evaluate((el) => getComputedStyle(el, "::before").right)).toBe("0px");
  await expect(sheet.getByTestId("first-run-follow")).toHaveText("Follow 4 artists");
  await expect(sheet.getByText("You\u2019ve favorited these artists a lot.", { exact: true })).toBeVisible();
  await shot(page, "artists-follow-favs");
  await sheet.getByTestId("first-run-follow").click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => mock.followWrites.length).toBe(1);
  expect(mock.followWrites[0].names!.sort()).toEqual([...SUGGEST].sort());
  await page.getByRole("radio", { name: /Following/ }).click();
  await expect(rows(page)).toHaveCount(5);
});

test("Suggested still fills when you follow most of the artists you favorite; Show on a hidden one brings them back", async ({ page }) => {
  // 40 artists you favorite alike (so they rank by name); you follow the first 30 and hid art_35
  const names = Array.from({ length: 40 }, (_, i) => `art_${String(i).padStart(2, "0")}`);
  const mock = await mockE621(
    page,
    names.flatMap((a, i) => [0, 1, 2].map((k) => ({ id: 3000 - i * 10 - k, artist: a }))),
  );
  mock.subscriptions = names.slice(0, 30);
  let id = 5000;
  mock.setFavorites(names.flatMap((a) => [0, 1, 2, 3].map(() => ({ id: id++, artist: a }))));
  mock.tagCounts = Object.fromEntries(names.map((a) => [a, 140]));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    localStorage.setItem("e6ss:v1:hiddenArtists:tester", JSON.stringify(["art_35"]));
  });
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const cards = page.getByTestId("sugg-card");
  // the 9 you neither follow nor hid (picking the top 32 first, then cutting, left 2)
  await expect(cards).toHaveCount(9, { timeout: 15_000 });
  await expect(cards.first()).toHaveAttribute("data-artist", "art_30");
  await expect(page.locator('[data-testid="sugg-card"][data-artist="art_35"]')).toHaveCount(0);
  await expect(cards.first().locator(".sugg-tile img")).toHaveCount(3);
  await expect(page.getByTestId("follow-favs")).toContainText("9 artists you favorite a lot");
  // looked up the 9, not the followed: 2 batched searches and no single ones
  const batched = () => mock.searches.filter((s) => s.tags.startsWith("~") && s.limit === 320);
  const single = () => mock.searches.filter((s) => s.tags.startsWith("~") && s.limit === 3);
  expect(batched()).toHaveLength(2);
  expect(batched().some((s) => s.tags.includes("~art_00 "))).toBe(false);
  expect(single()).toHaveLength(0);

  // Show on the hidden one: one small search of their own, and they're back without a fresh lookup
  await page.getByTestId("tab-settings").filter({ visible: true }).first().click();
  // (a computer shows every section on one page; a phone opens For You's)
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  const forYou = page.locator('a[href="/settings/for-you"]').filter({ visible: true });
  if (await forYou.count()) await forYou.first().click();
  await page.locator('[data-testid="hidden-artist"][data-artist="art_35"]').getByTestId("hidden-show").click();
  await expect(page.getByTestId("hidden-none")).toBeVisible();
  await expect.poll(() => single().length).toBe(1);
  expect(single()[0].tags).toContain("~art_35");
  await page.getByTestId("tab-artists").filter({ visible: true }).first().click();
  await page.getByRole("radio", { name: "Suggested" }).click();
  await expect(cards).toHaveCount(10);
  await expect(page.locator('[data-testid="sugg-card"][data-artist="art_35"]')).toHaveCount(1);
  expect(batched()).toHaveLength(2);

  // Unfollow one the lookup left out: the same, one small search, and they're back
  await page.getByRole("radio", { name: /Following/ }).click();
  await page.locator('[data-testid="artist-row"][data-artist="art_05"]').getByTestId("artist-more").click();
  await page.getByTestId("artist-unfollow").click();
  await expect(rows(page)).toHaveCount(29);
  await expect.poll(() => single().length).toBe(2);
  expect(single()[1].tags).toContain("~art_05");
  await page.getByRole("radio", { name: "Suggested" }).click();
  await expect(cards).toHaveCount(11);
  await expect(cards.first()).toHaveAttribute("data-artist", "art_05");
  expect(batched()).toHaveLength(2);
});

test("Suggested when you follow every artist you favorite a lot says so, not that you need more favorites", async ({ page }) => {
  const mock = await setup(page);
  mock.subscriptions = ["fox_artist", ...SUGGEST];
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const none = page.getByTestId("suggested-none");
  await expect(none).toContainText("No one new to suggest", { timeout: 15_000 });
  await expect(none).toContainText("You follow every artist you favorite a lot.");
  // nobody to look up: no searches for tiles
  expect(mock.searches.filter((s) => s.tags.startsWith("~"))).toHaveLength(0);
});

/**
 * `n` artists you favorite alike (so they rank by name), three posts each. From the 33rd on they
 * posted last week, the rest long ago: ranked all together, they would come first.
 */
async function many(page: Page, n: number) {
  const names = Array.from({ length: n }, (_, i) => `art_${String(i).padStart(2, "0")}`);
  const recent = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const mock = await mockE621(
    page,
    names.flatMap((a, i) => [0, 1, 2].map((k) => ({ id: 3000 - i * 10 - k, artist: a, ...(i >= 32 ? { created_at: recent } : {}) }))),
  );
  mock.subscriptions = [];
  let id = 5000;
  mock.setFavorites(names.flatMap((a) => [0, 1, 2, 3].map(() => ({ id: id++, artist: a }))));
  mock.tagCounts = Object.fromEntries(names.map((a) => [a, 140]));
  await signIn(page);
  return { mock, names };
}

test("Suggested: the bottom looks up the next ones and adds them below, then says that's everyone", async ({ page }) => {
  const { mock } = await many(page, 40);
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const cards = page.getByTestId("sugg-card");
  await expect(cards).toHaveCount(32, { timeout: 15_000 });
  const batched = () => mock.searches.filter((s) => s.tags.startsWith("~") && s.limit === 320);
  expect(batched()).toHaveLength(4);
  await expect(page.getByTestId("suggested-end")).toHaveCount(0);
  const first = await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-artist")));

  await page.getByTestId("suggested-foot").scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(40);
  // one more search for the 8 left; the cards you passed stay where they were
  expect(batched()).toHaveLength(5);
  expect(batched()[4].tags).toContain("~art_32");
  expect(await cards.evaluateAll((els) => els.slice(0, 32).map((e) => e.getAttribute("data-artist")))).toEqual(first);
  await expect(cards.nth(32)).toHaveAttribute("data-artist", "art_32");
  await expect(cards.first()).toHaveAttribute("data-artist", "art_00");
  await expect(cards.nth(32).locator(".sugg-tile img")).toHaveCount(3);
  const end = page.getByTestId("suggested-end");
  await end.scrollIntoViewIfNeeded();
  await expect(end).toContainText("That\u2019s everyone");
  await expect(end).toContainText("You\u2019ve seen every artist you favorite a lot.");
  await shot(page, "artists-suggested-end");
  // nothing left: the end asks nothing more
  await page.waitForTimeout(300);
  expect(batched()).toHaveLength(5);
});

test("Suggested: a failed More says so at the bottom, with Try again", async ({ page }) => {
  const { mock } = await many(page, 40);
  let fail = true;
  mock.searchFails = (tags) => fail && tags.includes("~art_32");
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const cards = page.getByTestId("sugg-card");
  await expect(cards).toHaveCount(32, { timeout: 15_000 });
  await page.getByTestId("suggested-foot").scrollIntoViewIfNeeded();
  const failed = page.getByTestId("suggested-more-failed");
  await expect(failed).toContainText("Couldn\u2019t look up more artists");
  await expect(cards).toHaveCount(32);
  // one failed search, not asked again until Try again
  const failing = () => mock.searches.filter((s) => s.tags.includes("~art_32")).length;
  await page.waitForTimeout(500);
  expect(failing()).toBe(1);
  fail = false;
  await failed.getByTestId("state-retry").click();
  await expect(cards).toHaveCount(40);
  await expect(page.getByTestId("suggested-end")).toBeVisible();
});

test("Suggested with everyone in the first look says that's everyone, without asking for more", async ({ page }) => {
  const { mock } = await many(page, 6);
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  await expect(page.getByTestId("sugg-card")).toHaveCount(6, { timeout: 15_000 });
  await expect(page.getByTestId("suggested-end")).toContainText("That\u2019s everyone");
  expect(mock.searches.filter((s) => s.tags.startsWith("~"))).toHaveLength(1);
});

test("Suggested: Not interested through a whole page brings in the next ones", async ({ page }) => {
  test.setTimeout(90_000);
  const { mock } = await many(page, 40);
  await page.goto("/artists");
  await page.getByRole("radio", { name: "Suggested" }).click();
  const cards = page.getByTestId("sugg-card");
  await expect(cards).toHaveCount(32, { timeout: 15_000 });
  const batched = () => mock.searches.filter((s) => s.tags.startsWith("~") && s.limit === 320);
  // (the foot can come into reach as the list shortens: then the next ones come in below)
  for (let left = 32; left > 0; left--) {
    const name = await cards.first().getAttribute("data-artist");
    if (Number(name!.slice(4)) >= 32) break;
    await cards.first().getByTestId("sugg-more").click();
    await page.getByTestId("artist-hide").click();
    await expect(page.locator(`[data-testid="sugg-card"][data-artist="${name}"]`)).toHaveCount(0);
  }
  await expect(cards).toHaveCount(8);
  await expect(cards.first()).toHaveAttribute("data-artist", "art_32");
  await expect(page.getByTestId("suggested-end")).toBeVisible();
  await expect(page.getByTestId("suggested-none")).toHaveCount(0);
  expect(batched()).toHaveLength(5);
});

// ---- the Following feed's "Artists you might like" (UX.md, Following) ----

/** a long Following feed: fox's new post, the divider, then a dozen older ones */
async function feedSetup(page: Page) {
  const mock = await setup(page);
  mock.setPosts([...posts(), ...Array.from({ length: 12 }, (_, k) => ({ id: 1070 - k, artist: "otter_artist" }))]);
  return mock;
}

test("Following: Artists you might like comes in after the divider, out of view, without moving the cards; See all opens Suggested", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const mock = await feedSetup(page);
  mock.favoritesDelay = 2500; // the row is ready only after the scroll below
  await page.goto("/following");
  await expect(page.getByTestId("caught-up")).toBeVisible({ timeout: 15_000 });
  await page.mouse.wheel(0, 2400);
  await page.waitForTimeout(400);
  await expect(page.getByTestId("feed-suggest")).toHaveCount(0);
  // the card at the top of the view, and where it sits
  const inView = () =>
    page.evaluate(() => {
      const c = [...document.querySelectorAll<HTMLElement>('[data-testid="post-card"]')].find((e) => e.getBoundingClientRect().bottom > 80);
      return c ? { id: c.dataset.postId, y: Math.round(c.getBoundingClientRect().top) } : null;
    });
  const before = await inView();
  expect(before).not.toBeNull();
  const listH = () => page.locator(".feed-list").first().evaluate((e) => (e as HTMLElement).offsetHeight);
  const h0 = await listH();
  // ready above the view: it goes in (the list grows by its slot), and the card in view stays put
  await expect.poll(listH, { timeout: 15_000 }).toBe(h0 + 292 + 16);
  await page.waitForTimeout(200);
  expect(await inView()).toEqual(before);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("feed-suggest")).toHaveCount(1);

  // right after the divider, and its content fits the slot
  const slots = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="caught-up"]') as HTMLElement;
    const s = document.querySelector('[data-testid="feed-suggest"]') as HTMLElement;
    const inner = s.firstElementChild as HTMLElement;
    return { divEnd: d.offsetTop + d.offsetHeight, top: s.offsetTop, h: s.offsetHeight, inner: inner.getBoundingClientRect().height };
  });
  expect(slots.top).toBe(slots.divEnd + 16);
  expect(slots.h).toBe(292);
  expect(slots.inner).toBe(292);
  // DESIGN.md's artist card: 8, the 164 collage (tall picture left, two stacked right), 8, the 36 header, 4, 8
  const card = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="feed-suggest"] .sugg-card') as HTMLElement;
    const h = (q: string) => Math.round((c.querySelector(q) as HTMLElement).getBoundingClientRect().height * 10) / 10;
    const tiles = [...c.querySelectorAll<HTMLElement>(".sugg-tile")].map((t) => t.getBoundingClientRect());
    return { card: Math.round(c.getBoundingClientRect().height * 10) / 10, collage: h(".sugg-tiles"), head: h(".sugg-head"), tall: tiles[0].height, small: tiles[1].height, leftWider: tiles[0].width > tiles[1].width * 1.9 };
  });
  expect(card).toEqual({ card: 228, collage: 164, head: 36, tall: 164, small: 80.5, leftWider: true });

  const sugg = page.getByTestId("feed-suggest");
  await sugg.scrollIntoViewIfNeeded();
  await expect(sugg.getByText("Artists you might like")).toBeVisible();
  const cards = sugg.getByTestId("sugg-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toHaveAttribute("data-artist", "sugg_a");
  await expect(sugg.getByTestId("sugg-more")).toHaveCount(0);
  await shot(page, "following-suggest");

  // Follow keeps the card (pressed) while it's up
  await cards.first().getByTestId("follow-pill").click();
  await expect(cards.first().getByTestId("follow-pill")).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(4);

  await sugg.getByTestId("feed-suggest-all").click();
  await expect(page).toHaveURL(/\/artists/);
  await expect(page.getByRole("radio", { name: "Suggested" })).toBeChecked();
});

test("Following: a short list that's all there is shows Artists you might like at its end, though it's in view", async ({ page }) => {
  const mock = await setup(page);
  mock.subscriptions = ["otter_artist"];
  await page.goto("/following");
  await expect(page.getByTestId("post-card")).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByTestId("feed-suggest").getByTestId("sugg-card").first()).toBeVisible({ timeout: 15_000 });
});

test("Following: No posts yet shows Artists you might like under it", async ({ page }) => {
  const mock = await setup(page);
  mock.subscriptions = ["quiet_artist"];
  await page.goto("/following");
  await expect(page.getByTestId("following-empty")).toContainText("No posts yet", { timeout: 15_000 });
  await expect(page.locator(".feed-sugg-empty").getByTestId("sugg-card")).toHaveCount(5, { timeout: 15_000 });
});
