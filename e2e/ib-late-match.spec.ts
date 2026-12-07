import { expect, ibOn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * A late e621 match (P3, DECISIONS 2026-12-07 and its review): it hides posts past the furthest one the reader has had on
 * screen, never one in view or above. In the grid, the first 30 tiles end within the prefetch reach, so FeedView asks
 * `ensure(posts.length - 1)` at once; where the reader is comes from the tiles on screen (`reached`), not from that ask, so
 * a blacklisted tile far below the first screen still goes.
 */
const ARTIST = "Fox_Painter";
const H = (n: number) => n.toString(16).padStart(32, "0");
// 60 posts (two details calls: the first 30, then the rest), newest first: the 26th from the top (index 25) is on e621 with a blacklisted tag
const FAR = 9004;
const subs = (): IbMockSub[] => Array.from({ length: 60 }, (_, i) => ({ id: 9029 - i, artist: ARTIST, ...(9029 - i === FAR ? { md5: [H(1)] } : {}) }));

test.use({ viewport: { width: 390, height: 844 } });

test("in the grid, a late e621 match still hides a blacklisted post the reader hasn't reached", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6 = await mockE621(page, [{ id: 4512345, md5: H(1), tags: ["twin_tag"] }]);
  // e621 answers the bridge's md5: lookup in 6 s: well past the feed's 1 s wait, so the match comes late
  e6.searchDelay = (tags) => (tags.startsWith("md5:") ? 6000 : 0);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search", JSON.stringify({ blacklist: "twin_tag" })));
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 20_000 });
  const asked = Date.now();
  await page.getByTestId("grid-toggle").click();
  const tiles = page.getByTestId("grid-tile");
  const far = page.locator(`[data-testid="grid-tile"][data-post-id="${-(FAR * 10_000)}"]`);
  await expect.poll(() => tiles.count()).toBeGreaterThanOrEqual(30);
  await expect(far).toHaveCount(1);
  // the reader is at the top: the tile is below the first screen
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect((await far.boundingBox())!.y).toBeGreaterThan(844);
  expect(Date.now() - asked).toBeLessThan(5000);
  // the match comes and is adopted; the reader hasn't moved
  await expect.poll(() => e6.searches.filter((s) => s.tags.startsWith("md5:")).length).toBe(1);
  await page.waitForTimeout(8000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // past where the reader is, a post with a blacklisted e621 tag goes (DECISIONS P3)
  await expect(far).toHaveCount(0);
});

// the 8th from the top (index 7): on the grid's first screen
const NEAR = 9022;

test("in the grid, a late e621 match leaves a blacklisted tile that is on screen, and hides the one below it", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6 = await mockE621(page, [
    { id: 4512345, md5: H(1), tags: ["twin_tag"] },
    { id: 4512346, md5: H(2), tags: ["twin_tag"] },
  ]);
  e6.searchDelay = (tags) => (tags.startsWith("md5:") ? 6000 : 0);
  const both = (): IbMockSub[] => subs().map((s) => (s.id === NEAR ? { ...s, md5: [H(2)] } : s));
  await mockInkbunny(page, both());
  await ibOn(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search", JSON.stringify({ blacklist: "twin_tag" })));
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("grid-toggle").click();
  const tile = (id: number) => page.locator(`[data-testid="grid-tile"][data-post-id="${-(id * 10_000)}"]`);
  await expect.poll(() => page.getByTestId("grid-tile").count()).toBeGreaterThanOrEqual(30);
  const box = (await tile(NEAR).boundingBox())!;
  expect(box.y + box.height).toBeLessThan(844);
  await expect.poll(() => e6.searches.filter((s) => s.tags.startsWith("md5:")).length).toBe(1);
  await page.waitForTimeout(8000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // the tile in view stays where it was; the one below the screen goes
  await expect(tile(NEAR)).toHaveCount(1);
  expect((await tile(NEAR).boundingBox())!.y).toBe(box.y);
  await expect(tile(FAR)).toHaveCount(0);
});
