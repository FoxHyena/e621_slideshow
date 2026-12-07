import { expect, test, devices, type CDPSession, type Page } from "@playwright/test";
import { defaultSpecs, mockE621, type E621Mock, type MockPostSpec } from "./mock";

/**
 * Review of 5d1dd57 (a comic's pages side by side, preloading, pages as each hundred answers) as merged
 * with the iOS edge swipe. Each test states the behaviour that should hold; a failure is the finding.
 */

const PAGES = [2003, 2001, 2005, 2002, 2004];
const viewer = (page: Page) => page.getByTestId("viewer");

let mock: E621Mock;
async function setup(page: Page, { videoPage }: { videoPage?: number } = {}) {
  const comic: MockPostSpec[] = PAGES.map((id) => ({ id, pools: [77], artist: "mossy_otter", ext: id === videoPage ? "webm" : undefined, duration: id === videoPage ? 3 : undefined }));
  mock = await mockE621(page, [...comic.sort((a, b) => b.id - a.id), ...defaultSpecs()]);
  mock.pools = [{ id: 77, name: "Riverbank_Tales", post_ids: PAGES }];
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a finger on a video page's tile doesn't fetch the video file as a picture", async ({ page }) => {
    await setup(page, { videoPage: 2005 });
    // as e621 has it: a video's preview is a still, not the video (the mock's default is the file itself)
    const vid = mock.posts.find((p) => p.id === 2005)!;
    vid.files.preview.jpg = "https://static1.e621.net/data/preview/mock/2005.jpg";
    const asImage: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "image" && /\.(webm|mp4)$/.test(r.url())) asImage.push(r.url());
    });
    await page.goto("/comic/77");
    const tile = page.getByTestId("comic-tile").nth(2);
    await expect(tile.locator("img")).toBeVisible();
    const box = (await tile.boundingBox())!;
    // a finger down on the tile (a scroll's start, or a tap's): ComicPage's warmPage runs here
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    // the page's video was asked for through an Image (warm(displayUrl(p, "sample")) is the video's URL)
    expect(asImage).toEqual([]);
  });

  test("the last page's date on a long comic's page isn't a middle page's while later hundreds are out", async ({ page }) => {
    // 101 pages: the hundred-and-first was posted much later than the rest, and its hundred answers late
    const ids = Array.from({ length: 101 }, (_, i) => 3001 + i);
    const specs: MockPostSpec[] = ids.map((id) => ({ id, pools: [99], artist: "mossy_otter", created_at: id === 3101 ? new Date(Date.now() - 2 * 86400_000).toISOString() : "2020-01-01T12:00:00.000-04:00" }));
    mock = await mockE621(page, [...specs.sort((a, b) => b.id - a.id), ...defaultSpecs()]);
    mock.pools = [{ id: 99, name: "Long_Tale", post_ids: ids }];
    mock.searchDelay = (tags) => (/id:3101(\D|$)/.test(tags) ? 4000 : 0);
    await page.goto("/comic/99");
    await expect(page.getByTestId("comic-name")).toHaveText("Long Tale");
    // while the second hundred is out, the sub-line must not name page 100's date as the last page's
    await page.waitForTimeout(1500);
    const early = await page.getByTestId("comic-sub").textContent();
    await expect(page.getByTestId("comic-sub")).toHaveText(/last page 2d ago$/, { timeout: 10_000 });
    expect(early).not.toMatch(/last page/);
  });
});

test("on a computer: a zoom during a turn's settle doesn't take the incoming page off the track", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=wolf&view=2005");
  await expect(viewer(page)).toHaveAttribute("data-pages", "");
  const next = viewer(page).locator('[data-testid=viewer-beside][data-side="next"]');
  await expect(next).toHaveAttribute("data-post-id", "2002");
  // → starts the 320 ms turn; + zooms the outgoing page during it (keys aren't held off while it settles)
  const during = await page.evaluate(async () => {
    const key = (k: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
    key("ArrowRight");
    await new Promise((r) => setTimeout(r, 60));
    key("+");
    await new Promise((r) => setTimeout(r, 80));
    return {
      next: document.querySelectorAll('[data-testid=viewer-beside][data-side="next"]').length,
      zoomed: document.querySelector("[data-testid=viewer]")?.hasAttribute("data-zoomed"),
    };
  });
  await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
  // the page coming in stayed on the track while it slid in
  expect(during).toEqual({ next: 1, zoomed: false });
});

test("on a computer: Esc during a turn's settle closes the viewer, even when the browser's Back is slow to land", async ({ page }) => {
  await setup(page);
  await page.goto("/search?tags=wolf");
  await expect(page.locator('[data-testid=post-card][data-post-id="2005"]')).toBeVisible();
  await page.locator('[data-testid=post-card][data-post-id="2005"]').getByTestId("card-comic").click();
  await expect(viewer(page)).toHaveAttribute("data-pages", "");
  // a busy phone: the browser's Back lands (popstate) 150 ms after it is asked for
  await page.evaluate(() => {
    const back = history.back.bind(history);
    history.back = () => void setTimeout(back, 150);
  });
  // → starts the turn; Esc closes 250 ms into it, before the 320 ms settle has landed
  await page.evaluate(async () => {
    const key = (k: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
    key("ArrowRight");
    await new Promise((r) => setTimeout(r, 250));
    key("Escape");
  });
  await page.waitForTimeout(1000);
  // closed, and it stays closed: the turn's replace isn't run onto the feed's entry after Back lands
  await expect(viewer(page)).toHaveCount(0);
  expect(page.url()).not.toMatch(/view=/);
});

test.describe("installed app, on an iPhone", () => {
  const { viewport, userAgent, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor: 1 });

  const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });

  test("control: without a turn, the viewer follows the finger of an edge swipe", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true, configurable: true }));
    await page.goto("/search?tags=wolf&view=2005");
    await expect(viewer(page)).toHaveAttribute("data-pages", "");
    await expect(page.locator(".edge-strip")).toHaveCount(1);
    await expect(page.locator("html")).not.toHaveAttribute("data-nav");
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, "touchStart", 4, 400);
    for (let i = 1; i <= 10; i++) await touch(cdp, "touchMove", 4 + (146 * i) / 10, 400 + i);
    await page.waitForTimeout(600);
    const x = await viewer(page).evaluate((el) => Math.round(el.getBoundingClientRect().x));
    await touch(cdp, "touchEnd", 150, 410);
    expect(x).toBeGreaterThan(100);
  });

  test("a page turn that lands during an edge swipe leaves the viewer under the finger", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true, configurable: true }));
    await page.goto("/search?tags=wolf&view=2005");
    await expect(viewer(page)).toHaveAttribute("data-pages", "");
    await expect(page.locator(".edge-strip")).toHaveCount(1);
    await expect(page.locator("html")).not.toHaveAttribute("data-nav");
    const cdp = await page.context().newCDPSession(page);
    // a turn starts (the reader's timer, a key, a flick just before), and the finger goes to the edge
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    await touch(cdp, "touchStart", 4, 400);
    for (let i = 1; i <= 10; i++) await touch(cdp, "touchMove", 4 + (146 * i) / 10, 400 + i);
    // the finger holds at 150 while the turn lands
    await expect(viewer(page)).toHaveAttribute("data-post-id", "2002");
    await page.waitForTimeout(200);
    const t = await viewer(page).evaluate((el) => ({ inline: (el as HTMLElement).style.transform, x: Math.round(el.getBoundingClientRect().x) }));
    await touch(cdp, "touchEnd", 150, 410);
    // the viewer on show still follows the finger (about 130 across), as it did before the turn landed
    expect(t.x).toBeGreaterThan(100);
  });
});
