import { test as plain, type Page } from "@playwright/test";
import { expect, hostProblems, ibOn, ibSubs, mockInkbunny, test, watchHosts, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The Inkbunny guest screens (S1f; docs/inkbunny/UX.md §3, §4, §5, §12, §14, §15): the artist page, its
 * segments and favorites by name, Popular, the Search switch and autocomplete, Results, every state by
 * cause, the theme, a tag hold, and the host check (O1.1: nothing leaves for a host the mocks don't own).
 * Synthetic data only; the dev server answers any /ib call a mock misses with "off".
 */
const ARTIST = "Fox_Painter";
const subs = (): IbMockSub[] => [
  ...Array.from({ length: 24 }, (_, i) => ({ id: 9000 - i, artist: ARTIST, favs: 5 + i })),
  { id: 8500, artist: ARTIST, scraps: true },
  { id: 8499, artist: ARTIST, scraps: true },
  { id: 7000, artist: "Other_Artist", favs: 90, keywords: ["otter"] },
  { id: 7001, artist: "Other_Artist", favs: 40, keywords: ["otter"], ageDays: 3 },
];

async function setup(page: Page, list = subs()) {
  await mockE621(page);
  const mock = await mockInkbunny(page, list);
  mock.users = [
    { id: "77", value: ARTIST, icon: "https://sf.ib.metapix.net/usericons/small/1/fox.png" },
    { id: "78", value: "Foxglove" },
  ];
  mock.favorites = { "77": [7000, 9000] };
  mock.keywords = [
    { value: "red fox", count: 1234 },
    { value: "foxtail", count: 12 },
  ];
  await ibOn(page);
  return mock;
}
const ib = (page: Page) => page.locator(".shell");
const cards = (page: Page) => page.getByTestId("post-card");
const searches = (mock: { calls: { script: string; fields: Record<string, string> }[] }) => mock.calls.filter((c) => c.script === "search").map((c) => c.fields);

test("the artist page: avatar, name, count, segments, chips, a card, Play, ⋯ (UX §3), and nothing leaves for Inkbunny itself (O1.1)", async ({ page }) => {
  const mock = await setup(page);
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(ib(page)).toHaveAttribute("data-site", "ib");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fox Painter");
  await expect(cards(page).first()).toBeVisible();
  // the real avatar, 72, through the Worker
  const avatar = page.getByTestId("artist-hero").getByTestId("avatar").locator("img");
  await expect(avatar).toHaveAttribute("src", "https://ib-worker.test/img/usericons/large/1/someone.png");
  expect((await page.getByTestId("artist-hero").getByTestId("avatar").boundingBox())?.width).toBe(72);
  await expect(page.getByTestId("ib-artist-count")).toHaveText("Inkbunny · 24 submissions");
  // the gallery asks for the gallery
  expect(searches(mock)[0]).toMatchObject({ username: ARTIST, scraps: "no", get_rid: "yes" });

  // segments are in the URL
  const seg = page.getByTestId("ib-artist-segments");
  await seg.getByRole("radio", { name: "Scraps" }).click();
  await expect(page).toHaveURL(/\/ib-artist\/Fox_Painter\?s=scraps$/);
  await expect(page.getByTestId("ib-artist-count")).toHaveText("Inkbunny · 2 scraps");
  await expect(cards(page)).toHaveCount(2);
  expect(searches(mock).at(-1)).toMatchObject({ scraps: "only" });
  await seg.getByRole("radio", { name: "Gallery" }).click();
  await expect(page).not.toHaveURL(/\?/);

  // the order chip: Popular is `orderby=favs`, and it's kept in the URL
  await page.getByTestId("chip-ib-order").click();
  await page.getByTestId("order-pop").click();
  await expect(page).toHaveURL(/\?o=pop$/);
  await expect(page.getByTestId("chip-ib-order")).toContainText("Popular");
  // the biggest favorite count first (post 8977 has 28)
  await expect(cards(page).first()).toHaveAttribute("aria-label", /Post 8977/);
  await expect.poll(() => searches(mock).at(-1)).toMatchObject({ username: ARTIST, orderby: "favs" });

  // a card opens the picture viewer; Play opens the player
  await cards(page).first().getByTestId("card-media").click();
  await expect(page.getByTestId("viewer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("viewer")).toHaveCount(0);
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("player")).toBeVisible();
  await expect(page).toHaveURL(/play=ib\d+\.0/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("player")).toHaveCount(0);

  // ⋯: Open on Inkbunny, Copy link
  await page.getByTestId("artist-menu").click();
  await expect(page.getByTestId("artist-ib")).toHaveAttribute("href", `https://inkbunny.net/${ARTIST}`);
  await expect(page.getByTestId("artist-copy-link")).toBeVisible();
  // no Watch pill for a guest, and no e621 Follow
  await expect(page.getByTestId("follow-button")).toHaveCount(0);

  // (the fixture checks the hosts after every test: nothing for inkbunny.net, *.metapix.net, e621 or a stranger)
});

test("a name Inkbunny doesn't know, and a quiet artist (Scraps)", async ({ page }) => {
  const mock = await setup(page);
  mock.users = [{ id: "77", value: ARTIST }, { id: "78", value: "Other_Artist" }];
  await page.goto("/ib-artist/Nobody_Here");
  await expect(page.getByTestId("ib-artist-missing")).toContainText("No Inkbunny artist called “Nobody_Here”");
  // exactly one lookup decided it, and only after the feed came back empty
  expect(mock.calls.filter((c) => c.script === "username_autosuggest" && c.fields.username === "Nobody_Here")).toHaveLength(1);

  // an artist who exists but has no Scraps: only the Gallery's emptiness asks, so no lookup here
  const before = mock.calls.filter((c) => c.script === "username_autosuggest").length;
  await page.goto("/ib-artist/Other_Artist?s=scraps");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("Nothing here yet");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("hasn’t posted any scraps");
  // (the lane is a second a call: give a lookup time to show itself)
  await page.waitForTimeout(2500);
  expect(mock.calls.filter((c) => c.script === "username_autosuggest")).toHaveLength(before);
});

test("a name the lookup can't settle is a quiet artist, not a missing one", async ({ page }) => {
  const mock = await setup(page);
  // Inkbunny answers with other names, not this one (a list can be cut short): "Nothing here yet"
  mock.users = [{ id: "5", value: "Quiet_Person_Two" }];
  await page.goto("/ib-artist/Quiet_Person");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("Nothing here yet");
  await expect(page.getByTestId("ib-artist-missing")).toHaveCount(0);
});

test("an artist whose work is for signed-in members only: the guests state, and a way out (UX §3)", async ({ page }) => {
  await setup(page, [
    { id: 6001, artist: "Shy_Artist", blocked: "guest" },
    { id: 6002, artist: "Shy_Artist", blocked: "guest" },
  ]);
  await page.goto("/ib-artist/Shy_Artist");
  const s = page.getByTestId("ib-artist-guests");
  await expect(s).toContainText("This artist hides their work from guests");
  await expect(s.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/Shy_Artist");
  await expect(page.getByTestId("ib-artist-missing")).toHaveCount(0);
});

test("friends-only posts are not 'need you signed in'; guest-blocked ones are, in Inkbunny's words", async ({ page }) => {
  await setup(page, [
    { id: 6100, artist: "Mixed_Artist" },
    { id: 6101, artist: "Mixed_Artist", blocked: "guest" },
    { id: 6102, artist: "Mixed_Artist", blocked: "guest" },
    { id: 6103, artist: "Mixed_Artist", blocked: "friends" },
  ]);
  await page.goto("/ib-artist/Mixed_Artist");
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByTestId("feed-end")).toContainText("2 posts need you signed in to Inkbunny");
});

test("an artist whose posts are all Adult, with Adult hidden, isn't said to have posted nothing", async ({ page }) => {
  await setup(page, [{ id: 6200, artist: "Spicy_Artist", rating: 2 }]);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search", JSON.stringify({ ratings: { s: true, q: true, e: false } })));
  await page.goto("/ib-artist/Spicy_Artist");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("No posts match");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("left out by your ratings");
  await expect(page.getByTestId("ib-artist-missing")).toHaveCount(0);
});

test("favorites by name (UX §4): the Favorites segment lists what they favorited, by their id", async ({ page }) => {
  const mock = await setup(page);
  await page.goto(`/ib-artist/${ARTIST}?s=favs`);
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByTestId("ib-artist-count")).toHaveText("Inkbunny · 2 favorites");
  expect(searches(mock).find((f) => f.favs_user_id)).toMatchObject({ favs_user_id: "77", orderby: "fav_datetime" });
  // no order chip on Favorites: they're in the order they were favorited
  await expect(page.getByTestId("chip-ib-order")).toHaveCount(0);
  await expect(page.getByTestId("chip-media")).toBeVisible();
});

test("Search: the site switch shows only with Inkbunny on, remembers its choice, and Inkbunny is themed", async ({ page }) => {
  await mockE621(page);
  await page.goto("/search");
  await expect(page.getByTestId("search-tags")).toBeVisible();
  // off: nothing changes (no switch)
  await expect(page.getByTestId("search-site")).toHaveCount(0);

  const mock = await setup(page);
  await page.goto("/search");
  await expect(page.getByTestId("search-site")).toBeVisible();
  await expect(ib(page)).toHaveAttribute("data-site", "e6");
  await page.getByTestId("search-site").getByRole("radio", { name: "Inkbunny" }).click();
  await expect(ib(page)).toHaveAttribute("data-site", "ib");
  await expect(page.getByTestId("ib-search-text")).toBeVisible();
  await expect(page.getByTestId("ib-search-note")).toHaveText("Inkbunny matches keywords loosely.");
  await expect(page.getByTestId("search-tags")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:search-site"))).toBe('"ib"');
  // remembered across a reload
  await page.reload();
  await expect(ib(page)).toHaveAttribute("data-site", "ib");
  await expect(page.getByTestId("ib-search-text")).toBeVisible();
  void mock;
});

test("Search on Inkbunny: autocomplete rows, a keyword search, Recent, and Results with the order chip", async ({ page }) => {
  const mock = await setup(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  const field = page.getByTestId("ib-search-text");
  await field.fill("fo");
  // under 3 characters: nothing asked
  await page.waitForTimeout(500);
  expect(mock.calls.filter((c) => c.script.endsWith("autosuggest"))).toEqual([]);
  await field.fill("fox");
  const rows = page.getByTestId("ib-suggest");
  await expect(rows.getByTestId("ib-suggest-keyword")).toHaveCount(2);
  await expect(rows.getByTestId("ib-suggest-keyword").first()).toContainText("red fox");
  await expect(rows.getByTestId("ib-suggest-keyword").first()).toContainText("1.2k");
  await expect(rows.getByTestId("ib-suggest-artist")).toHaveCount(2);
  await expect(rows.getByTestId("ib-suggest-artist").first()).toContainText("Artist");
  await expect(rows.getByTestId("ib-suggest-artist").first().locator("img")).toHaveAttribute("src", "https://ib-worker.test/img/usericons/small/1/fox.png");
  await expect(rows.getByTestId("ib-suggest-favs")).toContainText("Favorites of Fox Painter");
  // the lane's pace: at least a second between calls, one search of each kind for this term
  expect(mock.calls.filter((c) => c.script === "search_autosuggest").map((c) => c.fields.keyword)).toEqual(["fox"]);
  expect(mock.calls.filter((c) => c.script === "username_autosuggest").map((c) => c.fields.username)).toEqual(["fox"]);

  // a keyword row searches it
  await rows.getByTestId("ib-suggest-keyword").first().click();
  await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox$/);
  await expect(ib(page)).toHaveAttribute("data-site", "ib");
  await expect(page.getByTestId("query-pill")).toContainText("red fox");
  await expect(cards(page).first()).toBeVisible();
  expect(searches(mock).at(-1)).toMatchObject({ text: "red fox", keywords: "yes" });
  await page.getByTestId("chip-ib-order").click();
  await page.getByTestId("order-pop").click();
  await expect(page).toHaveURL(/o=pop/);
  await expect.poll(() => searches(mock).at(-1)).toMatchObject({ text: "red fox", orderby: "favs" });
  // no score order on Inkbunny
  await expect(page.getByTestId("chip-sort")).toHaveCount(0);

  // the share link is the page's own address, never e621 tags
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("copy-share-link").click();

  // back on Search: Recent on Inkbunny holds the keyword
  await page.goto("/search");
  await expect(page.getByRole("heading", { name: "Recent on Inkbunny" })).toBeVisible();
  await expect(page.getByTestId("ib-recent-search")).toHaveText("red fox");
  // e621's own list has none of it
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:history"))).toBeNull();

  // an artist row opens their page; "Favorites of" opens it on Favorites
  await page.getByTestId("ib-search-text").fill("fox");
  await page.getByTestId("ib-suggest-favs").click();
  await expect(page).toHaveURL(/\/ib-artist\/Fox_Painter\?s=favs$/);
});

test("a blank Inkbunny text opens Search, not Results", async ({ page }) => {
  await setup(page);
  await page.goto("/search?site=ib&text=%20");
  await expect(page.getByTestId("search-site")).toBeVisible();
  await expect(page.getByTestId("query-pill")).toHaveCount(0);
});

test("the search field: nothing under 3 characters, a changed word cancels the one before, no stale rows", async ({ page }) => {
  const mock = await setup(page);
  mock.keywords = [...mock.keywords, { value: "foxy fan", count: 7 }];
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  const field = page.getByTestId("ib-search-text");
  await field.fill("fo");
  await page.waitForTimeout(600);
  expect(mock.calls.filter((c) => c.script.endsWith("autosuggest"))).toEqual([]);
  // "fox" is queued behind the guest sign-in (a second apart); changing the word drops it unsent
  await field.fill("fox");
  await page.waitForTimeout(400);
  await field.fill("foxy");
  const rows = page.getByTestId("ib-suggest-keyword");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("foxy fan");
  await expect(page.getByTestId("ib-suggest")).not.toContainText("red fox");
  expect(mock.calls.filter((c) => c.script === "search_autosuggest").map((c) => c.fields.keyword)).toEqual(["foxy"]);
  // a phrase asks for the word being typed
  await field.fill("red fox");
  await expect.poll(() => mock.calls.filter((c) => c.script === "search_autosuggest").map((c) => c.fields.keyword)).toEqual(["foxy", "fox"]);
});

test("Results with no match: No submissions match", async ({ page }) => {
  await setup(page);
  await page.goto("/search?site=ib&text=zzzzzz");
  await expect(page.getByTestId("ib-results-empty")).toContainText("No submissions match");
  await expect(page.getByTestId("ib-results-empty")).toContainText("Inkbunny matched no keywords for “zzzzzz”.");
});

test("Popular: the empty state of Search on Inkbunny, by favorites, with Today · Week · Month (UX §5)", async ({ page }) => {
  const mock = await setup(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  const pop = page.getByTestId("ib-popular");
  await expect(pop.getByRole("heading", { name: "Popular this week" })).toBeVisible();
  await expect(cards(page).first()).toBeVisible();
  expect(searches(mock)[0]).toMatchObject({ orderby: "favs", dayslimit: "7" });
  // the most favorited first
  await expect(cards(page).first()).toHaveAttribute("aria-label", /Post 7000/);
  await expect(page.getByTestId("chip-ib-days")).toContainText("Week");
  // Today leaves out what is 3 days old
  await page.getByTestId("chip-ib-days").click();
  await page.getByTestId("days-1").click();
  await expect(page).toHaveURL(/\/search\?span=day$/);
  await expect(pop.getByRole("heading", { name: "Popular today" })).toBeVisible();
  await expect.poll(() => searches(mock).at(-1)).toMatchObject({ orderby: "favs", dayslimit: "1" });
  await expect(page.locator('[data-post-id="7001"]')).toHaveCount(0);
  // a reload keeps the span, and Week leaves the address
  await page.reload();
  await expect(page.getByTestId("chip-ib-days")).toContainText("Today");
  await page.getByTestId("chip-ib-days").click();
  await page.getByTestId("days-7").click();
  await expect(page).toHaveURL(/\/search$/);
  // and typing takes Popular away
  await page.getByTestId("ib-search-text").fill("ot");
  await expect(pop).toHaveCount(0);
});

test("Popular with nothing for the span: Nothing popular today yet, and Week", async ({ page }) => {
  await setup(page, [{ id: 7001, artist: "Other_Artist", favs: 40, ageDays: 3 }]);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  await expect(cards(page).first()).toBeVisible();
  await page.getByTestId("chip-ib-days").click();
  await page.getByTestId("days-1").click();
  await expect(page.getByTestId("ib-popular-empty")).toContainText("Nothing popular today yet");
  await expect(page.getByTestId("ib-popular-wider")).toHaveText(/^Show this (week|month)$/);
  await page.getByTestId("ib-popular-wider").click();
  await expect(cards(page).first()).toBeVisible();
});

test.describe("every cause, by its words (UX §12)", () => {
  test("busy: asks us to slow down, counts 30 s, and Try now lifts the wait", async ({ page }) => {
    const mock = await setup(page);
    mock.override = (script) => (script === "search" ? { status: 429, body: { result: "busy" } } : null);
    await page.goto(`/ib-artist/${ARTIST}`);
    const panel = page.getByTestId("ib-state-busy");
    await expect(panel).toContainText("Inkbunny asked us to slow down");
    await expect(panel).toContainText(/Trying again in (30|29) s\./);
    // Inkbunny's own words, not e621's
    await expect(page.getByTestId("state-slow")).toHaveCount(0);
    mock.override = null;
    const before = Date.now();
    await panel.getByTestId("state-retry").click();
    await expect(cards(page).first()).toBeVisible({ timeout: 10_000 });
    // well inside the 30 s back-off the first answer started
    expect(Date.now() - before).toBeLessThan(15_000);
  });

  test("unreachable: Couldn't reach Inkbunny, Try again", async ({ page }) => {
    const mock = await setup(page);
    mock.override = (script) => (script === "search" ? { status: 502, body: { result: "upstream" } } : null);
    await page.goto(`/ib-artist/${ARTIST}`);
    const panel = page.getByTestId("ib-state-unreachable");
    await expect(panel).toContainText("Couldn't reach Inkbunny");
    mock.override = null;
    await panel.getByRole("button", { name: "Try again" }).click();
    await expect(cards(page).first()).toBeVisible();
  });

  test("off: Inkbunny isn't available right now, no button", async ({ page }) => {
    const mock = await setup(page);
    mock.override = () => ({ status: 503, body: { result: "off" } });
    await page.goto(`/ib-artist/${ARTIST}`);
    const panel = page.getByTestId("ib-state-off");
    await expect(panel).toContainText("Inkbunny isn't available right now");
    await expect(panel.getByRole("button")).toHaveCount(0);
  });

  test("a bug: Something went wrong, Try again", async ({ page }) => {
    const mock = await setup(page);
    mock.override = (script) => (script === "search" ? { status: 405, body: undefined } : null);
    // an empty 405 is the app's own mistake: the status goes to the console, the screen says it plainly
    page.on("console", () => {});
    await page.goto(`/ib-artist/${ARTIST}`);
    const panel = page.getByTestId("ib-state-bug");
    await expect(panel).toContainText("Something went wrong");
    await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("the per-visit cap: the feed ends on 'You've seen a lot from Inkbunny this visit', no button", async ({ page }) => {
    test.setTimeout(150_000);
    await setup(page, ibSubs(650).map((s) => ({ ...s, artist: ARTIST })));
    await page.goto(`/ib-artist/${ARTIST}`);
    await expect(cards(page).first()).toBeVisible();
    const end = page.getByTestId("ib-state-cap");
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(end).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 120_000, intervals: [500] });
    await expect(end).toContainText("You've seen a lot from Inkbunny this visit");
    await expect(end).toContainText("More next time.");
    await expect(end.getByRole("button")).toHaveCount(0);
    // the posts shown stay; e621's "That's everything" isn't said
    await expect(page.getByTestId("feed-end")).toHaveCount(0);
  });
});

test("a tag held on an Inkbunny card: Search opens Inkbunny's results, with spaces (UX §15)", async ({ page }) => {
  await setup(page);
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(cards(page).first()).toBeVisible();
  await cards(page).first().getByTestId("card-tag").first().click();
  const targets = page.getByTestId("tag-actions");
  await expect(targets).toBeVisible();
  // no Pin on Inkbunny
  await expect(page.getByTestId("tag-action-pin")).toHaveCount(0);
  await page.getByTestId("tag-action-search").click();
  await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox$/);
  await expect(ib(page)).toHaveAttribute("data-site", "ib");
  await expect(page.locator('[data-screen="results"]').getByTestId("post-card").first()).toBeVisible();
});

test("Favorites whose posts all need sign-in: the counted sentence, never 'hides their work'", async ({ page }) => {
  const mock = await setup(page, [{ id: 7500, artist: "Other_Artist", blocked: "guest" }]);
  mock.favorites = { "77": [7500] };
  await page.goto(`/ib-artist/${ARTIST}?s=favs`);
  await expect(page.getByTestId("ib-artist-empty")).toContainText("1 post needs you signed in to Inkbunny");
  await expect(page.getByTestId("ib-artist-guests")).toHaveCount(0);
});

test("Favorites of a name the lookup can't confirm: not 'hasn't favorited anything'; of one it knows is missing: no such artist", async ({ page }) => {
  const mock = await setup(page);
  mock.users = [{ id: "5", value: "Quiet_Person_Two" }];
  await page.goto("/ib-artist/Quiet_Person?s=favs");
  await expect(page.getByTestId("ib-artist-empty")).toContainText("Nothing here yet");
  await expect(page.getByTestId("ib-artist-empty")).not.toContainText("hasn’t favorited");
  mock.users = [];
  await page.goto("/ib-artist/Nobody_Here?s=favs");
  await expect(page.getByTestId("ib-artist-missing")).toBeVisible();
});

test("the end of a feed says what the ratings left out", async ({ page }) => {
  await setup(page, [
    { id: 6300, artist: "Mixed_Artist" },
    { id: 6301, artist: "Mixed_Artist", rating: 2 },
  ]);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search", JSON.stringify({ ratings: { s: true, q: true, e: false } })));
  await page.goto("/ib-artist/Mixed_Artist");
  await expect(page.getByTestId("feed-end")).toContainText("1 left out by your ratings");
});

test("a span tap changes Popular in place: the field isn't mounted again (no autofocus, no keyboard), the menu returns focus", async ({ page }) => {
  await setup(page, Array.from({ length: 40 }, (_, i) => ({ id: 5000 - i, artist: "Pop_Artist", favs: 100 - i })));
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  await expect(cards(page).first()).toBeVisible();
  // the same input element before and after: the screen wasn't mounted again
  await page.getByTestId("ib-search-text").evaluate((el) => void ((el as unknown as { __kept: number }).__kept = 1));
  await page.getByTestId("ib-search-text").blur();
  await page.getByTestId("chip-ib-days").click();
  await page.getByTestId("days-30").click();
  await expect(page).toHaveURL(/\/search\?span=month$/);
  await expect(page.getByRole("heading", { name: "Popular this month" })).toBeVisible();
  expect(await page.getByTestId("ib-search-text").evaluate((el) => (el as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).not.toBe("ib-search-text");
});

test("a pick replaces the word being typed, even after a space", async ({ page }) => {
  const mock = await setup(page);
  mock.keywords = [{ value: "foxy fan", count: 7 }];
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  await page.getByTestId("ib-search-text").fill("red fox ");
  await page.getByTestId("ib-suggest-keyword").first().click();
  await expect(page).toHaveURL(/text=red\+foxy\+fan$/);
});

// The check itself, run by hand on a page without the auto fixture: it must see the stray request and
// name it, so these prove the cause (a timeout or a setup error can't pass them, as with test.fail()).
plain.describe("the host check names a request to a host it shouldn't reach", () => {
  plain("a stranger", async ({ page }) => {
    const w = watchHosts(page);
    await setup(page);
    await page.route("https://stranger.example/**", (r) => r.abort());
    await page.goto(`/ib-artist/${ARTIST}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(hostProblems(w.hosts, false)).toEqual([]);
    // (the page's own CSP would stop a fetch from it: a navigation shows the host check what is asked)
    await page.goto("https://stranger.example/x").catch(() => {});
    expect(hostProblems(w.hosts, false)).toEqual(["stranger: stranger.example"]);
  });
  plain("e621 on an Inkbunny screen", async ({ page }) => {
    const w = watchHosts(page);
    await setup(page);
    await page.goto(`/ib-artist/${ARTIST}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(hostProblems(w.hosts, false)).toEqual([]);
    await page.evaluate(() => void fetch("https://e621.net/posts.json").catch(() => {}));
    await expect.poll(() => hostProblems(w.hosts, false)).toEqual(["e621 on an Inkbunny screen: e621.net"]);
    expect(hostProblems(w.hosts, true)).toEqual([]);
  });
});
