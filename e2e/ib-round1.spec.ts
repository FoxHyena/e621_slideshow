import { test as plain, type Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, switchTold, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The S1 UX and design round 1 fixes (docs/inkbunny/REVIEWS.md "S1 UX and design round 1"): which site the footnote
 * says (UX §0.3), the number alone in mono (DESIGN "The Two Voices Rule"), Post info's keywords and file, the failure
 * and blocked blocks (DESIGN "States"), the comic page's words and columns, the cold link's row and the player's
 * comic capsule. Synthetic data only; every Inkbunny test runs under the host check of `./ib-mock`.
 */
const A = "Fox_Painter";
const subs = (): IbMockSub[] => [
  { id: 9000, artist: A, pages: 3, comic: true, title: "Made-up Tale", description: "A made-up story.", keywords: ["red fox", "digital art"] },
  { id: 8999, artist: A, title: "Quiet Set", pages: 2 },
  { id: 8001, artist: "Close_Artist", blocked: "friends", pages: 2, comic: true },
  { id: 8000, artist: "Shy_Artist", blocked: "guest" },
  ...Array.from({ length: 5 }, (_, i) => ({ id: 8990 - i, artist: A })),
];

async function setup(page: Page, on = true) {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  // the once-ever welcome is the switch spec's; these are about the ordinary toast
  await switchTold(page);
  if (on) await ibOn(page);
  return mock;
}
const cards = (page: Page) => page.getByTestId("post-card");

test.describe("which site, quietly (UX §0.3)", () => {
  test("an Inkbunny card's footnote starts with a bold Inkbunny, and only the number is mono", async ({ page }) => {
    await setup(page);
    await page.goto(`/ib-artist/${A}`);
    const when = cards(page).first().locator(".post-when");
    await expect(when).toBeVisible();
    await expect(when).toContainText(/^Inkbunny · .+ · #9000$/);
    await expect(when.getByTestId("post-site")).toHaveText("Inkbunny");
    expect(await when.getByTestId("post-site").evaluate((n) => getComputedStyle(n).fontWeight)).toBe("700");
    // the number is the mono span; a feed card leaves "page 1 of 3" to its pill
    await expect(when.locator(".post-id")).toHaveText("#9000");
    expect(await when.locator(".post-id").evaluate((n) => getComputedStyle(n).fontFamily)).toMatch(/mono|Menlo/i);
    expect(await when.evaluate((n) => getComputedStyle(n).fontFamily)).not.toMatch(/mono|Menlo/i);
  });

  test("the post page's header says Inkbunny too, and its artist is in the username's own case", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000/2");
    const when = cards(page).first().locator(".post-when");
    await expect(when).toContainText(/^Inkbunny · .+ · #9000 · page 2 of 3$/);
    await expect(cards(page).first().getByTestId("card-artist")).toHaveText("Fox Painter");
    await expect(page.getByTestId("post-tag").filter({ hasText: "Fox Painter" })).toHaveCount(1);
  });

  test("the viewer's bar and Post info say Inkbunny; keywords are 'Keywords'; the file is the full one, as on the page", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000?view=ib9000.1");
    const viewer = page.getByTestId("viewer");
    await expect(viewer.locator(".post-time")).toContainText(/^Inkbunny · .+ · #9000$/);
    await expect(viewer.locator(".post-name").first()).toContainText("Fox Painter");
    await viewer.getByTestId("info-button").click();
    const info = page.getByTestId("sheet-info");
    await expect(info.getByTestId("info-line")).toContainText(/^Inkbunny · \S+ · #9000 · page 2 of 3$/);
    await expect(info.getByTestId("info-line").locator(".post-id")).toHaveText("#9000");
    await expect(info.getByRole("region", { name: "Keywords" })).toBeVisible();
    await expect(info.getByRole("region", { name: "General" })).toHaveCount(0);
    await expect(info.locator(".info-foot small")).toContainText("1600 × 1200 · PNG");
  });

  test("the player's bar says Inkbunny", async ({ page }) => {
    await setup(page);
    await page.goto(`/ib-artist/${A}?play=ib9000.0`);
    await expect(page.getByTestId("player").locator(".post-time")).toContainText(/^Inkbunny · .+ · #9000$/);
  });

  test("a Pictures-only Inkbunny post's footnote has no page words", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/8990");
    await expect(cards(page).first().locator(".post-when")).toContainText(/^Inkbunny · .+ · #8990$/);
  });
});

plain.describe("an e621 card names its site only while Inkbunny is on (UX §0.3)", () => {
  const feed = async (page: Page, on: boolean) => {
    const mock = await mockE621(page, Array.from({ length: 4 }, (_, i) => ({ id: 900 - i, artist: "fox_artist" })));
    mock.subscriptions = ["fox_artist"];
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    if (on) await ibOn(page);
    await page.goto("/following");
    await expect(cards(page).first()).toBeVisible();
  };

  plain("with Inkbunny off the footnote is exactly as before: no 'e621 ·'", async ({ page }) => {
    await feed(page, false);
    const when = cards(page).first().locator(".post-when");
    await expect(when).toContainText(/#900$/);
    await expect(when).not.toContainText("e621");
    await expect(when.getByTestId("post-site")).toHaveCount(0);
  });

  plain("with Inkbunny on it says e621 · ", async ({ page }) => {
    await feed(page, true);
    await expect(cards(page).first().locator(".post-when")).toContainText(/e621 · .+ · #900$/);
  });
});

test.describe("the failure and blocked blocks (DESIGN 'States')", () => {
  test("Open on Inkbunny is a quiet 44 button with its 18 icon inline, in the panel's actions, 4 under Try again", async ({ page }) => {
    const mock = await setup(page);
    mock.override = (s) => (s === "submissions" ? { status: 502, body: { result: "upstream" } } : null);
    await page.goto("/ib-post/9001");
    const err = page.getByTestId("ib-ask-failed");
    await expect(err).toContainText("Couldn't reach Inkbunny");
    await expect(err).toContainText("Inkbunny didn't answer.");
    await expect(err).not.toContainText("Your feed is fine");
    const acts = err.locator(".state-acts");
    const out = acts.getByTestId("open-on-inkbunny");
    const retry = acts.getByTestId("state-retry");
    const [o, r, i] = [(await out.boundingBox())!, (await retry.boundingBox())!, (await out.locator("svg").boundingBox())!];
    expect(o.height).toBe(44);
    // 4 under the main action (its lip is part of its look, not its box)
    expect(Math.round(o.y - (r.y + r.height))).toBe(4);
    expect([i.width, i.height]).toEqual([18, 18]);
    // the icon is inline with the words, not stacked over them
    const t = await out.evaluate((n) => {
      const range = document.createRange();
      range.selectNodeContents(n.lastChild!);
      return range.getBoundingClientRect().y;
    });
    expect(Math.abs(t + 8 - (i.y + 9))).toBeLessThan(10);
    await expect(out).toHaveCSS("align-items", "center");
  });

  test("with Inkbunny off it is the only action", async ({ page }) => {
    const mock = await setup(page);
    mock.override = () => ({ status: 503, body: { result: "off" } });
    await page.goto("/ib-post/9001");
    const acts = page.getByTestId("ib-ask-failed").locator(".state-acts");
    await expect(acts.locator("a, button")).toHaveCount(1);
    await expect(acts.getByTestId("open-on-inkbunny")).toHaveAttribute("href", "https://inkbunny.net/s/9001");
  });

  test("at 1280 the post page's and the comic page's failure panel stay in the 600 column", async ({ page }) => {
    const mock = await setup(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    mock.override = (s) => (s === "submissions" ? { status: 502, body: { result: "upstream" } } : null);
    for (const url of ["/ib-post/9001", "/ib-comic/9000"]) {
      await page.goto(url);
      const panel = page.getByTestId("ib-ask-failed").locator(".state-panel");
      await expect(panel).toBeVisible();
      expect((await panel.boundingBox())!.width).toBeLessThanOrEqual(600);
    }
  });

  test("the artist page's busy, unreachable and off panels offer Open on Inkbunny: the artist's page", async ({ page }) => {
    const mock = await setup(page);
    for (const [status, body, testId] of [
      [429, { result: "busy" }, "ib-state-busy"],
      [502, { result: "upstream" }, "ib-state-unreachable"],
      [503, { result: "off" }, "ib-state-off"],
    ] as const) {
      mock.override = (s) => (s === "search" ? { status, body } : null);
      await page.goto(`/ib-artist/${A}`);
      const panel = page.getByTestId(testId);
      await expect(panel).toBeVisible();
      await expect(panel.locator(".state-acts").getByTestId("open-on-inkbunny")).toHaveAttribute("href", "https://inkbunny.net/Fox_Painter");
    }
  });
});

test.describe("the comic page", () => {
  test("its words: 'Comic · N pages' when Inkbunny types it a Comic, else 'N pages'; no invented Read button", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/9000");
    await expect(page.getByTestId("comic-sub")).toHaveText(/^Comic · 3 pages · posted .+ ago$/);
    await expect(page.getByTestId("comic-artist")).toContainText("Fox Painter");
    await page.goto("/ib-comic/8999");
    await expect(page.getByTestId("comic-sub")).toHaveText(/^2 pages · posted .+ ago$/);
    await expect(page.getByTestId("comic-sub")).not.toContainText("series");
  });

  test("friends-only: one state block at the top of the pages column, one Open on Inkbunny, spaced from the artist", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ib-comic/8001");
    const blocked = page.getByTestId("ib-blocked");
    await expect(blocked).toContainText("Only the artist's friends can see this");
    await expect(page.getByTestId("open-on-inkbunny")).toHaveCount(1);
    await expect(page.getByTestId("comic-ib")).toHaveCount(0);
    const [b, side] = [(await blocked.boundingBox())!, (await page.getByTestId("comic-artist").boundingBox())!];
    // in the left (main) column, clear of the side column; nothing is reachable, so no pages under it
    expect(b.x + b.width).toBeLessThanOrEqual(side.x);
    await expect(page.getByTestId("comic-pages")).toHaveCount(0);
    // and on a phone it is spaced from the artist card above it
    await page.setViewportSize({ width: 375, height: 812 });
    const [b2, s2] = [(await blocked.boundingBox())!, (await page.getByTestId("comic-artist").boundingBox())!];
    expect(b2.y - (s2.y + s2.height)).toBeGreaterThanOrEqual(16);
  });

  test("at 1280 the side column's top lines up with the first row of pages", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ib-comic/9000");
    await expect(page.getByTestId("comic-tile").first()).toBeVisible();
    const [tile, artist] = [(await page.getByTestId("comic-tile").first().boundingBox())!, (await page.getByTestId("comic-artist").locator("xpath=ancestor::div[contains(@class,'comic-artist')]").boundingBox())!];
    expect(Math.abs(tile.y - artist.y)).toBeLessThanOrEqual(1);
  });

  test("at 1280 the player's comic capsule keeps its title; the hint gives way", async ({ page }) => {
    await setup(page, true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/ib-artist/${A}?play=ib9000.0`);
    const pill = page.getByTestId("slide-comic");
    await expect(pill).toBeVisible();
    const clipped = await pill.locator("b").evaluate((n) => n.scrollWidth > n.clientWidth);
    expect(clipped).toBe(false);
  });
});

test.describe("a cold link (UX §13)", () => {
  test("on a phone the Show Inkbunny row is straight under the picture, with the short line", async ({ page }) => {
    await setup(page, false);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/ib-post/9000");
    const row = page.getByTestId("ib-show-row");
    await expect(row).toContainText("Its posts and search join your feeds.");
    const [card, r] = [(await cards(page).first().boundingBox())!, (await row.boundingBox())!];
    expect(r.y - (card.y + card.height)).toBeLessThanOrEqual(24);
    expect(r.y).toBeLessThan(812);
    // a computer keeps it in the side column
    await page.setViewportSize({ width: 1280, height: 800 });
    const side = (await page.locator(".post-page-side").boundingBox())!;
    const r2 = (await row.boundingBox())!;
    expect(r2.x).toBeGreaterThanOrEqual(side.x);
  });
});

test.describe("round 2", () => {
  test("the ⋯ head: only the number in mono, the page words plain, the site word first; the popover keeps 'Open on Inkbunny' on one line", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000/2");
    await page.getByTestId("post-more").click();
    const line = page.getByTestId("sheet-post").locator(".sheet-ctx small");
    await expect(line).toHaveText("Inkbunny · #9000 · page 2 of 3");
    expect(await line.locator(".post-id").evaluate((n) => getComputedStyle(n).fontFamily)).toMatch(/mono|Menlo/i);
    expect(await line.evaluate((n) => getComputedStyle(n).fontFamily)).not.toMatch(/mono|Menlo/i);
    const row = page.getByTestId("sheet-post").locator("[data-site-link]");
    expect((await row.locator("span").boundingBox())!.height).toBeLessThan(24);
  });

  test("Post info's site word is bold, on the same line as the footnote", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000?view=ib9000.1");
    await page.getByTestId("viewer").getByTestId("info-button").click();
    const site = page.getByTestId("info-line").getByTestId("post-site");
    expect(await site.evaluate((n) => getComputedStyle(n).fontWeight)).toBe("700");
  });

  test("on a phone the suggestions span the row, back button to Search, and the footnote steps aside", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
    await page.goto("/search");
    await page.getByTestId("ib-search-text").fill("fox");
    const list = page.getByTestId("ib-suggest");
    await expect(list).toBeVisible({ timeout: 10_000 });
    const [l, row] = [(await list.boundingBox())!, (await page.locator(".search-form .head-row").boundingBox())!];
    expect(Math.round(l.width)).toBe(Math.round(row.width));
    await expect(page.getByTestId("ib-search-note")).toBeHidden();
  });

  test("a locked comic: the lock block alone, no Pages header, no tiles; a locked post has one Open on Inkbunny (its well's)", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/8001");
    await expect(page.getByTestId("ib-blocked").locator("svg.lucide-lock")).toBeVisible();
    await expect(page.getByText("Pages", { exact: true })).toHaveCount(0);
    await page.goto("/ib-post/8001");
    await expect(page.getByTestId("post-gate").getByTestId("open-on-inkbunny")).toHaveCount(1);
    await expect(page.getByText("Open on Inkbunny")).toHaveCount(1);
    // the sentence fits on one line
    const small = page.getByTestId("post-gate").locator("small");
    const lh = await small.evaluate((n) => parseFloat(getComputedStyle(n).lineHeight));
    expect((await small.boundingBox())!.height).toBeLessThan(lh * 1.5);
  });

  test("the comic page's link says 'Post #', and the player's capsule shows its hint whole at 1280", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ib-comic/9000");
    await expect(page.getByTestId("comic-ib")).toContainText("Post #9000");
    await page.goto(`/ib-artist/${A}?play=ib9000.0`);
    const hint = page.getByTestId("slide-comic").locator("small");
    await expect(hint).toBeVisible();
    expect(await hint.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true);
  });
});

plain("an e621 post's ⋯ head and Post info carry no site word while Inkbunny is off, and none of the mono is lost", async ({ page }) => {
  await mockE621(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto("/search?tags=wolf&view=1149");
  await page.getByRole("button", { name: "Post info" }).click();
  const line = page.getByTestId("info-line");
  await expect(line).toContainText("#1149");
  await expect(line).not.toContainText("e621");
  await expect(line.getByTestId("post-site")).toHaveCount(0);
});

// UX/design round 3 code review, #1: the footnote's page words once shared the post page's own root class, so every
// post page (e621's included) went `white-space: pre` and stopped wrapping
for (const on of [false, true]) {
  plain(`an e621 post page wraps its text as before (Inkbunny ${on ? "on" : "off"})`, async ({ page }) => {
    await mockE621(page);
    if (on) await ibOn(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/post/1149");
    const root = page.getByTestId("post-page");
    await expect(root).toBeVisible();
    expect(await root.evaluate((n) => getComputedStyle(n).whiteSpace)).toBe("normal");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

plain("an e621 post's ⋯ head is exactly its number, in mono, with no site word and no plain-face mark (Inkbunny off)", async ({ page }) => {
  await mockE621(page);
  await page.goto("/search?tags=wolf");
  await page.locator('[data-post-id="1149"] [data-testid=card-menu]').click();
  const line = page.getByTestId("sheet-post").locator(".sheet-ctx small");
  await expect(line).toHaveText("#1149");
  await expect(line).not.toHaveAttribute("data-plain", /.*/);
  expect(await line.evaluate((n) => getComputedStyle(n).fontFamily)).toMatch(/mono|Menlo/i);
});

test.describe("round 3", () => {
  test("a card in a feed leaves 'page N of M' to its pill; the post page's own header keeps it (pageWords = tagless)", async ({ page }) => {
    await setup(page);
    await page.goto(`/ib-artist/${A}`);
    await expect(cards(page).first().locator(".post-when")).not.toContainText("page");
    await page.goto("/ib-post/9000/2");
    await expect(cards(page).first().locator(".post-when")).toContainText("page 2 of 3");
  });

  test("the artist-not-found Search turns Inkbunny on (with its toast) and opens Inkbunny search", async ({ page }) => {
    const mock = await setup(page, false);
    mock.users = [];
    await page.goto("/ib-artist/Nobody_Here");
    await expect(page.getByTestId("ib-artist-missing")).toContainText("No Inkbunny artist called “Nobody_Here”");
    await page.getByTestId("ib-artist-missing").getByRole("button", { name: "Search" }).click();
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Inkbunny turned on");
    // Inkbunny's own Search, whatever side is picked (DECISIONS 2026-12-21)
    await expect(page).toHaveURL(/\/search\?site=ib$/);
    await expect(page.getByTestId("ib-search-text")).toBeVisible();
  });

  test("a blocked post's lock well carries the one Open on Inkbunny (tonal, alone); no row under the info panel; the row keeps its number alone", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/8001");
    const open = page.getByTestId("post-gate").getByTestId("open-on-inkbunny");
    await expect(open).toHaveClass(/btn-tonal/);
    await expect(page.getByTestId("post-e621")).toHaveCount(0);
    await expect(page.getByText("Open on Inkbunny")).toHaveCount(1);
    // a post that shows has the row, and its subtitle has no page words
    await page.goto("/ib-post/9000/2");
    await expect(page.getByTestId("post-e621").locator("small")).toHaveText("Post #9000");
  });

  test("the way out is tonal where it stands alone (a missing post, Inkbunny off, a locked comic) and quiet under a main action", async ({ page }) => {
    const mock = await setup(page);
    await page.goto("/ib-post/424242");
    await expect(page.getByTestId("post-missing").getByTestId("open-on-inkbunny")).toHaveClass(/btn-tonal/);
    await page.goto("/ib-comic/8001");
    await expect(page.getByTestId("ib-blocked").getByTestId("open-on-inkbunny")).toHaveClass(/btn-tonal/);
    mock.override = () => ({ status: 503, body: { result: "off" } });
    await page.goto("/ib-post/9001");
    await expect(page.getByTestId("ib-ask-failed").getByTestId("open-on-inkbunny")).toHaveClass(/btn-tonal/);
    mock.override = (s) => (s === "submissions" ? { status: 502, body: { result: "upstream" } } : null);
    await page.goto("/ib-post/9001");
    await expect(page.getByTestId("ib-ask-failed").getByTestId("open-on-inkbunny")).toHaveClass(/btn-quiet/);
  });

  test("an Inkbunny post's title is the info panel's first line", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000");
    await expect(page.getByTestId("post-title")).toHaveText("Made-up Tale");
    expect(await page.getByTestId("post-info").evaluate((n) => (n.firstElementChild as HTMLElement).dataset.testid)).toBe("post-title");
  });

  test("the empty artist is a snoozing Goo with lower-case scraps; the guests state has no chips and a non-breaking hyphen; Popular's wider span says what it shows", async ({ page }) => {
    const mock = await setup(page);
    mock.users = [{ id: "5", value: "Quiet_Person" }];
    await page.goto("/ib-artist/Quiet_Person?s=scraps");
    await expect(page.getByTestId("ib-artist-empty")).toContainText("Quiet Person hasn’t posted any scraps.");
    await expect(page.getByTestId("chip-media")).toBeVisible();
    await page.goto("/ib-artist/Shy_Artist");
    const guests = page.getByTestId("ib-artist-guests");
    await expect(guests).toContainText("signed\u2011in members");
    await expect(page.getByTestId("chip-media")).toHaveCount(0);
    // its way out is the shared Open on Inkbunny, with the leaving-the-app glyph (design round 4, #1); signed out it
    // sits quiet under the gold Sign in (S2a), never alone as a quiet button
    await expect(guests.getByTestId("ib-artist-sign-in")).toHaveClass(/btn-gold/);
    const out = guests.getByTestId("open-on-inkbunny");
    await expect(out).toHaveClass(/btn-quiet/);
    await expect(out.locator("svg")).toHaveCount(1);
  });

  test("the keyword note keeps its space while suggestions are open", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
    await page.goto("/search");
    const note = page.getByTestId("ib-search-note");
    const before = (await note.boundingBox())!;
    await page.getByTestId("ib-search-text").fill("fox");
    await expect(page.getByTestId("ib-suggest")).toBeVisible({ timeout: 10_000 });
    await expect(note).toHaveCSS("visibility", "hidden");
    expect((await note.boundingBox())!.y).toBe(before.y);
  });
});
