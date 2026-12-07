import { expect, test, type Page } from "@playwright/test";
import { defaultSpecs, mockE621, type E621Mock, type MockPostSpec } from "./mock";

/**
 * DESIGN.md "A post on its own", "A comic": an e621 pool of the series kind, its pages in the pool's
 * order. A card says "3 / 5"; the viewer turns pages with a drag (or the arrow keys and two glass
 * buttons on a computer) and opens the Pages sheet; the post page has the comic's group; "Open as a
 * feed" is the comic in page order.
 */

const SHOTS = process.env.E6_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};
/** the pool's pages, out of id order on purpose: page order is the pool's */
const PAGES = [2003, 2001, 2005, 2002, 2004];
const viewer = (page: Page) => page.getByTestId("viewer");

let mock: E621Mock;
test.beforeEach(async ({ page }) => {
  // page 4 has a tag a test puts on the blacklist
  const comic: MockPostSpec[] = PAGES.map((id) => ({ id, pools: [77], artist: "mossy_otter", tags: id === 2002 ? ["solo", "badtag"] : undefined }));
  // a collection isn't a comic: no well
  const collected: MockPostSpec = { id: 2010, pools: [88] };
  mock = await mockE621(page, [collected, ...comic.sort((a, b) => b.id - a.id), ...defaultSpecs()]);
  mock.pools = [
    { id: 77, name: "Riverbank_Tales", post_ids: PAGES },
    { id: 88, name: "Favourite_wolves", category: "collection", post_ids: [2010, 1150] },
  ];
});

/**
 * A sideways drag across the viewer's picture, as a finger would (a mouse turns pages too). `stepMs`
 * between moves: 0 is a flick; a slow drag waits between them. `up: false` keeps the finger down.
 */
async function drag(page: Page, dx: number, { stepMs = 0, up = true }: { stepMs?: number; up?: boolean } = {}) {
  const box = (await page.getByTestId("viewer-stage").boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(x + (dx * i) / 8, y);
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  if (up) await page.mouse.up();
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a card that is a comic's page says so; the well opens the viewer on that page", async ({ page }) => {
    await page.goto("/search?tags=wolf");
    const card = page.locator('[data-testid=post-card][data-post-id="2005"]');
    const well = card.getByTestId("card-comic");
    await expect(well).toHaveText("3 / 5");
    await expect(well).toHaveAccessibleName("Riverbank Tales, page 3 of 5");
    // the well stands 8 after Copy link, at the footer's left
    const copy = (await card.getByTestId("card-copy").boundingBox())!;
    const w = (await well.boundingBox())!;
    expect(Math.round(w.x - (copy.x + copy.width))).toBe(8);
    // every card's pools asked of e621 together
    expect(mock.poolLookups.length).toBe(1);
    expect(mock.poolLookups[0].sort()).toEqual([77, 88]);
    // a collection's post has no well
    await expect(page.locator('[data-testid=post-card][data-post-id="2010"]').getByTestId("card-comic")).toHaveCount(0);
    await well.scrollIntoViewIfNeeded();
    await shot(page, "comic-card");

    await well.click();
    await expect(page).toHaveURL(/view=2005/);
    await expect(viewer(page).getByTestId("viewer-count")).toHaveText("3 / 5");
    const bar = viewer(page).getByTestId("viewer-comic");
    await expect(bar).toContainText("Riverbank Tales");
    await expect(bar).toContainText("Page 3 of 5");
    // the bar sits above the artist's row
    const b = (await bar.boundingBox())!;
    const who = (await viewer(page).getByTestId("viewer-artist").boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(who.y);
    expect(b.height).toBe(44);
    // a phone drags: no glass buttons at the sides
    await expect(viewer(page).getByTestId("viewer-next")).toBeHidden();
    await shot(page, "comic-viewer");
  });

  test("a sideways drag turns the page; the first and last pages hold", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=2005");
    await expect(viewer(page).getByTestId("viewer-count")).toHaveText("3 / 5");
    // turns wait for the pages (a blacklisted one is turned past)
    await expect(viewer(page)).toHaveAttribute("data-pages", "");
    await drag(page, -200);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    await expect(viewer(page).getByTestId("viewer-count")).toHaveText("4 / 5");
    await expect(page).toHaveURL(/view=2002/);
    await drag(page, -200);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2004");
    // the last page: a drag on holds back and lands where it was
    await drag(page, -200);
    await page.waitForTimeout(500);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2004");
    await drag(page, 200);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    // a short, slow drag doesn't turn
    await drag(page, -30, { stepMs: 40 });
    await page.waitForTimeout(500);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    // turning replaced the page: one Back closes the viewer
    await page.goBack();
    await expect(viewer(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  });

  test("the comic bar opens the Pages sheet; a thumb turns to it, Open comic opens the comic's page", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=2005");
    await viewer(page).getByTestId("viewer-comic").click();
    const sheet = page.getByTestId("sheet-pages");
    await expect(sheet.getByRole("heading", { name: "Riverbank Tales" })).toBeVisible();
    await expect(sheet).toContainText("A comic by mossy otter · 5 pages");
    const thumbs = sheet.getByTestId("pages-thumb");
    await expect(thumbs).toHaveCount(5);
    await expect(thumbs.nth(2)).toHaveAttribute("aria-current", "page");
    await expect(thumbs.nth(0)).toHaveText("1");
    await expect(thumbs.nth(0).locator("img")).toHaveAttribute("src", /\/2003\./);
    await shot(page, "comic-pages");
    await thumbs.nth(0).click();
    await expect(sheet).toHaveCount(0);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2003");
    await expect(viewer(page).getByTestId("viewer-count")).toHaveText("1 / 5");

    await viewer(page).getByTestId("viewer-comic").click();
    await expect(page.getByTestId("pages-feed")).toHaveText("Open comic");
    await page.getByTestId("pages-feed").click();
    await expect(page).toHaveURL(/\/comic\/77$/);
    await expect(viewer(page)).toHaveCount(0);
    await expect(page.getByTestId("comic-name")).toHaveText("Riverbank Tales");
  });

  test("Results for pool:77 list the comic in page order", async ({ page }) => {
    await page.goto("/search?tags=pool%3A77");
    const ids = page.locator("[data-testid=post-card]").filter({ visible: true });
    await expect(ids).toHaveCount(5);
    expect(await ids.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))))).toEqual(PAGES);
    // the pill names the comic; "pool:77" isn't kept in Recent searches
    await expect(page.getByTestId("query-pill").filter({ visible: true })).toHaveText("Riverbank Tales");
    const history = await page.evaluate(() => localStorage.getItem("e6ss:v1:history") ?? "");
    expect(history).not.toContain("pool:");
  });

  test("the post page has the comic: its name and page, and a strip of every page", async ({ page }) => {
    await page.goto("/post/2005");
    const group = page.getByTestId("post-comic");
    await expect(group.getByTestId("post-comic-open")).toContainText("Riverbank Tales");
    await expect(group.getByTestId("post-comic-open")).toContainText("Page 3 of 5");
    const thumbs = group.getByTestId("comic-thumb");
    await expect(thumbs).toHaveCount(5);
    await expect(thumbs.nth(2)).toHaveAttribute("aria-current", "page");
    // right after the post, before the tags panel
    const g = (await group.boundingBox())!;
    const card = (await page.getByTestId("post-card").boundingBox())!;
    expect(g.y).toBeGreaterThan(card.y + card.height);
    expect(g.width).toBe(358);
    expect((await thumbs.nth(0).boundingBox())!.width).toBe(56);
    await group.scrollIntoViewIfNeeded();
    // the thumbs come in on screen, not behind the page's other asks
    await expect(thumbs.nth(2).locator("img")).toBeVisible({ timeout: 2000 });
    await shot(page, "comic-post-page");
    await thumbs.nth(0).click();
    await expect(page).toHaveURL(/\/post\/2003$/);
    // (the page it came from is still there, hidden)
    const shown = page.getByTestId("post-comic").filter({ visible: true });
    await expect(shown.getByTestId("comic-thumb").nth(0)).toHaveAttribute("aria-current", "page");
    await shown.getByTestId("post-comic-open").click();
    await expect(page).toHaveURL(/\/comic\/77$/);
  });
});

test("on a computer: two glass buttons and the arrow keys turn the page", async ({ page }) => {
  await page.goto("/search?tags=wolf&view=2005");
  const next = viewer(page).getByTestId("viewer-next");
  const prev = viewer(page).getByTestId("viewer-prev");
  await expect(next).toBeVisible();
  await next.click();
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2004");
  await expect(viewer(page).getByTestId("viewer-next")).toBeDisabled();
  for (const id of ["2002", "2005", "2001"]) {
    await page.keyboard.press("ArrowLeft");
    await expect(viewer(page)).toHaveAttribute("data-post-id", id);
  }
  await prev.click();
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2003");
  await expect(viewer(page).getByTestId("viewer-prev")).toBeDisabled();
  // the turned-to page stands where it should (it once stayed off to the side)
  await expect(viewer(page).getByTestId("viewer-pic")).toHaveCSS("transform", "none");
  await expect(viewer(page).locator(".viewer-track")).toHaveCSS("transform", "none");
  await shot(page, "comic-viewer-desktop");
});

test.describe("pages side by side", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the next page is beside this one: a drag brings it in with the finger, and a turn lands it without waiting", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=2005");
    await expect(viewer(page)).toHaveAttribute("data-pages", "");
    // page 3's neighbours stand either side, off the stage
    const beside = viewer(page).getByTestId("viewer-beside");
    await expect(beside).toHaveCount(2);
    await expect(viewer(page).locator('[data-testid=viewer-beside][data-side="next"]')).toHaveAttribute("data-post-id", "2002");
    await expect(viewer(page).locator('[data-testid=viewer-beside][data-side="prev"]')).toHaveAttribute("data-post-id", "2001");
    // a slow drag partway: the next page has come in by as much as the page went
    await drag(page, -160, { stepMs: 30, up: false });
    const next = (await viewer(page).locator('[data-testid=viewer-beside][data-side="next"]').boundingBox())!;
    const pic = (await viewer(page).getByTestId("viewer-pic").boundingBox())!;
    expect(Math.round(pic.x)).toBe(-160);
    const stage = (await page.getByTestId("viewer-stage").boundingBox())!;
    expect(Math.round(next.x)).toBe(Math.round(stage.width) + 16 - 160);
    await page.mouse.up();
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    // the turned-to page was ready: no waiting place, no fade-in again
    await expect(viewer(page).getByTestId("viewer-well")).toHaveCount(0);
    await expect(viewer(page).getByTestId("viewer-pic").locator("> img")).not.toHaveAttribute("data-pic-in", "");
    await expect(viewer(page).locator(".viewer-track")).toHaveCSS("transform", "none");
  });

  test("a quick flick turns the page; a flick back to where it began doesn't", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=2005");
    await expect(viewer(page)).toHaveAttribute("data-pages", "");
    // 40 px in 40 ms: flung
    await swipe(page, [-10, -20, -30, -40], 10);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    await expect(viewer(page).locator(".viewer-track")).toHaveCSS("transform", "none");
    // out 100 px slowly, then flung back toward the start: it stays
    await swipe(page, [-20, -40, -60, -80, -100], 40, [-90, -80, -70], 8);
    await page.waitForTimeout(500);
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    await expect(viewer(page).locator(".viewer-track")).toHaveCSS("transform", "none");
  });
});

/**
 * A finger's swipe across the stage at a real pace, sent in the page itself (the test's own mouse is too
 * slow to flick here): to each of `xs` (from the middle) `ms` apart, then to each of `then` `thenMs` apart.
 */
async function swipe(page: Page, xs: number[], ms: number, then: number[] = [], thenMs = 0) {
  await page.getByTestId("viewer-stage").evaluate(
    async (stage, { xs, ms, then, thenMs }) => {
      const r = stage.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      const send = (type: string, dx: number) =>
        stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x + dx, clientY: y }));
      const wait = (t: number) => new Promise((res) => setTimeout(res, t));
      send("pointerdown", 0);
      for (const dx of xs) {
        await wait(ms);
        send("pointermove", dx);
      }
      for (const dx of then) {
        await wait(thenMs);
        send("pointermove", dx);
      }
      send("pointerup", then.length ? then[then.length - 1] : xs[xs.length - 1]);
    },
    { xs, ms, then, thenMs },
  );
}

test("a page turn doesn't open the viewer again: no fade over the feed", async ({ page }) => {
  // every time the viewer's open (a fade and a rise) starts
  await page.addInitScript(() => {
    const w = window as Window & { opens?: number };
    w.opens = 0;
    document.addEventListener("animationstart", (e) => e.animationName === "player-in" && w.opens!++, true);
  });
  const opens = () => page.evaluate(() => (window as Window & { opens?: number }).opens);
  await page.goto("/search?tags=wolf&view=2005");
  await expect(viewer(page)).toHaveAttribute("data-pages", "");
  await expect.poll(opens).toBe(1);
  for (const key of ["ArrowRight", "ArrowLeft"]) {
    const was = await viewer(page).getAttribute("data-post-id");
    await page.keyboard.press(key);
    await expect(viewer(page)).not.toHaveAttribute("data-post-id", was!);
  }
  // the turned-to pages didn't play it again (it once flashed the feed through, then rose in)
  await page.waitForTimeout(300);
  expect(await opens()).toBe(1);
});

test("buttons hidden with a tap stay hidden from page to page", async ({ page }) => {
  await page.goto("/search?tags=wolf&view=2005");
  await expect(viewer(page)).toHaveAttribute("data-pages", "");
  await page.getByTestId("viewer-stage").click();
  await expect(viewer(page).getByTestId("controls")).toHaveAttribute("data-visible", "false");
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
  await expect(viewer(page).getByTestId("controls")).toHaveAttribute("data-visible", "false");
});

test("a page on your blacklist is turned past, and its picture isn't fetched ahead", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search", JSON.stringify({ blacklist: "badtag" })));
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/data/sample/mock/") && asked.push(r.url()));
  await page.goto("/search?tags=wolf&view=2005");
  await expect(viewer(page).getByTestId("viewer-count")).toHaveText("3 / 5");
  // page 4 (2002) is blacklisted: on from page 3 is page 5
  await expect(viewer(page).getByTestId("viewer-next")).toBeEnabled();
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2004");
  await expect(viewer(page).getByTestId("viewer-count")).toHaveText("5 / 5");
  await page.keyboard.press("ArrowLeft");
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2005");
  expect(asked.some((u) => u.includes("/2002."))).toBe(false);
});

test("closing the viewer while a page turns leaves the feed where it was", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await page.goto("/search?tags=wolf&view=2005");
  await expect(viewer(page)).toHaveAttribute("data-pages", "");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  // the turn's end (320 ms on) doesn't turn the feed underneath into a viewer
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await expect(viewer(page)).toBeHidden();
});

// ---- Comics, part two (DESIGN.md "A post on its own"): the comic's page, the reader, the end ----

const reader = (page: Page) => page.getByTestId("reader");
const DESC =
  "Reed leaves the burrow to find where the river starts. A quiet comic about walking, weather and the friends who turn up on the way. New pages on Fridays. It has run since spring, and the first chapter ends on page nine. ".repeat(
    2,
  );

test.describe("comics, part two, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the comic's page: its name, the artist with Follow, the description, every page three to a row", async ({ page }) => {
    // a sixth page e621 doesn't send keeps its place
    mock.pools[0] = { ...mock.pools[0], post_ids: [...PAGES, 2099], description: DESC };
    mock.tagCounts.mossy_otter = 48;
    await page.goto("/comic/77");
    await expect(page.getByTestId("comic-name")).toHaveText("Riverbank Tales");
    await expect(page.getByTestId("comic-sub")).toHaveText(/^A comic · 6 pages · last page .+ ago$/);
    await expect(page.getByTestId("comic-artist")).toContainText("mossy otter");
    await expect(page.getByTestId("comic-artist")).toContainText("48 posts");
    // the description: 4 lines, then Show all
    const desc = page.getByTestId("comic-desc");
    const lines = await desc.evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(4);
    await page.getByTestId("comic-desc-more").click();
    await expect(page.getByTestId("comic-desc-more")).toHaveCount(0);
    // three to a row, 8 apart, 16 from the sides
    const tiles = page.getByTestId("comic-tile");
    await expect(tiles).toHaveCount(6);
    const [a, b, c, d] = await Promise.all([0, 1, 2, 3].map(async (i) => (await tiles.nth(i).boundingBox())!));
    expect(Math.round(a.x)).toBe(16);
    expect(Math.round(b.x - (a.x + a.width))).toBe(8);
    expect(Math.round(c.x + c.width)).toBe(390 - 16);
    expect(Math.round(d.x)).toBe(16);
    await expect(tiles.nth(0)).toHaveText("1");
    await expect(tiles.nth(0).locator("img")).toHaveAttribute("src", /\/2003\./);
    // the page e621 didn't send: a locked well, its number kept, and it doesn't open
    await expect(tiles.nth(5)).toHaveAccessibleName("Page 6, not shown by e621");
    await expect(tiles.nth(5)).toBeDisabled();
    // nowhere stopped yet: no ring, and Play reads from page 1
    await expect(page.getByTestId("comic-place")).toHaveCount(0);
    await expect(page.getByTestId("comic-play")).toHaveAccessibleName("Read from page 1");
    await expect(page.getByTestId("comic-e621")).toHaveAttribute("href", "https://e621.net/pools/77");
    await expect(page.getByTestId("comic-e621")).toContainText("Pool #77");
    await shot(page, "comic-page");
  });

  test("a page opens the viewer; the page you stopped on wears the ring, and Play starts there", async ({ page }) => {
    await page.goto("/comic/77");
    await page.getByTestId("comic-tile").nth(2).click();
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2005");
    await page.keyboard.press("ArrowRight");
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    await page.getByTestId("viewer-close").click();
    await expect(viewer(page)).toHaveCount(0);
    await expect(page.getByTestId("comic-tile").nth(3)).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("comic-place")).toHaveText("You are on page 4");
    await expect(page.getByTestId("comic-play")).toHaveAccessibleName("Read from page 4");
    // the device keeps it, not the visit
    await page.reload();
    await expect(page.getByTestId("comic-place")).toHaveText("You are on page 4");
  });

  test("Play steps aside while you scroll down, out of reach, and comes back when you rest, as on a feed", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await page.goto("/comic/77");
    await expect(page.getByTestId("comic-tile")).toHaveCount(5);
    const play = page.getByTestId("comic-play");
    await expect(play).toBeVisible();
    await expect(play).not.toHaveAttribute("data-away");
    // away and out of reach, read together: the second's rest clears both at once
    const state = () => play.evaluate((el) => [el.hasAttribute("data-away"), (el as HTMLElement).inert]);
    await page.mouse.wheel(0, 300);
    await expect.poll(state, { intervals: [20] }).toEqual([true, true]);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(8);
    // a second's rest brings it back, and back into the tab order
    await expect.poll(state).toEqual([false, false]);
  });

  test("the reader: paused at first, the count in pages, the capsule, the end, Read again, and back to the comic", async ({ page }) => {
    await page.goto("/comic/77");
    await page.getByTestId("comic-play").click();
    await expect(page).toHaveURL(/\/comic\/77\?read=77-2003$/);
    const r = reader(page);
    await expect(r.getByTestId("viewer-count")).toHaveText("1 / 5");
    // owner: "Start paused": the bar empty and the full time
    await expect(r.getByTestId("pause-button")).toHaveAccessibleName("Play");
    await expect(r.getByTestId("time-left")).toHaveText("20 s");
    expect((await r.getByTestId("progress").boundingBox())!.width).toBeLessThan(1);
    await expect(r.getByTestId("viewer-comic")).toContainText("Page 1 of 5");
    await shot(page, "comic-reader");
    await r.getByTestId("reader-next").click();
    await expect(r).toHaveAttribute("data-post-id", "2001");
    await expect(r.getByTestId("viewer-count")).toHaveText("2 / 5");
    for (const id of ["2005", "2002", "2004"]) {
      await page.keyboard.press("ArrowRight");
      await expect(r).toHaveAttribute("data-post-id", id);
    }
    // past the last page: the end
    await page.keyboard.press("ArrowRight");
    const end = r.getByTestId("comic-end");
    await expect(end).toContainText("The end");
    await expect(end).toContainText("Riverbank Tales · 5 pages");
    await expect(r.getByTestId("comic-end-back")).toHaveText("Back to Riverbank Tales");
    await expect(r.getByTestId("viewer-count")).toHaveText("5 / 5");
    await shot(page, "comic-end");
    // Previous goes back to the last page
    await page.keyboard.press("ArrowLeft");
    await expect(end).toHaveCount(0);
    await expect(r).toHaveAttribute("data-post-id", "2004");
    await page.keyboard.press("ArrowRight");
    await r.getByTestId("comic-again").click();
    await expect(r).toHaveAttribute("data-post-id", "2003");
    await expect(r.getByTestId("pause-button")).toHaveAccessibleName("Play");
    await page.keyboard.press("ArrowRight");
    await expect(r).toHaveAttribute("data-post-id", "2001");
    // ✕ closes onto the comic's page, its ring moved
    await r.getByTestId("viewer-close").click();
    await expect(reader(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/comic\/77$/);
    await expect(page.getByTestId("comic-place")).toHaveText("You are on page 2");
  });

  test("playing, the reader turns a page each Comic page time, and stops at the end", async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ comicPageSec: 10 })));
    await page.goto("/comic/77?read=77-2002");
    const r = reader(page);
    await expect(r.getByTestId("viewer-count")).toHaveText("4 / 5");
    await expect(r.getByTestId("time-left")).toHaveText("10 s");
    await r.getByTestId("pause-button").click();
    await expect(r.getByTestId("pause-button")).toHaveAccessibleName("Pause");
    await page.clock.runFor(10_500);
    await expect(r).toHaveAttribute("data-post-id", "2004");
    await page.clock.runFor(11_000);
    await expect(r.getByTestId("comic-end")).toBeVisible();
    // the end stops the timer: a comic does not loop
    await page.clock.runFor(30_000);
    await expect(r.getByTestId("comic-end")).toBeVisible();
    await expect(r).toHaveAttribute("data-post-id", "2004");
    // back to the last page and playing again, it gets the whole page time (a review: the end came straight back)
    await page.keyboard.press("ArrowLeft");
    await expect(r.getByTestId("comic-end")).toHaveCount(0);
    await r.getByTestId("pause-button").click();
    await page.clock.runFor(5_000);
    await expect(r.getByTestId("comic-end")).toHaveCount(0);
    await page.clock.runFor(6_000);
    await expect(r.getByTestId("comic-end")).toBeVisible();
  });

  test("a reader link to a post the comic doesn't list opens its first page", async ({ page }) => {
    await page.goto("/comic/77?read=77-999999");
    await expect(page).toHaveURL(/\/comic\/77\?read=77-2003$/);
    await expect(reader(page).getByTestId("viewer-count")).toHaveText("1 / 5");
  });

  test("a slide that is a comic's page carries the capsule; it opens the reader there and holds the show", async ({ page }) => {
    await page.goto("/search?tags=wolf&play=2005");
    const cap = page.getByTestId("player").getByTestId("slide-comic");
    await expect(cap).toContainText("Riverbank Tales");
    await expect(cap).toContainText("Read from page 3");
    await shot(page, "comic-slide");
    await cap.click();
    await expect(page).toHaveURL(/\/search\?tags=wolf&play=2005&read=77-2005$/);
    const r = reader(page);
    await expect(r.getByTestId("viewer-count")).toHaveText("3 / 5");
    await expect(r).toHaveAttribute("data-pages", "");
    await page.keyboard.press("ArrowRight");
    await expect(r).toHaveAttribute("data-post-id", "2002");
    // the show underneath didn't move
    await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", "2005");
    // the end's way back names the slideshow
    await page.keyboard.press("ArrowRight");
    await expect(r).toHaveAttribute("data-post-id", "2004");
    await page.keyboard.press("ArrowRight");
    await expect(r.getByTestId("comic-end-back")).toHaveText("Back to the slideshow");
    await r.getByTestId("comic-end-back").click();
    await expect(reader(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/search\?tags=wolf&play=2005$/);
    // back on the slide you left, paused
    await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", "2005");
    await expect(page.getByTestId("player").getByTestId("pause-button")).toHaveAccessibleName("Play");
  });

  test("Comic page time: a row in Settings › Slideshow and in Quick settings, 20 s to start", async ({ page }) => {
    await page.goto("/settings/slideshow");
    const row = page.getByTestId("slideshow-comicPageSec");
    await expect(row).toContainText("Comic page time");
    await expect(row).toContainText("20 s");
    await row.click();
    await page.getByRole("radio", { name: "30 s" }).click();
    await expect(row).toContainText("30 s");
    await page.goto("/comic/77?read=77-2003");
    await expect(reader(page).getByTestId("time-left")).toHaveText("30 s");
    await reader(page).getByTestId("quick-settings-button").click();
    const quick = page.getByTestId("quick-comic-time");
    await expect(quick).toContainText("30 s");
    await quick.click();
    await page.getByTestId("comic-time-45").click();
    await expect(quick).toContainText("45 s");
  });
});

test("on a computer: the comic's page in the post page's two columns; the reader's capsule after the artist in its row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/comic/77");
  const tiles = page.getByTestId("comic-tile");
  await expect(tiles).toHaveCount(5);
  // four to a row in the 600 column, 141 wide, 12 between columns and 16 between rows
  const boxes = await tiles.evaluateAll((els) => els.map((e) => e.querySelector(".comic-pic")!.getBoundingClientRect().toJSON() as DOMRect));
  expect(new Set(boxes.slice(0, 4).map((b) => Math.round(b.top))).size).toBe(1);
  expect(Math.round(boxes[0].width)).toBe(141);
  expect(Math.round(boxes[1].left - boxes[0].right)).toBe(12);
  expect(boxes[4].top).toBeGreaterThan(boxes[0].top);
  // the artist, the description and "Open on e621" in the 344 column beside them, starting level
  const pages = (await page.getByTestId("comic-pages").boundingBox())!;
  const artist = (await page.locator(".comic-artist").boundingBox())!;
  const label = (await page.locator(".comic-main .list-label").boundingBox())!;
  expect(Math.round(pages.width)).toBe(600);
  expect(Math.round(artist.x - (pages.x + pages.width))).toBe(24);
  expect(Math.round(artist.width)).toBe(344);
  expect(Math.round(artist.y)).toBe(Math.round(label.y));
  const e621 = (await page.getByTestId("comic-e621").boundingBox())!;
  expect(Math.round(e621.x)).toBe(Math.round(artist.x));
  await shot(page, "comic-page-desktop");
  await page.getByTestId("comic-play").click();
  const r = reader(page);
  await expect(r.getByTestId("viewer-comic")).toBeVisible();
  await expect(r.getByTestId("reader-fullscreen")).toBeVisible();
  await expect(r.getByTestId("viewer-prev")).toHaveCount(0);
  // one row under the bar: the artist, then the capsule (280 wide, 16 after), then the transport
  const cap = (await r.getByTestId("viewer-comic").boundingBox())!;
  const who = (await r.locator(".player-who").boundingBox())!;
  const bar = (await r.getByTestId("progress").locator("..").boundingBox())!;
  const prev = (await r.getByTestId("reader-prev").boundingBox())!;
  expect(cap.width).toBe(280);
  expect(Math.round(cap.x - (who.x + who.width))).toBe(16);
  expect(cap.y).toBeGreaterThan(bar.y + bar.height);
  expect(cap.x + cap.width).toBeLessThan(prev.x);
  await shot(page, "comic-reader-desktop");
  // Space starts and stops the timer; Esc closes
  await page.keyboard.press("Space");
  await expect(r).not.toHaveAttribute("data-paused", "true");
  await page.keyboard.press("Space");
  await expect(r).toHaveAttribute("data-paused", "true");
  await page.keyboard.press("Escape");
  await expect(reader(page)).toHaveCount(0);
  // in a slideshow the capsule stands in the same place, after the artist
  await page.goto("/search?tags=wolf&play=2005");
  const p = page.getByTestId("player");
  const slideCap = (await p.getByTestId("slide-comic").boundingBox())!;
  const slideWho = (await p.locator(".player-who").boundingBox())!;
  expect(slideCap.width).toBe(280);
  expect(Math.round(slideCap.x - (slideWho.x + slideWho.width))).toBe(16);
  await shot(page, "comic-slide-desktop");
  // a narrower window has no room for both in the row: the capsule stands over the bar, clear of Play
  await page.setViewportSize({ width: 1000, height: 800 });
  const narrowCap = (await p.getByTestId("slide-comic").boundingBox())!;
  const narrowBar = (await p.getByTestId("progress").locator("..").boundingBox())!;
  expect(narrowCap.y + narrowCap.height).toBeLessThanOrEqual(narrowBar.y);
  await expect(p.locator(".player-left")).toBeVisible();
  await shot(page, "comic-slide-1000");
});
