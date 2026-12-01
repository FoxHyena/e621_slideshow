import type { Page } from "@playwright/test";
import { IB_TEST_PASSWORD, IB_TEST_USER, ibOn, ibSignedIn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type MockPostSpec } from "./mock";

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
    { id: "80", value: "Otter_Inks" },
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

/** Three in the last two days (one Updated), then 27 older ones, as e2e/ib-following.spec.ts has it. */
const inboxSubs = (): IbMockSub[] => [
  { id: 9100, artist: A, unread: 0.1, favs: 12 },
  { id: 9101, artist: A, unread: 0.5, updated: true },
  { id: 9102, artist: "Otter_Inks", unread: 1.5 },
  ...Array.from({ length: 27 }, (_, i): IbMockSub => ({ id: 9000 - i, artist: "Otter_Inks", unread: 10 + i * 0.1, ageDays: 10 })),
  { id: 7000, artist: "Stranger" },
];

/** Scroll until a windowed row is in the DOM. */
async function reveal(page: Page, testId: string) {
  const el = page.getByTestId(testId).first();
  for (let i = 0; i < 40 && (await el.count()) === 0; i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(50);
  }
  await el.scrollIntoViewIfNeeded();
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
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
      await page.goto("/for-you");
      await page.getByTestId("chip-ib-days").click();
      await page.getByTestId("days-1").click();
      await page.getByTestId("ib-popular-empty").waitFor();
      await shot(page, tag, "31-popular-empty-day");
    });

    test("search, autocomplete, popular, results", async ({ page }) => {
      await setup(page);
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
      await page.goto("/for-you");
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "05-popular");
      await page.goto("/search");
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

    // ---------------------------------------------------------------------------------------------------
    // S2: signed in (Sources, the sign-in sheet, the inbox, the heart, watched artists, Favorites).
    // The made-up member and password come from ib-mock; the sheet is typed with them against the mock only.
    // ---------------------------------------------------------------------------------------------------
    const e621In = (page: Page) =>
      page.addInitScript(() => {
        if (!sessionStorage.getItem("seeded")) {
          sessionStorage.setItem("seeded", "1");
          localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
        }
      });
    const none = (page: Page) =>
      page.route("**/ib/api/search.php", async (route) => {
        if (!(route.request().postData() ?? "").includes("unread_submissions=yes")) return route.fallback();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
      });
    const toastUp = (page: Page) => page.locator("[data-sonner-toast]").first().waitFor();
    const openSheet = async (page: Page) => {
      await page.getByTestId("sources-ib-signin").click();
      await page.getByTestId("sheet-ib-sign-in").waitFor();
      await page.waitForTimeout(500);
    };

    test("S2 Sources: off, guest", async ({ page }) => {
      await setup(page, false);
      await page.goto("/settings/sources");
      await shot(page, tag, "40-sources-off", 600);
      await page.getByTestId("sources-ib-switch").check();
      await page.getByTestId("sources-ib-signin").waitFor();
      await shot(page, tag, "41-sources-on-signed-out", 600);
    });
    test("S2 Sources signed in", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await page.goto("/settings/sources");
      await page.getByTestId("sources-ib-account").waitFor();
      await shot(page, tag, "42-sources-signed-in", 600);
      await page.getByTestId("sources-ib-signout").click();
      await page.getByTestId("sources-ib-signout-confirm").waitFor();
      await shot(page, tag, "43-sources-sign-out-ask", 600);
    });
    test("S2 Sources Reading only", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock, IB_TEST_USER, null);
      await page.goto("/settings/sources");
      await page.getByTestId("sources-ib-reading").waitFor();
      await shot(page, tag, "44-sources-reading-only", 600);
    });
    test("S2 Sources off but still signed in", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: false })));
      await page.goto("/settings/sources");
      await shot(page, tag, "45-sources-off-signed-in", 800);
    });

    test("S2 sign-in sheet: empty, typing, busy and slow", async ({ page }) => {
      const mock = await setup(page);
      mock.loginDelay = 7500;
      await page.goto("/settings/sources");
      await openSheet(page);
      await shot(page, tag, "50-signin-empty", 300);
      await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
      await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
      await shot(page, tag, "51-signin-typed", 300);
      await page.getByTestId("ib-sign-in-remember").click();
      await shot(page, tag, "52-signin-remember-toggled", 300);
      await page.getByTestId("ib-sign-in-submit").click();
      await shot(page, tag, "53-signin-busy", 300);
      await page.getByTestId("ib-sign-in-slow").waitFor({ timeout: 8000 });
      await shot(page, tag, "54-signin-slow", 300);
    });
    const failing: [string, boolean, (m: IbMock) => void][] = [
      ["55-signin-wrong-password", false, () => {}],
      ["56-signin-busy", true, (m) => (m.override = (s) => (s === "login" ? { status: 429, body: { result: "busy" } } : null))],
      ["57-signin-unreachable", true, (m) => (m.override = (s) => (s === "login" ? { status: 502, body: { result: "upstream" } } : null))],
      ["58-signin-error-code", true, (m) => (m.override = (s) => (s === "login" ? { status: 200, body: { error_code: 5, error_message: "x" } } : null))],
      ["59-signin-off", true, (m) => (m.override = () => ({ status: 503, body: { result: "off" } }))],
    ];
    for (const [name, right, arrange] of failing) {
      test(`S2 sign-in sheet failure ${name}`, async ({ page }) => {
        const mock = await setup(page);
        arrange(mock);
        await page.goto("/settings/sources");
        await openSheet(page);
        await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
        await page.getByTestId("ib-sign-in-password").fill(right ? IB_TEST_PASSWORD : "not-the-password");
        await page.getByTestId("ib-sign-in-submit").click();
        await page.getByTestId("ib-sign-in-error").waitFor({ timeout: 25_000 });
        await shot(page, tag, name, 300);
      });
    }
    test("S2 sign-in: success toast", async ({ page }) => {
      await setup(page);
      await page.goto("/settings/sources");
      await openSheet(page);
      await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
      await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
      await page.getByTestId("ib-sign-in-submit").click();
      await toastUp(page);
      await shot(page, tag, "60-signin-success-toast", 400);
    });
    test("S2 sign-in: the Reading only toast", async ({ page }) => {
      const mock = await setup(page);
      mock.web = "robot";
      await page.goto("/settings/sources");
      await openSheet(page);
      await page.getByTestId("ib-sign-in-username").fill(IB_TEST_USER);
      await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
      await page.getByTestId("ib-sign-in-submit").click();
      await toastUp(page);
      await shot(page, tag, "61-signin-reading-only-toast", 400);
    });
    test("S2 Favorites signed out: the needs-sign-in block and the sheet over it", async ({ page, hosts }) => {
      hosts.allowE621();
      await setup(page);
      await page.goto("/favorites");
      await (async () => { await page.getByTestId("site-switch").click(); await page.getByTestId("site-ib").click(); })();
      await page.getByTestId("needs-sign-in").waitFor();
      await shot(page, tag, "62-favorites-ib-signed-out", 600);
      await page.getByTestId("ib-favorites-sign-in").click();
      await page.getByTestId("sheet-ib-sign-in").waitFor();
      await shot(page, tag, "63-favorites-sign-in-sheet", 700);
    });

    test("S2 Following inbox: the list, the divider, marked as seen", async ({ page }) => {
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      await page.goto("/following");
      await page.getByTestId("following-status").waitFor();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "70-inbox-top");
      await page.getByTestId("following-more").click();
      await shot(page, tag, "71-inbox-menu", 600);
      await page.keyboard.press("Escape");
      await reveal(page, "caught-up");
      await page.evaluate(() => document.querySelector("[data-testid=caught-up]")?.scrollIntoView({ block: "center" }));
      await shot(page, tag, "72-inbox-divider", 600);
      await page.evaluate(() => window.scrollBy(0, window.innerHeight + 200));
      await page.getByText("Marked as seen on this device").waitFor({ timeout: 10_000 });
      await shot(page, tag, "73-inbox-marked-as-seen-toast", 300);
    });
    test("S2 Following inbox: the pill and the Mark all sheet", async ({ page }) => {
      const subs = inboxSubs();
      const mock = await setup(page, false, subs);
      await ibSignedIn(page, mock);
      await page.goto("/following");
      await page.getByTestId("following-status").waitFor();
      subs.unshift({ id: 9300, artist: A, unread: 0 });
      await reveal(page, "caught-up");
      await page.evaluate(() => window.scrollBy(0, window.innerHeight + 200));
      await page.getByTestId("new-posts-pill").waitFor({ timeout: 20_000 });
      await shot(page, tag, "74-inbox-new-posts-pill", 300);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId("following-more").click();
      await page.getByTestId("following-mark-all").click();
      await page.getByTestId("sheet-mark-all").waitFor();
      await shot(page, tag, "75-inbox-mark-all-sheet", 600);
    });
    test("S2 Following: empty inbox", async ({ page }) => {
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      mock.watches = [
        { id: "11", name: "Otter_Inks" },
        { id: "12", name: A },
      ];
      await none(page);
      await page.goto("/following");
      await page.getByTestId("following-empty").waitFor();
      await shot(page, tag, "76-inbox-empty");
    });
    test("S2 Following: you don't watch anyone", async ({ page }) => {
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      mock.watches = [];
      await none(page);
      await page.goto("/following");
      await page.getByTestId("following-empty").waitFor();
      await shot(page, tag, "77-inbox-watching-no-one");
    });
    test("S2 Following: the inbox resting", async ({ page }) => {
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      mock.override = (s) => (s === "search" ? { status: 429, body: undefined } : null);
      await page.goto("/following");
      await page.getByText("Inkbunny asked us to slow down").first().waitFor({ timeout: 25_000 });
      await shot(page, tag, "78-inbox-resting");
    });
    test("S2 Following with e621: the chip", async ({ page, hosts }) => {
      hosts.allowE621();
      const e6 = await mockE621(page);
      e6.subscriptions = ["mock_artist"]; e6.lastSeen = 1140;
      const mock = await mockInkbunny(page, inboxSubs());
      await ibSignedIn(page, mock);
      await e621In(page);
      await page.goto("/following");
      await page.getByTestId("site-switch").waitFor();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "80-following-chip-e621");
      await (async () => { await page.getByTestId("site-switch").click(); await page.getByTestId("site-ib").click(); })();
      await page.getByTestId("following-status").waitFor();
      await shot(page, tag, "81-following-chip-inkbunny");
    });
    test("S2 e621's Following with the Sign in to Inkbunny row", async ({ page, hosts }) => {
      hosts.allowE621();
      const e6 = await mockE621(page);
      e6.subscriptions = ["mock_artist"]; e6.lastSeen = 1140;
      await mockInkbunny(page, inboxSubs());
      await ibOn(page);
      await e621In(page);
      await page.goto("/following");
      await page.getByTestId("ib-nag").waitFor();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "82-following-e621-ib-nag");
    });
    test("S2 signed out of both: the landing and the row", async ({ page, hosts }) => {
      hosts.allowE621();
      await mockE621(page);
      await mockInkbunny(page, inboxSubs());
      await ibOn(page);
      await page.goto("/following");
      await page.getByTestId("ib-nag").waitFor();
      await shot(page, tag, "83-following-signed-out-both-nag");
    });

    test("S2 the heart: filled, refused and robot toasts", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await page.goto(`/ib-artist/${A}`);
      const card = (n: number) => page.locator(`[data-testid="post-card"][data-post-id="${-(n * 10_000)}"]`);
      await card(8999).getByTestId("card-fav").click();
      await page.waitForTimeout(500);
      await shot(page, tag, "90-heart-filled");
      mock.fav = "refused";
      await card(8998).getByTestId("card-fav").click();
      await toastUp(page);
      await shot(page, tag, "91-heart-refused-toast", 1800);
      mock.fav = "robot";
      await page.reload();
      await card(8997).getByTestId("card-fav").click();
      await toastUp(page);
      await shot(page, tag, "92-heart-robot-toast", 1800);
    });
    test("S2 the heart: Reading only pill", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock, IB_TEST_USER, null);
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "93-heart-reading-only-pill");
    });
    test("S2 the heart: Reading only pill on a three-page card", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock, IB_TEST_USER, null);
      await page.goto(`/ib-artist/${A}`);
      const card = page.locator(`[data-testid="post-card"][data-post-id="${-(9000 * 10_000)}"]`);
      await card.waitFor();
      await card.scrollIntoViewIfNeeded();
      // the card's foot (tags, pages pill, the heart row) above the tab bar
      await card.evaluate((el) => {
        let p: HTMLElement | null = el.parentElement;
        while (p && p.scrollHeight <= p.clientHeight) p = p.parentElement;
        (p ?? document.scrollingElement)?.scrollBy(0, el.getBoundingClientRect().bottom - (innerHeight - 150));
      });
      await shot(page, tag, "95-heart-reading-only-three-pages");
    });
    test("S2 Hide favorited: nothing left", async ({ page }) => {
      const list: IbMockSub[] = [
        { id: 9100, artist: A, unread: 0.1 },
        { id: 9101, artist: A, unread: 0.5 },
      ];
      const mock = await setup(page, false, list);
      await ibSignedIn(page, mock);
      mock.faved.add(9100);
      mock.faved.add(9101);
      await page.goto("/following");
      await page.getByTestId("post-card").first().waitFor();
      await page.getByTestId("chip-hide-faved").click();
      await page.waitForTimeout(600);
      await shot(page, tag, "114-inbox-hide-favorited-empty");
    });
    test("S2 the heart signed out", async ({ page }) => {
      await setup(page);
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("post-card").first().waitFor();
      await page.getByTestId("post-card").first().getByTestId("card-fav").click();
      await toastUp(page);
      await shot(page, tag, "94-heart-signed-out-toast", 300);
    });

    test("S2 Artists › Following and the artist page", async ({ page, hosts }) => {
      hosts.allowE621();
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      mock.watches = [
        { id: "11", name: "Otter_Inks" },
        { id: "12", name: A },
        { id: "13", name: LONG },
      ];
      await page.goto("/artists");
      await page.getByTestId("ib-watch-row").first().waitFor();
      await shot(page, tag, "100-artists-following-watched");
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("ib-artist-count").waitFor();
      await page.waitForTimeout(800);
      await shot(page, tag, "101-artist-you-watch-them");
      await page.goto("/ib-artist/Otter_Inks");
      await page.getByTestId("ib-watch").waitFor({ timeout: 10_000 }).catch(() => {});
      await shot(page, tag, "102-artist-watch-on-inkbunny");
    });
    test("S2 Artists with nobody watched", async ({ page, hosts }) => {
      hosts.allowE621();
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await page.goto("/artists");
      await page.getByTestId("ib-watch-none").waitFor();
      await shot(page, tag, "103-artists-watch-none");
    });

    test("S2 Favorites: both chips, empty", async ({ page, hosts }) => {
      hosts.allowE621();
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      await e621In(page);
      mock.favorites["4242"] = [9100, 9101, 9102];
      await page.goto("/favorites");
      await page.getByTestId("site-switch").waitFor();
      await shot(page, tag, "110-favorites-e621-chip");
      await (async () => { await page.getByTestId("site-switch").click(); await page.getByTestId("site-ib").click(); })();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "111-favorites-inkbunny");
      mock.favorites["4242"] = [];
      await page.reload();
      await page.getByTestId("favorites-empty").waitFor();
      await shot(page, tag, "112-favorites-inkbunny-empty");
    });
    test("S2 Hide favorited on the inbox", async ({ page }) => {
      const mock = await setup(page, false, inboxSubs());
      await ibSignedIn(page, mock);
      mock.faved.add(9101);
      await page.goto("/following");
      await page.getByTestId("post-card").first().waitFor();
      await page.getByTestId("chip-hide-faved").click();
      await page.waitForTimeout(400);
      await shot(page, tag, "113-inbox-hide-favorited-on");
    });
    test("S2 Inkbunny's search: Your Inkbunny favorites", async ({ page, hosts }) => {
      hosts.allowE621();
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await e621In(page);
      mock.favorites["4242"] = [9000];
      await page.goto("/search");
      await page.evaluate(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
      await page.reload();
      await page.getByTestId("ib-open-favorites").waitFor();
      await shot(page, tag, "120-search-your-favorites");
    });
    test("S2 guest-blocked wells: signed out", async ({ page }) => {
      await setup(page);
      await page.goto("/ib-post/8000");
      await page.getByTestId("post-gate").waitFor();
      await shot(page, tag, "130-gate-signed-out");
      await page.goto("/ib-artist/Shy_Artist");
      await shot(page, tag, "131-guests-hidden-signed-out");
    });
    test("S2 guest-blocked post as a member", async ({ page }) => {
      const mock = await setup(page, false);
      await ibSignedIn(page, mock);
      await page.goto("/ib-post/8000");
      await shot(page, tag, "132-post-member");
    });

    // ---------------------------------------------------------------------------------------------------
    // S4: Both (Following and Favorites on e621 and Inkbunny together). Placeholder art only.
    // ---------------------------------------------------------------------------------------------------
    const DAY = 86_400_000;
    const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
    const H = (n: number) => n.toString(16).padStart(32, "0");
    const e6Favs = (): MockPostSpec[] => [
      { id: 5001, created_at: ago(0.5), artist: "e6_artist" },
      { id: 5002, created_at: ago(2), md5: H(9002), artist: "e6_artist" },
      { id: 5003, created_at: ago(4), artist: "e6_artist" },
    ];
    const ibFavs = (): IbMockSub[] => [
      { id: 9001, artist: A, ageDays: 1 },
      { id: 9002, artist: A, ageDays: 2.1, md5: [H(9002)] },
      { id: 9003, artist: A, ageDays: 3 },
      { id: 9004, artist: A, ageDays: 5, pages: 2, md5: [H(9004), H(9005)] },
    ];
    async function favSetup(page: Page) {
      const e6 = await mockE621(page, e6Favs());
      e6.favSearch = e6Favs().map(mockPost);
      const ib = await mockInkbunny(page, ibFavs());
      ib.favorites["4242"] = ibFavs().map((s) => s.id);
      await ibSignedIn(page, ib);
      await e621In(page);
      return { e6, ib };
    }
    async function folSetup(page: Page, o: { e6?: MockPostSpec[]; ib?: IbMockSub[] } = {}) {
      const e6 = await mockE621(
        page,
        o.e6 ?? [
          { id: 2003, created_at: ago(0.3), artist: "fox_artist", tags: ["solo"] },
          { id: 2002, created_at: ago(2), artist: "fox_artist", tags: ["solo"] },
          { id: 2001, created_at: ago(4), artist: "fox_artist", tags: ["solo"] },
        ],
      );
      e6.subscriptions = ["fox_artist"];
      e6.lastSeen = 2001;
      const ib = await mockInkbunny(
        page,
        o.ib ?? [
          { id: 9100, artist: A, unread: 0.1 },
          { id: 9101, artist: "Otter_Inks", unread: 1 },
          { id: 9102, artist: A, unread: 10, ageDays: 10 },
        ],
      );
      await ibSignedIn(page, ib);
      await e621In(page);
      return { e6, ib };
    }
    const inkCard = (page: Page) => page.locator('[data-testid="post-card"][data-post-id^="-"]').first();
    const inkIn = async (page: Page) => {
      const pill = page.getByTestId("new-posts-pill");
      await page.waitForFunction(() => document.querySelector('[data-testid="new-posts-pill"]') || [...document.querySelectorAll('[data-testid="post-card"]')].some((e) => Number(e.getAttribute("data-post-id")) < 0), null, { timeout: 15_000 });
      if (await pill.count()) await pill.click();
      await inkCard(page).waitFor();
    };
    const cardOf = (page: Page, id: number) => page.locator(`[data-testid="post-card"][data-post-id="${id}"]`);

    test("S4 Favorites on Both", async ({ page, hosts }) => {
      hosts.allowE621();
      await favSetup(page);
      await page.goto("/favorites");
      await inkCard(page).waitFor();
      await shot(page, tag, "200-both-favorites-top");
      await reveal(page, "post-also-ib");
      await page.evaluate(() => document.querySelector("[data-testid=post-also-ib]")?.scrollIntoView({ block: "center" }));
      await shot(page, tag, "201-both-favorites-also-on-inkbunny", 600);
      await page.evaluate(() => window.scrollTo(0, 0));
      await (async () => { await page.getByTestId("site-switch").click(); await page.getByTestId("site-ib").click(); })();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "202-favorites-chip-inkbunny");
      await (async () => { await page.getByTestId("site-switch").click(); await page.getByTestId("site-e6").click(); })();
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "203-favorites-chip-e621");
    });
    test("S4 Favorites on Both: Inkbunny missing, e621 missing", async ({ page, hosts }) => {
      hosts.allowE621();
      const { e6, ib } = await favSetup(page);
      ib.override = (s) => (s === "search" ? { status: 502, body: undefined } : null);
      await page.goto("/favorites");
      await page.getByTestId("both-row").waitFor({ timeout: 20_000 });
      await shot(page, tag, "210-both-favorites-inkbunny-missing");
      ib.override = null;
      e6.searchFails = (t) => t.includes("fav:");
      await page.getByTestId("both-retry").click();
      await page.getByTestId("both-row-e6").waitFor({ timeout: 20_000 });
      await shot(page, tag, "211-both-favorites-e621-missing");
    });
    test("S4 Favorites on Both: Inkbunny signed you out", async ({ page, hosts }) => {
      hosts.allowE621();
      const { ib } = await favSetup(page);
      ib.live.clear();
      await page.goto("/favorites");
      await page.getByText(/Inkbunny signed you out/).first().waitFor({ timeout: 20_000 });
      await shot(page, tag, "212-both-favorites-signed-out");
    });
    test("S4 Following on Both: New of both sites, the divider", async ({ page, hosts }) => {
      hosts.allowE621();
      await folSetup(page);
      await page.goto("/following");
      await inkIn(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, tag, "220-both-following-top");
      await page.getByTestId("following-more").click();
      await shot(page, tag, "221-both-following-menu", 600);
      await page.keyboard.press("Escape");
      await reveal(page, "caught-up");
      await page.evaluate(() => document.querySelector("[data-testid=caught-up]")?.scrollIntoView({ block: "center" }));
      await shot(page, tag, "222-both-following-divider", 600);
    });
    test("S4 Following on Both: Loading Inkbunny and the pill", async ({ page, hosts }) => {
      hosts.allowE621();
      await folSetup(page);
      await page.route("**/ib/api/search.php", async (route) => {
        await new Promise((r) => setTimeout(r, 12_000));
        await route.fallback();
      });
      await page.goto("/following");
      await page.getByText("Loading Inkbunny").first().waitFor({ timeout: 15_000 });
      await page.screenshot({ path: `${SHOTS}/${tag}-223-both-following-loading-inkbunny.png`, animations: "disabled" });
      await page.getByTestId("new-posts-pill").waitFor({ timeout: 30_000 });
      await shot(page, tag, "224-both-following-pill", 300);
    });
    test("S4 Following on Both: e621 follows no one", async ({ page, hosts }) => {
      hosts.allowE621();
      const { e6 } = await folSetup(page);
      e6.subscriptions = null;
      await page.goto("/following");
      await page.getByTestId("both-e6-none").waitFor({ timeout: 20_000 });
      await inkIn(page).catch(() => {});
      await shot(page, tag, "226-both-following-e621-follows-no-one");
    });
    test("S4 Following on Both: Inkbunny missing", async ({ page, hosts }) => {
      hosts.allowE621();
      const { ib } = await folSetup(page);
      ib.override = (s) => (s === "search" ? { status: 502, body: undefined } : null);
      await page.goto("/following");
      await page.getByTestId("both-row-ib").waitFor({ timeout: 20_000 });
      await shot(page, tag, "225-both-following-inkbunny-missing");
    });
    test("S4 Following on Both: Inkbunny signed you out", async ({ page, hosts }) => {
      hosts.allowE621();
      const { ib } = await folSetup(page);
      ib.live.clear();
      await page.goto("/following");
      await page.getByText(/Inkbunny signed you out/).first().waitFor({ timeout: 20_000 });
      await shot(page, tag, "213-both-following-signed-out");
    });
    test("S4 Following on Both: e621 missing", async ({ page, hosts }) => {
      hosts.allowE621();
      await folSetup(page);
      const down = (r: import("@playwright/test").Route) => r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "{}" });
      await page.route("https://e621.net/saved_searches**", down);
      await page.route("https://e621.net/tag_subscriptions.json**", down);
      await page.goto("/following");
      await page.getByTestId("both-row-e6").waitFor({ timeout: 20_000 });
      await shot(page, tag, "227-both-following-e621-missing");
    });
    test("S4 Following on Both: mark all as seen", async ({ page, hosts }) => {
      hosts.allowE621();
      await folSetup(page);
      await page.goto("/following");
      await inkIn(page);
      await page.getByTestId("following-more").click();
      await page.getByTestId("following-mark-all").click();
      await page.getByTestId("sheet-mark-all").waitFor();
      await shot(page, tag, "228-both-mark-all-sheet", 600);
      await page.getByTestId("mark-all-confirm").click();
      await toastUp(page);
      await shot(page, tag, "229-both-mark-all-toast", 300);
    });
    test("S4 the one heart on a matched post", async ({ page, hosts }) => {
      hosts.allowE621();
      const { e6 } = await folSetup(page, {
        e6: [
          { id: 2003, created_at: ago(0.3), artist: "fox_artist", md5: H(5001) },
          { id: 2001, created_at: ago(4), artist: "fox_artist" },
        ],
        ib: [
          { id: 9101, artist: A, unread: 1, md5: [H(5001)] },
          { id: 9100, artist: A, unread: 0.1, md5: [H(5002)] },
        ],
      });
      e6.posts.push(mockPost({ id: 3001, md5: H(5002), artist: "someone_else", tags: ["solo"] }));
      await page.goto("/following");
      await inkIn(page);
      await cardOf(page, 2003).waitFor();
      await shot(page, tag, "230-both-matched-post-heart-off");
      await cardOf(page, 2003).getByTestId("card-fav").click();
      await page.waitForTimeout(600);
      await shot(page, tag, "231-both-matched-post-heart-lit", 300);
    });
    test("S4 the one heart: partial success lines", async ({ page, hosts }) => {
      hosts.allowE621();
      const { ib } = await folSetup(page, {
        e6: [
          { id: 999, created_at: ago(0.3), artist: "fox_artist", md5: H(5001) },
          { id: 2001, created_at: ago(4), artist: "fox_artist" },
        ],
        ib: [{ id: 9101, artist: A, unread: 1, md5: [H(5001)] }, { id: 9102, artist: "Otter_Inks", unread: 0.1 }],
      });
      await page.goto("/following");
      await inkIn(page);
      // e621 refuses (a server error), Inkbunny takes it
      await page.route("https://e621.net/favorites.json**", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "{}" }) : r.fallback()));
      await cardOf(page, 999).getByTestId("card-fav").click();
      await page.locator("[data-sonner-toast]").filter({ hasText: /Favorite failed/ }).waitFor();
      await shot(page, tag, "232-both-heart-e621-refused", 600);
      // Inkbunny refuses
      ib.fav = "refused";
      await page.reload();
      await inkIn(page);
      await cardOf(page, 999).getByTestId("card-fav").click();
      await toastUp(page);
      await shot(page, tag, "233-both-heart-inkbunny-refused", 600);
    });
    test("S4 the one heart: Inkbunny half can't be sent", async ({ page, hosts }) => {
      hosts.allowE621();
      await folSetup(page, {
        e6: [
          { id: 2003, created_at: ago(0.3), artist: "fox_artist", md5: H(5001) },
          { id: 2001, created_at: ago(4), artist: "fox_artist" },
        ],
        ib: [{ id: 9101, artist: A, unread: 1, md5: [H(5001)] }, { id: 9102, artist: "Otter_Inks", unread: 0.1 }],
      });
      await page.goto("/following");
      await inkIn(page);
      await page.evaluate(() => {
        const k = "e6ss:v1:ib-creds";
        const c = JSON.parse(localStorage.getItem(k) ?? "{}");
        localStorage.setItem(k, JSON.stringify({ ...c, session: null }));
      });
      await page.reload();
      await inkIn(page).catch(() => {});
      await cardOf(page, 2003).getByTestId("card-fav").click().catch(() => {});
      await toastUp(page).catch(() => {});
      await shot(page, tag, "234-both-heart-reading-only-line", 600);
    });
    test("S4 Sources with Both's footnote", async ({ page, hosts }) => {
      hosts.allowE621();
      await favSetup(page);
      await page.goto("/settings/sources");
      await page.getByTestId("sources-ib-switch").waitFor();
      await shot(page, tag, "240-sources-both-footnote", 600);
    });
    test("S4 a matched post opened from Both", async ({ page, hosts }) => {
      hosts.allowE621();
      await favSetup(page);
      await page.goto("/favorites");
      await inkCard(page).waitFor();
      await cardOf(page, 5002).scrollIntoViewIfNeeded();
      await cardOf(page, 5002).locator("img").first().click();
      await page.waitForTimeout(1200);
      await shot(page, tag, "250-both-matched-post-opened");
      await page.goBack();
      await inkCard(page).waitFor();
      await inkCard(page).locator("img").first().click();
      await page.waitForTimeout(1200);
      await shot(page, tag, "251-both-inkbunny-post-opened");
    });
  });
}
