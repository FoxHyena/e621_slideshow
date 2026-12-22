import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, pickSite, siteIs, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621, type E621Mock, type MockPostSpec } from "./mock";

/**
 * Search on Both (S6; docs/inkbunny/UX.md §5, §18; DESIGN.md "Search follows the switch"; owner-locked 2026-12-01): plain words
 * to both sites, a minus hides on both, words only e621 has narrow its half and one line says so, the Order chip's two
 * words, one suggestion list with both counts, the field's mark and its words, one site failing, Play on the mixed feed, the share link, an
 * e621-only visitor. Against the mocks only; `test` is ib-mock's, which fails on a stray host.
 */

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** e621: newest first by its own order; Inkbunny: 9001 is newer than 9002 but 9002 is the more favorited. */
const e6Posts = (): MockPostSpec[] => [
  { id: 5001, created_at: ago(0.5), tags: ["fox"], artist: "e6_artist" },
  { id: 5002, created_at: ago(2.5), tags: ["fox"], artist: "e6_artist" },
  { id: 5003, created_at: ago(4), tags: ["fox", "comic"], artist: "e6_artist" },
];
const ibSubs = (): IbMockSub[] => [
  { id: 9001, artist: "Fox_Painter", ageDays: 1, favs: 5, keywords: ["fox"] },
  { id: 9002, artist: "Fox_Painter", ageDays: 3, favs: 50, keywords: ["fox"] },
  { id: 9003, artist: "Fox_Painter", ageDays: 5, favs: 20, keywords: ["fox", "comic"] },
];

// a tall window, so the feed's windowing leaves every card in the page
test.use({ viewport: { width: 700, height: 4000 } });
test.beforeEach(({ hosts }) => hosts.allowE621());

async function setup(page: Page, o: { e6?: MockPostSpec[]; ib?: IbMockSub[]; site?: "both" | "e6" | "ib"; ibOff?: boolean } = {}): Promise<{ e6: E621Mock; ib: IbMock }> {
  const e6 = await mockE621(page, o.e6 ?? e6Posts());
  const ib = await mockInkbunny(page, o.ib ?? ibSubs());
  if (!o.ibOff) {
    await ibOn(page);
    await siteIs(page, o.site ?? "both");
  }
  return { e6, ib };
}
const box = (page: Page) => page.getByTestId("both-search-text");
const shown = (page: Page) =>
  page.getByTestId("post-card").evaluateAll((els) =>
    els.map((e) => {
      const id = Number(e.getAttribute("data-post-id"));
      return id < 0 ? `ib${Math.floor(-id / 10_000)}` : `e${id}`;
    }),
  );
/** Search for this on Both, from Search itself. */
async function search(page: Page, text: string) {
  await page.goto("/search");
  await box(page).fill(text);
  await box(page).press("Enter");
  await expect(page).toHaveURL(/site=both/);
  await expect(page.getByTestId("query-pill")).toBeVisible();
}
const e6Tags = (e6: E621Mock) => e6.searches.map((s) => s.tags).filter((t) => !t.startsWith("md5:"));
const ibSearches = (ib: IbMock) => ib.calls.filter((c) => c.script === "search" && !c.fields.rid).map((c) => c.fields);

test("plain words go to both sites: e621 reads them as tags, Inkbunny as keywords; one feed, newest first across both", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "fox");
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9002", "e5003", "ib9003"]);
  expect(e6Tags(e6)).toContain("fox");
  expect(ibSearches(ib)[0]).toMatchObject({ text: "fox", keywords: "yes" });
  expect(page.url()).toContain("/search?site=both&text=fox");
  // no line: every word goes to both
  await expect(page.getByTestId("both-note")).toHaveCount(0);
  // the field in Results has no mark: the switch is on the bar again
  await expect(page.getByTestId("site-switch")).toBeVisible();
  await expect(page.getByTestId("query-pill").locator("[data-site-mark]")).toHaveCount(0);
  // the colours are Both's (navy and gold), Inkbunny's posts included
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
});

test("two plain words are both asked of both sites; e621 gets red_fox as typed, Inkbunny the space it stands for", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "red_fox otter");
  await expect.poll(() => ibSearches(ib).length).toBeGreaterThan(0);
  await expect.poll(() => e6Tags(e6)).toContain("red_fox otter");
  expect(ibSearches(ib)[0].text).toBe("red fox otter");
});

test("a minus hides on both: e621 gets it in the query, Inkbunny's posts that carry the keyword are hidden by the app", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "fox -comic");
  // e5003 and ib9003 carry `comic`: out. Inkbunny was never sent the minus
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9002"]);
  expect(e6Tags(e6)).toContain("fox -comic");
  expect(ibSearches(ib)[0].text).toBe("fox");
  // a minus alone is no extra line: it works on both sites
  await expect(page.getByTestId("both-note")).toHaveCount(0);
});

test("words only e621 has narrow e621 and one line under the chips names them; Inkbunny still shows its matches", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "fox score:>200 rating:s");
  await expect(page.getByTestId("both-note")).toHaveText("score:>200 and rating:s narrow e621 only. Inkbunny has no score.");
  await expect.poll(() => e6Tags(e6)).toContain("fox score:>200 rating:s");
  await expect.poll(() => ibSearches(ib).length).toBeGreaterThan(0);
  expect(ibSearches(ib)[0].text).toBe("fox");
  await expect.poll(async () => (await shown(page)).filter((s) => s.startsWith("ib")).length).toBe(3);
});

test("with one e621-only word the line is singular; a typed order: is not used, and the line says so", async ({ page }) => {
  const { e6 } = await setup(page);
  await search(page, "fox ~wolf order:score");
  await expect(page.getByTestId("both-note")).toHaveText("~wolf narrows e621 only. Inkbunny doesn't read it. order:score isn't used on Both: the Order chip sorts both sites.");
  // the order: word never reaches e621
  expect(e6Tags(e6).some((t) => t.includes("order:score"))).toBe(false);
  expect(e6Tags(e6)).toContain("fox ~wolf");
});

test("no plain word: Inkbunny has nothing to search, and the line says so (no empty text is asked of it)", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "rating:s");
  await expect(page.getByTestId("both-note")).toContainText("Inkbunny needs a plain word to search.");
  await expect.poll(() => e6Tags(e6)).toContain("rating:s");
  expect(ibSearches(ib)).toHaveLength(0);
});

test("the Order chip: Newest and Most favorited, no score; in Most favorited the sites take turns, each in its own order", async ({ page }) => {
  const { e6, ib } = await setup(page);
  await search(page, "fox");
  await expect(page.getByTestId("chip-ib-order")).toHaveText("Newest");
  await page.getByTestId("chip-ib-order").click();
  await expect(page.getByTestId("sheet-ib-order").locator('[data-testid^="order-"]')).toHaveText(["Newest", "Most favorited"]);
  await page.getByTestId("order-pop").click();
  await expect(page).toHaveURL(/o=pop/);
  await expect(page.getByTestId("chip-ib-order")).toHaveText("Most favorited");
  // e621 first (its own order), then Inkbunny's most favorited (9002 has 50), and so on
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9002", "e5002", "ib9003", "e5003", "ib9001"]);
  expect(e6Tags(e6)).toContain("fox order:favcount");
  expect(ibSearches(ib).some((f) => f.orderby === "favs")).toBe(true);
  // back to Newest: by upload time again, e621 asked in its default order
  await page.getByTestId("chip-ib-order").click();
  await page.getByTestId("order-new").click();
  await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9002", "e5003", "ib9003"]);
});

test("one list of suggestions for both sites: a word both have is one row with both counts; artist rows end 'artist on e621' / 'artist on Inkbunny'", async ({ page }) => {
  const { e6, ib } = await setup(page);
  ib.keywords = [
    { value: "fox species", count: 4100 },
    { value: "foxy", count: 310 },
  ];
  ib.users = [{ id: "5", value: "foxmoss" }];
  await page.goto("/search");
  await box(page).fill("fox");
  const list = page.getByTestId("both-suggest");
  await expect(list).toBeVisible();
  const words = list.getByTestId("both-suggest-word");
  // e621's `fox_species` (123,456 posts) is Inkbunny's "fox species" too: one row, both counts
  const both = words.filter({ hasText: "fox species" });
  await expect(both).toHaveCount(1);
  await expect(both.locator('[data-site="e6"]')).toHaveText("e621 123k");
  await expect(both.locator('[data-site="ib"]')).toHaveText("Inkbunny 4.1k");
  // e621's own word shows its count alone, an Inkbunny keyword its own
  await expect(words.filter({ hasText: "canine" }).locator('[data-site="ib"]')).toHaveCount(0);
  await expect(words.filter({ hasText: "foxy" }).locator('[data-site="e6"]')).toHaveCount(0);
  await expect(words.filter({ hasText: "foxy" }).locator('[data-site="ib"]')).toHaveText("Inkbunny 310");
  // artists say which site
  await expect(list.getByTestId("both-suggest-artist-e6")).toContainText("artist on e621");
  await expect(list.getByTestId("both-suggest-artist-ib")).toContainText("foxmoss");
  await expect(list.getByTestId("both-suggest-artist-ib")).toContainText("artist on Inkbunny");
  expect(e6.autocompleteQueries).toContain("fox");
  // a word picked takes the place of the word being typed
  await both.click();
  await expect(box(page)).toHaveValue("fox_species ");
  await expect(list).toHaveCount(0);
});

test("an Inkbunny artist row opens their page on Inkbunny", async ({ page }) => {
  const { ib } = await setup(page);
  ib.users = [{ id: "5", value: "foxmoss" }];
  await page.goto("/search");
  await box(page).fill("fox");
  await page.getByTestId("both-suggest-artist-ib").click();
  await expect(page).toHaveURL(/\/ib-artist\/foxmoss/);
});

test("autocomplete keeps to Inkbunny's lane: a burst of typing is one ask a site, after a pause, never per keystroke", async ({ page }) => {
  const { e6, ib } = await setup(page);
  ib.keywords = [{ value: "foxes", count: 12 }];
  await page.goto("/search");
  await box(page).pressSequentially("foxes", { delay: 30 });
  await expect(page.getByTestId("both-suggest")).toBeVisible();
  await expect.poll(() => ib.calls.filter((c) => c.script === "search_autosuggest").length).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  const kw = ib.calls.filter((c) => c.script === "search_autosuggest");
  expect(kw).toHaveLength(1);
  expect(kw[0].fields.keyword).toBe("foxes");
  expect(e6.autocompleteQueries).toEqual(["foxes"]);
  // names are asked only while the field holds one word
  await box(page).press("End");
  await page.keyboard.type(" otter");
  await expect.poll(() => e6.autocompleteQueries.at(-1)).toBe("otter");
  expect(ib.calls.filter((c) => c.script === "username_autosuggest").every((c) => c.fields.username === "foxes")).toBe(true);
});

test("the field wears the side's mark where the magnifier was, and its empty words say what it takes", async ({ page }) => {
  await setup(page, { site: "e6" });
  await page.goto("/search");
  const tags = page.getByTestId("search-tags");
  await expect(tags).toHaveAttribute("placeholder", "Search tags");
  await expect(page.locator('.field6 [data-site-mark="e6"]')).toBeVisible();
  await pickSite(page, "ib");
  await expect(page.getByTestId("ib-search-text")).toHaveAttribute("placeholder", "Search keywords");
  await expect(page.locator('.field6 [data-site-mark="ib"]')).toBeVisible();
  await pickSite(page, "both");
  await expect(box(page)).toHaveAttribute("placeholder", "Search both");
  await expect(page.locator('.field6 [data-site-mark="both"]')).toBeVisible();
  // 20 wide, where the magnifier (18) was
  const m = (await page.locator('.field6 [data-site-mark="both"]').boundingBox())!;
  expect(m.width).toBe(20);
});

test("with Inkbunny off the field has its magnifier and no mark; nothing of Both is there", async ({ page }) => {
  await setup(page, { ibOff: true });
  await page.goto("/search");
  await expect(page.getByTestId("search-tags")).toBeVisible();
  await expect(page.locator(".field6 [data-site-mark]")).toHaveCount(0);
  await expect(page.getByTestId("both-search-text")).toHaveCount(0);
  await expect(page.getByTestId("search-site")).toHaveCount(0);
});

test("Search no longer asks which site on Both, and the old saved answer is ignored", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
  await page.goto("/search");
  await expect(box(page)).toBeVisible();
  await expect(page.getByTestId("search-site")).toHaveCount(0);
  await expect(page.getByTestId("ib-search-text")).toHaveCount(0);
});

test("Recent on Both is its own list: Both's searches, kept apart from e621's tags and Inkbunny's keywords", async ({ page }) => {
  await setup(page);
  await search(page, "fox -comic");
  await page.goto("/search");
  await expect(page.locator("#recent-h")).toHaveText("Recent on Both");
  await expect(page.getByTestId("both-recent-search")).toHaveText("fox · -comic");
  const kept = await page.evaluate(() => ({ both: localStorage.getItem("e6ss:v1:both-history"), e6: localStorage.getItem("e6ss:v1:history"), ib: localStorage.getItem("e6ss:v1:ib-history") }));
  expect(kept.both).toContain("fox -comic");
  expect(kept.e6).toBeNull();
  expect(kept.ib).toBeNull();
  // a tap searches again, on Both
  await page.getByTestId("both-recent-search").click();
  await expect(page).toHaveURL(/site=both&text=fox\+-comic/);
  // on eLicks21 Search's Recent is e621's own list, empty here
  await page.goto("/search");
  await pickSite(page, "e6");
  await expect(page.getByTestId("both-recent-search")).toHaveCount(0);
  await expect(page.getByTestId("recent-search")).toHaveCount(0);
});

test("one site failing is a row above the other's posts: e621's, then Inkbunny's", async ({ page }) => {
  const { e6, ib } = await setup(page);
  ib.override = (script) => (script === "search" ? { status: 500, body: undefined } : null);
  await search(page, "fox");
  await expect(page.getByTestId("both-row-ib")).toBeVisible();
  await expect(page.getByTestId("both-row-e6")).toHaveCount(0);
  await expect.poll(() => shown(page)).toEqual(["e5001", "e5002", "e5003"]);
  // e621 failing instead
  ib.override = null;
  e6.searchFails = (tags) => tags.includes("fox");
  await page.reload();
  await expect(page.getByTestId("both-row-e6")).toContainText("e621 posts are missing");
  await expect.poll(() => shown(page)).toEqual(["ib9001", "ib9002", "ib9003"]);
});

test("both sites matching nothing is one empty state that names the words", async ({ page }) => {
  await setup(page, { e6: [], ib: [] });
  await search(page, "fox");
  await expect(page.getByTestId("both-results-empty")).toContainText("Neither site has anything for “fox”.");
});

test("Play plays the mixed results, each site's posts in turn", async ({ page }) => {
  await setup(page);
  await search(page, "fox");
  await expect.poll(() => shown(page)).toHaveLength(6);
  await page.getByTestId("play-fab").click();
  const player = page.getByTestId("player");
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute("data-post-id", "5001");
  await page.keyboard.press("ArrowRight");
  await expect(player).toHaveAttribute("data-post-id", String(-9001 * 10_000));
  await page.keyboard.press("ArrowRight");
  await expect(player).toHaveAttribute("data-post-id", "5002");
  // the colours stay Both's while it plays
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
});

test("a share link round-trips: the page's own address, chips and all, opens the same search", async ({ page }) => {
  const { e6 } = await setup(page);
  await search(page, "fox -comic score:>1");
  await page.getByTestId("chip-ib-order").click();
  await page.getByTestId("order-pop").click();
  await expect(page).toHaveURL(/o=pop/);
  const url = page.url();
  expect(new URL(url).searchParams.get("text")).toBe("fox -comic score:>1");
  // the menu's Copy share link writes the same address
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("copy-share-link").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  if (copied) expect(copied).toBe(url);
  // opened fresh (a cold load): the same screen, the same line, the same feed
  e6.searches.length = 0;
  await page.goto(url);
  await expect(page.getByTestId("query-pill")).toContainText("fox · -comic · score:>1");
  await expect(page.getByTestId("chip-ib-order")).toHaveText("Most favorited");
  await expect(page.getByTestId("both-note")).toContainText("score:>1 narrows e621 only");
  await expect.poll(() => shown(page)).toContain("e5001");
  expect(e6Tags(e6)).toContain("fox -comic score:>1 order:favcount");
});

test.describe("a visitor without Inkbunny", () => {
  test("opening a Both link gets e621's half: its tags, Media and Most favorited as e621's order; Inkbunny is never asked", async ({ page }) => {
    const { e6, ib } = await setup(page, { ibOff: true });
    await page.goto("/search?site=both&text=fox+-comic+score%3A%3E1+order%3Ascore&o=pop");
    await expect(page.getByTestId("query-pill")).toContainText("fox");
    await expect.poll(() => shown(page)).toEqual(["e5001", "e5002"]);
    // the e621 query: its words, no order:score (the chip's order is the one), the favorites order
    expect(e6Tags(e6)).toContain("fox -comic score:>1 order:favcount");
    expect(ib.calls).toHaveLength(0);
    // an ordinary e621 Results screen
    await expect(page.getByTestId("both-note")).toHaveCount(0);
  });

  test("with Inkbunny turned on but the switch on eLicks21, the same link is still Both's: the switch says Both there, and your pick is kept", async ({ page }) => {
    await setup(page, { site: "e6" });
    await page.goto("/search?site=both&text=fox");
    await expect.poll(() => shown(page)).toEqual(["e5001", "ib9001", "e5002", "ib9002", "e5003", "ib9003"]);
    // the switch never contradicts the page (DECISIONS 2026-12-21); a page that follows it shows your pick again
    await expect(page.getByTestId("site-switch")).toHaveAttribute("data-site-is", "both");
    await page.getByTestId("tab-following").click();
    await expect(page.getByTestId("site-switch")).toHaveAttribute("data-site-is", "e6");
    expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:site"))).toBe('"e6"');
  });
});

test.describe("the guest session is warmed as Search on Both opens", () => {
  test("login and the rating start on opening, and the first suggestion call is not queued behind them", async ({ page }) => {
    const { ib } = await setup(page);
    ib.keywords = [{ value: "foxes", count: 12 }];
    // a slow login (as on a first visit): without the warm-up the first autosuggest would wait for it
    ib.loginDelay = 1500;
    await page.goto("/search");
    await expect(box(page)).toBeVisible();
    await expect.poll(() => ib.calls.map((c) => c.script).filter((s) => s === "login" || s === "userrating"), { timeout: 8000 }).toEqual(["login", "userrating"]);
    // nothing but the session was asked for before anything was typed
    expect(ib.calls.filter((c) => c.script !== "login" && c.script !== "userrating")).toHaveLength(0);
    await page.waitForTimeout(1300);
    const t0 = Date.now();
    await box(page).fill("fox");

    await expect.poll(() => ib.calls.some((c) => c.script === "search_autosuggest")).toBe(true);
    const delay = Date.now() - t0;
    console.log(`first Inkbunny suggestion call ${delay} ms after typing (login delay 1500 ms)`);
    // the debounce (250 ms) and a little: not a login's 1.5 s on top
    expect(delay).toBeLessThan(1900); // without the warm-up it is about 2.7 s here; poll steps are coarse
    // one session, not a second login for the autosuggest
    expect(ib.calls.filter((c) => c.script === "login")).toHaveLength(1);
  });

  test("no warm-up on eLicks21's Search", async ({ page }) => {
    const { ib } = await setup(page, { site: "e6" });
    await page.goto("/search");
    await expect(page.getByTestId("search-tags")).toBeVisible();
    await page.waitForTimeout(800);
    expect(ib.calls).toHaveLength(0);
  });

  test("no warm-up with Inkbunny off", async ({ page }) => {
    const { ib } = await setup(page, { ibOff: true });
    await page.goto("/search");
    await expect(page.getByTestId("search-tags")).toBeVisible();
    await page.waitForTimeout(800);
    expect(ib.calls).toHaveLength(0);
  });

  test("signed in, nothing is started: the member's session is there", async ({ page }) => {
    const { ib } = await setup(page);
    await ibSignedIn(page, ib);
    await page.goto("/search");
    await expect(box(page)).toBeVisible();
    await page.waitForTimeout(800);
    expect(ib.calls.filter((c) => c.script === "login")).toHaveLength(0);
  });
});
