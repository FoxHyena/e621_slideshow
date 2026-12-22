import type { Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, pickSite, switchTold, test, type IbMockSub } from "./ib-mock";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The switch never contradicts the page (audit slice 3, steps 1 and 2; docs/inkbunny/DECISIONS.md 2026-12-21): it shows the side the
 * page is on, and a pick takes you to the same search, artist, post or comic there, or says there is none and changes nothing.
 */
const PHONE = { width: 375, height: 812 };
const DESK = { width: 1280, height: 800 };
const H = "0123456789abcdef0123456789abcdef";
const H2 = "fedcba9876543210fedcba9876543210";
test.beforeEach(({ hosts }) => hosts.allowE621());

const saved = (page: Page) => page.evaluate(() => localStorage.getItem("e6ss:v1:site"));
const sw = (page: Page) => page.getByTestId("site-switch");
/** The side the switch says it is on. */
const face = (page: Page, name: string) => expect(sw(page)).toHaveAccessibleName(new RegExp(`Showing ${name}`));
const toast = (page: Page) => page.locator("[data-sonner-toast]");
const field = (page: Page) => page.locator('[role="search"] input:visible, [role="search"] textarea:visible').first();
const at = (page: Page, path: string) => expect.poll(() => page.evaluate(() => location.pathname + location.search)).toBe(path);
/** Nothing moves for a while: a late answer had its chance. */
const still = async (page: Page, path: string, ms = 900) => {
  await page.waitForTimeout(ms);
  expect(await page.evaluate(() => location.pathname + location.search)).toBe(path);
};

async function setup(page: Page, o: { subs?: IbMockSub[]; posts?: MockPostSpec[]; site?: "e6" | "ib" | "both" } = {}) {
  const e6 = await mockE621(page, o.posts);
  const ib = await mockInkbunny(page, o.subs);
  await ibOn(page);
  await switchTold(page);
  // once: a reload keeps what the page changed
  await page.addInitScript((s) => {
    if (!localStorage.getItem("e6ss:v1:site")) localStorage.setItem("e6ss:v1:site", JSON.stringify(s));
  }, o.site ?? "e6");
  return { e6, ib };
}
/** e621's post 5 and Inkbunny's 77, page 2: the same file. e621's 6 is nowhere else. */
const TWINS = {
  posts: [{ id: 6, md5: "a".repeat(32) }, { id: 5, md5: H, artist: "fox_painter", pools: [32] }],
  subs: [{ id: 77, pages: 2, md5: [H2, H], artist: "Fox_Painter" }, { id: 78, md5: ["b".repeat(32)] }],
};

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("Results: the same words on each side, what can't come is said, and the way back is the search you left", async ({ page }) => {
    await setup(page);
    const start = "/search?tags=red_fox+-gore&order=score";
    await page.goto(start);
    await face(page, "eLicks21");
    await pickSite(page, "ib");
    await at(page, "/search?site=ib&text=red+fox");
    await face(page, "stInkBunny");
    await expect(toast(page)).toContainText("Left out: \u2011gore, e621 filters");
    await expect(page.getByTestId("query-pill")).toContainText("red fox");
    await pickSite(page, "both");
    await at(page, "/search?site=both&text=red_fox+-gore");
    await face(page, "Both");
    await pickSite(page, "e6");
    await at(page, start);
    await face(page, "eLicks21");
    expect(await saved(page)).toBe('"e6"');
  });

  test("Results: the change is one page, so Back goes to where you searched from", async ({ page }) => {
    await setup(page);
    await page.goto("/search");
    await field(page).fill("wolf");
    await field(page).press("Enter");
    await at(page, "/search?tags=wolf");
    await pickSite(page, "ib");
    await at(page, "/search?site=ib&text=wolf");
    await page.goBack();
    await at(page, "/search");
  });

  test("a search with no word Inkbunny knows stays where it is, and says so", async ({ page }) => {
    await setup(page);
    await page.goto("/search?tags=score%3A%3E200");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("needs a plain word");
    await face(page, "eLicks21");
    await still(page, "/search?tags=score%3A%3E200", 300);
    expect(await saved(page)).toBe('"e6"');
  });

  test("Search: what you typed comes along, and is whole again when you come back", async ({ page }) => {
    await setup(page);
    await page.goto("/search");
    await field(page).fill("red_fox -gore");
    await pickSite(page, "ib");
    await expect(field(page)).toHaveValue("red fox");
    await expect(page.getByTestId("ib-search-note")).toHaveText("Left out on Inkbunny: -gore");
    await pickSite(page, "both");
    await expect(field(page)).toHaveValue("red_fox -gore");
    await pickSite(page, "e6");
    await expect(field(page)).toHaveValue("red_fox -gore");
    // typing on the other side makes a new draft: that is what comes back
    await pickSite(page, "ib");
    await field(page).fill("cat");
    await expect(page.getByTestId("ib-search-note")).toHaveText("Inkbunny matches keywords loosely.");
    await pickSite(page, "e6");
    await expect(field(page)).toHaveValue("cat");
  });

  test("an artist: by the link e621 keeps, there and back, and Both keeps the page", async ({ page }) => {
    const { e6 } = await setup(page, TWINS);
    e6.artists = [{ id: 1, name: "fox_painter", urls: ["https://inkbunny.net/fox_painter"] }];
    await page.goto("/artist/fox_painter");
    await pickSite(page, "ib");
    await at(page, "/ib-artist/fox_painter");
    await face(page, "stInkBunny");
    await pickSite(page, "e6");
    await at(page, "/artist/fox_painter");
    await face(page, "eLicks21");
    await pickSite(page, "both");
    await face(page, "Both");
    await still(page, "/artist/fox_painter", 300);
    expect(await saved(page)).toBe('"both"');
  });

  test("an artist e621 links to nobody: a line says so, and nothing changes", async ({ page }) => {
    await setup(page, TWINS);
    await page.goto("/artist/fox_painter");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("No Inkbunny page known for fox painter");
    await face(page, "eLicks21");
    await still(page, "/artist/fox_painter", 300);
    expect(await saved(page)).toBe('"e6"');
  });

  test("a post: the same file on the other side, on its page, and back", async ({ page }) => {
    await setup(page, TWINS);
    await page.goto("/post/5");
    await expect(page.getByTestId("post-page")).toBeVisible();
    await pickSite(page, "ib");
    await at(page, "/ib-post/77/2");
    await face(page, "stInkBunny");
    await pickSite(page, "e6");
    await at(page, "/post/5");
    // straight from an Inkbunny link, with nothing to go back to
    await page.goto("/ib-post/77/2");
    await pickSite(page, "e6");
    await at(page, "/post/5");
  });

  test("an Inkbunny link opened on eLicks21 shows stInkBunny; one with no e621 copy says so", async ({ page }) => {
    await setup(page, TWINS);
    await page.goto("/ib-post/78");
    await face(page, "stInkBunny");
    await pickSite(page, "e6");
    await expect(toast(page)).toContainText("No copy of this post found on e621");
    await face(page, "stInkBunny");
    await still(page, "/ib-post/78", 300);
    // a page that follows the switch shows the side you had picked
    await page.getByTestId("tab-following").click();
    await face(page, "eLicks21");
  });

  test("a comic: the pool its first page is in, and back", async ({ page }) => {
    const { e6 } = await setup(page, { posts: [{ id: 8, md5: H2, pools: [32] }, ...TWINS.posts], subs: TWINS.subs });
    e6.pools = [{ id: 32, name: "The_Fox", category: "series", post_ids: [8, 5] }];
    await page.goto("/ib-comic/77");
    await pickSite(page, "e6");
    await at(page, "/comic/32");
    await face(page, "eLicks21");
    await pickSite(page, "ib");
    await at(page, "/ib-comic/77");
  });

  test("slow: the page stays and says it is looking; then it goes, and the line with it", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    ib.apiDelay = (script, f) => (script === "search" && f.md5 ? 2000 : 0);
    await page.goto("/post/5");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("Looking on Inkbunny…");
    await face(page, "eLicks21");
    await expect(page.getByTestId("post-page")).toBeVisible();
    await at(page, "/ib-post/77/2");
    await expect(toast(page)).toHaveCount(0);
  });

  test("failed: nothing changes, and Try again asks again", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    ib.override = (script) => (script === "search" ? { status: 500, body: undefined } : null);
    await page.goto("/post/5");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("Couldn't look on Inkbunny", { timeout: 15_000 });
    await face(page, "eLicks21");
    expect(await saved(page)).toBe('"e6"');
    ib.override = null;
    await toast(page).getByRole("button", { name: "Try again" }).click();
    await at(page, "/ib-post/77/2");
  });

  test("e621 failing says so too, never that the post isn't there", async ({ page }) => {
    const { e6 } = await setup(page, TWINS);
    await page.goto("/ib-post/77/2");
    e6.searchFails = (tags) => tags.includes("md5:") || tags.includes("source:");
    await pickSite(page, "e6");
    await expect(toast(page)).toContainText("Couldn't look on e621", { timeout: 15_000 });
    await face(page, "stInkBunny");
    await still(page, "/ib-post/77/2", 300);
  });

  test("the site that failed is the one named, and the next line doesn't keep the failure's look", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    // Inkbunny is asked first, for the submission's own file; it failed on the page already and is given its 30 s
    ib.override = (script) => (script === "submissions" ? { status: 500, body: undefined } : null);
    await page.goto("/ib-comic/78");
    await pickSite(page, "e6");
    await expect(toast(page)).toContainText("Couldn't look on Inkbunny", { timeout: 20_000 });
    await expect(toast(page)).toHaveAttribute("data-type", "error");
    ib.override = null;
    await toast(page).getByRole("button", { name: "Try again" }).click();
    await expect(toast(page)).toContainText("No copy of this comic found on e621", { timeout: 15_000 });
    await expect(toast(page)).toHaveAttribute("data-type", "default");
    await expect(toast(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("a site that never answers: after 15 s it says it couldn't look", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    ib.apiDelay = (script, f) => (script === "search" && f.md5 ? 60_000 : 0);
    await page.goto("/post/5");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("Couldn't look on Inkbunny", { timeout: 20_000 });
    await face(page, "eLicks21");
  });

  test("a second pick while it looks: the last one counts, and the first one's answer is dropped", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    ib.apiDelay = (script, f) => (script === "search" && f.md5 ? 1500 : 0);
    await page.goto("/post/5");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("Looking");
    await pickSite(page, "both");
    await face(page, "Both");
    await expect(toast(page)).toHaveCount(0);
    await still(page, "/post/5", 1800);
    expect(await saved(page)).toBe('"both"');
  });

  test("leaving while it looks: the answer doesn't bring you back", async ({ page }) => {
    const { ib } = await setup(page, TWINS);
    ib.apiDelay = (script, f) => (script === "search" && f.md5 ? 1500 : 0);
    await page.goto("/following");
    await page.goto("/post/5");
    await pickSite(page, "ib");
    await expect(toast(page)).toContainText("Looking");
    await page.getByTestId("tab-artists").click();
    await at(page, "/artists");
    await expect(toast(page)).toHaveCount(0);
    await still(page, "/artists", 1800);
    await face(page, "eLicks21");
    expect(await saved(page)).toBe('"e6"');
  });
});

test.describe("on a computer", () => {
  test.use({ viewport: DESK });

  test("S goes on past a side with no version of the page, round and round", async ({ page }) => {
    await setup(page, TWINS);
    await page.goto("/post/6");
    await expect(page.getByTestId("post-page")).toBeVisible();
    await expect(sw(page)).toBeVisible();
    await page.keyboard.press("s");
    await expect(toast(page)).toContainText("No copy of this post found on Inkbunny");
    await face(page, "eLicks21");
    await page.keyboard.press("s");
    await face(page, "Both");
    await still(page, "/post/6", 300);
  });

  test("the Menu ticks the side the page is on, whatever was picked before", async ({ page }) => {
    await setup(page, { ...TWINS, site: "ib" });
    await page.goto("/search?tags=wolf");
    await face(page, "eLicks21");
    await sw(page).click();
    await expect(page.getByTestId("site-e6")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("site-e6").click();
    await expect.poll(() => saved(page)).toBe('"e6"');
    await at(page, "/search?tags=wolf");
  });
});

test("on Both, a page of one site is still Both's", async ({ page }) => {
  await setup(page, { ...TWINS, site: "both" });
  await page.goto("/ib-artist/Fox_Painter");
  await face(page, "Both");
  await page.goto("/post/5");
  await face(page, "Both");
});
