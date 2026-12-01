import type { Page } from "@playwright/test";
import { ibOn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Screenshots of the built Inkbunny guest screens for the S1 UX and design review rounds
 * (docs/inkbunny/GOAL.md §4: "screenshots of built screens at 375×812 and 1280"). Not a test: skipped
 * unless `E6_SHOTS` names a folder, then each screen is saved there as `<size>-<name>.png`.
 *
 *   E6_SHOTS=/some/folder E6_PORT=3631 pnpm e2e e2e/ib-shots.spec.ts --workers 2
 *
 * Synthetic data only (made-up names, the fixture picture), against the e2e mocks.
 */
const SHOTS = process.env.E6_SHOTS;
test.skip(!SHOTS, "set E6_SHOTS to a folder to take the screenshots");

const A = "Fox_Painter";
const LONG = "Extremely_Long_Username_That_Goes_On";
const BBCODE = "[b]Commission[/b] for a friend. [Part 1 of 3]\n\nSee [url=https://example.test/x]my page[/url] for more.";
const subs = (): IbMockSub[] => [
  { id: 9000, artist: A, pages: 3, favs: 120, description: BBCODE, keywords: ["red fox", "digital art", "commission"] },
  ...Array.from({ length: 23 }, (_, i) => ({ id: 8999 - i, artist: A, favs: 5 + i, pages: i % 5 === 0 ? 4 : 1 })),
  { id: 8970, artist: A, pages: 51, favs: 98_765 },
  { id: 8500, artist: A, scraps: true },
  { id: 8000, artist: "Shy_Artist", blocked: "guest" },
  { id: 8001, artist: "Close_Artist", blocked: "friends", pages: 2 },
  { id: 7000, artist: LONG, favs: 90, keywords: ["otter"] },
];

async function setup(page: Page, on = true, list: IbMockSub[] = subs()): Promise<IbMock> {
  await mockE621(page);
  const mock = await mockInkbunny(page, list);
  mock.users = [
    { id: "77", value: A },
    { id: "78", value: "Foxglove" },
    { id: "79", value: LONG },
  ];
  mock.favorites = { "77": [7000, 9000, 8970] };
  mock.keywords = [
    { value: "red fox", count: 123_456 },
    { value: "foxtail", count: 12 },
    { value: "fox", count: 1_234_567 },
  ];
  if (on) await ibOn(page);
  return mock;
}

const SIZES = [
  { tag: "375", viewport: { width: 375, height: 812 } },
  { tag: "1280", viewport: { width: 1280, height: 800 } },
];

/** Let the screen settle (pictures, the lane's pacing), then save it. A fixed wait is fine: not a test. */
async function shot(page: Page, tag: string, name: string, settle = 1500) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${SHOTS}/${tag}-${name}.png`, animations: "disabled" });
}

for (const { tag, viewport } of SIZES) {
  test.describe(tag, () => {
    test.use({ viewport });

    test("artist, favorites, scraps", async ({ page }) => {
      await setup(page);
      // the header wears the avatar once a post has brought it; wait for that, so one artist has one face in every shot
      const face = () => page.getByTestId("artist-hero").locator("img").waitFor();
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("post-card").first().waitFor();
      await face();
      await shot(page, tag, "01-artist-gallery");
      await page.goto(`/ib-artist/${A}?s=scraps`);
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "02-artist-scraps");
      await page.goto(`/ib-artist/${A}?s=favs`);
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "03-favorites-by-name");
      await page.goto(`/ib-artist/${LONG}`);
      await page.getByTestId("post-card").first().waitFor();
      await face();
      await shot(page, tag, "04-artist-long-name");
      // a user Inkbunny knows with nothing posted, and a name it doesn't know
      await page.goto("/ib-artist/Foxglove");
      await page.getByTestId("ib-artist-empty").waitFor();
      await shot(page, tag, "25-artist-empty");
      await page.goto("/ib-artist/Nobody_Here");
      await page.getByTestId("ib-artist-missing").waitFor();
      await shot(page, tag, "26-artist-not-found");
    });

    test("guest-blocked artist, the end-of-feed gap, Popular empty for a span", async ({ page }) => {
      // all older than a day, so Popular's "today" is empty
      await setup(page, true, [
        { id: 6001, artist: "Shy_Artist", blocked: "guest", ageDays: 5 },
        { id: 6002, artist: "Shy_Artist", blocked: "guest", ageDays: 5 },
        { id: 6100, artist: "Mixed_Artist", title: "Made-up Mixed", ageDays: 5 },
        { id: 6101, artist: "Mixed_Artist", blocked: "guest", ageDays: 5 },
        { id: 6102, artist: "Mixed_Artist", blocked: "guest", ageDays: 5 },
      ]);
      await page.goto("/ib-artist/Shy_Artist");
      await page.getByTestId("ib-artist-guests").waitFor();
      await shot(page, tag, "29-artist-guests-hidden");
      await page.goto("/ib-artist/Mixed_Artist");
      await page.getByTestId("feed-end").waitFor();
      // the end of the feed, its footnote above the tab bar
      await page.getByTestId("feed-end").scrollIntoViewIfNeeded();
      await page.evaluate(() => document.querySelector("[data-testid=feed-end]")?.scrollIntoView({ block: "center" }));
      await shot(page, tag, "30-end-of-feed-gap");
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
      await page.goto("/search?span=day");
      await page.getByTestId("ib-popular-empty").waitFor();
      await shot(page, tag, "31-popular-empty-day");
    });

    test("search, autocomplete, popular, results", async ({ page }) => {
      await setup(page);
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"ib"'));
      await page.goto("/search");
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "05-popular");
      await page.getByTestId("ib-search-text").fill("fox");
      // the keyword ask comes first, the artist ask about a second after it (the lane's pace)
      await page.getByTestId("ib-suggest-favs").waitFor({ timeout: 10_000 });
      await shot(page, tag, "06-autocomplete");
      await page.goto("/search?site=ib&text=red%20fox");
      await shot(page, tag, "07-results");
      await page.goto("/search?site=ib&text=zzzzzz");
      await shot(page, tag, "08-results-empty");
    });

    test("post page, its pages, blocked and missing", async ({ page }) => {
      await setup(page);
      await page.goto("/ib-post/9000/2");
      await shot(page, tag, "09-post-page");
      await page.getByTestId("post-more").click();
      await page.getByTestId("sheet-post").waitFor();
      await shot(page, tag, "27-post-page-menu");
      await page.goto("/ib-post/8000");
      await shot(page, tag, "10-post-guest-blocked");
      await page.goto("/ib-post/8001");
      await shot(page, tag, "11-post-friends-only");
      await page.goto("/ib-post/424242");
      await shot(page, tag, "12-post-missing");
    });

    test("comic, reader, viewer, Post info, player", async ({ page }) => {
      await setup(page);
      await page.goto("/ib-comic/8970");
      await shot(page, tag, "13-comic-51-pages");
      await page.goto("/ib-comic/8001");
      await shot(page, tag, "14-comic-friends-only");
      await page.goto("/ib-comic/9000?read=ib9000.1");
      await shot(page, tag, "15-reader");
      await page.goto("/ib-post/9000?view=ib9000.1");
      await shot(page, tag, "16-viewer");
      await page.keyboard.press("i");
      await shot(page, tag, "17-viewer-post-info");
      await page.goto(`/ib-artist/${A}?play=ib9000.0`);
      await shot(page, tag, "18-player");
    });

    test("busy, off, unreachable, and a cold link with Inkbunny off", async ({ page }) => {
      const mock = await setup(page);
      mock.override = (s) => (s === "search" || s === "submissions" ? { status: 429, body: { result: "busy" } } : null);
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("ib-state-busy").waitFor();
      await shot(page, tag, "19-busy-feed");
      await page.goto("/ib-comic/8970");
      await shot(page, tag, "20-busy-comic", 5000);
      mock.override = () => ({ status: 503, body: { result: "off" } });
      await page.goto("/ib-post/9001");
      await shot(page, tag, "21-off-post", 4000);
      mock.override = (s) => (s === "search" ? { status: 502, body: { result: "upstream" } } : null);
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("ib-state-unreachable").waitFor();
      await shot(page, tag, "22-unreachable-feed");
    });

    test("Inkbunny off: a cold post link, Settings", async ({ page }) => {
      await setup(page, false);
      await page.goto("/ib-post/9000");
      await shot(page, tag, "23-cold-link-inkbunny-off");
      await page.goto("/settings");
      await shot(page, tag, "24-settings");
      // a cold artist that isn't there: its Search turns Inkbunny on, with the toast
      await page.goto("/ib-artist/Nobody_Here");
      await page.getByTestId("ib-artist-missing").waitFor();
      await shot(page, tag, "32-cold-artist-not-found");
      await page.getByTestId("ib-artist-missing").getByRole("button", { name: "Search" }).click();
      await page.getByTestId("ib-search-text").waitFor();
      await shot(page, tag, "33-cold-artist-search-turned-on", 600);
    });
  });
}
