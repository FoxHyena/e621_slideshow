import type { Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621, type E621Mock } from "./mock";

/**
 * The bridge in the screens (S3a; docs/inkbunny/UX.md §0.3, §9, §17; PLAN P10, P11): an Inkbunny post that
 * e621 holds too is found by file hash in e621's lane, gains e621's tags for the blacklist, says "Also on e621"
 * and opens the e621 post, and its heart favorites the e621 post. The artist is matched by the link e621
 * keeps, or asked about. Synthetic data only: the hashes are made up, e621 and Inkbunny are mocks.
 */
const ARTIST = "Fox_Painter";
const H = (n: number) => n.toString(16).padStart(32, "0");
const TWIN = 4512345;
const subs = (): IbMockSub[] => [
  { id: 9000, artist: ARTIST, md5: [H(1)] },
  { id: 9001, artist: ARTIST },
  { id: 9002, artist: ARTIST, pages: 2, md5: [H(2), H(3)] },
];

interface Setup {
  signedIn?: boolean;
  blacklist?: string;
  /** e621's side of the bridge */
  e6?: (mock: E621Mock) => void;
}

async function setup(page: Page, o: Setup = {}) {
  const e6 = await mockE621(page, [{ id: TWIN, md5: H(1), tags: ["twin_tag"], artist: "e6_painter", favs: 12 }, { id: 4512346, md5: H(2), tags: ["page_one"] }, { id: 4512347, md5: H(3), tags: ["page_two"] }]);
  const ib = await mockInkbunny(page, subs());
  await ibOn(page);
  if (o.signedIn) await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  if (o.blacklist) await page.addInitScript((b) => localStorage.setItem("e6ss:v1:search", JSON.stringify({ blacklist: b })), o.blacklist);
  o.e6?.(e6);
  return { e6, ib };
}
const lookups = (e6: E621Mock) => e6.searches.filter((s) => s.tags.startsWith("md5:"));
const hashesOf = (tags: string) => tags.replace(/^md5:/, "").split(",");
const cards = (page: Page) => page.getByTestId("post-card");
const card = (page: Page, sub: number) => page.locator(`[data-testid="post-card"][data-post-id="${-(sub * 10_000)}"]`);
const toast = (page: Page) => page.locator("[data-sonner-toast]");

test("a page of Inkbunny posts is looked up on e621 in one md5: request, in e621's lane; only a post e621 holds says so (O10.1, O-S3a.8)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(cards(page)).toHaveCount(3);
  // one request for the three posts' four files; the hashes are the page-0 files of each post
  await expect.poll(() => lookups(e6).length).toBe(1);
  expect(hashesOf(lookups(e6)[0].tags).sort()).toEqual([H(1), H(2)].sort());
  await expect(page.getByTestId("post-card").filter({ hasText: "Also on e621" })).toHaveCount(2);
  await expect(page.getByTestId("post-card").filter({ hasText: "#9001" })).not.toContainText("Also on e621");
});

test("an e621 tag on your blacklist hides the matched Inkbunny post, and only it (O-S3a.1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { blacklist: "twin_tag" });
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByTestId("post-card").filter({ hasText: "#9000" })).toHaveCount(0);
  await expect(page.getByTestId("post-card").filter({ hasText: "#9001" })).toHaveCount(1);
});

test("an e621 artist on the blacklist hides it; the artist line still names only the Inkbunny artist (O-S3a.3)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { blacklist: "e6_painter" });
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(page.getByTestId("post-card").filter({ hasText: "#9001" })).toHaveCount(1);
  await expect(page.getByTestId("post-card").filter({ hasText: "#9000" })).toHaveCount(0);
  await page.goto(`/ib-post/9002`);
  await expect(page.getByTestId("post-card")).toContainText("Fox Painter");
  await expect(page.getByTestId("post-card")).not.toContainText("e6 painter");
});

test("e621 failing never holds the Inkbunny feed back", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: (e6) => void (e6.searchFails = (tags) => tags.startsWith("md5:")) });
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByText("Also on e621")).toHaveCount(0);
});

test("the post page: an 'Also on e621' row opens the e621 post in e621's colours (UX §17)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  await page.goto("/ib-post/9000");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  const row = page.getByTestId("post-also-e621");
  await expect(row).toContainText("Also on e621");
  await expect(row).toContainText(`Post #${TWIN}`);
  // a cold ask joined it: one md5: request for the submission's file
  expect(lookups(e6)).toHaveLength(1);
  await row.click();
  await expect(page.locator(`[data-testid="post-page"][data-post-id="${TWIN}"]`)).toBeVisible();
  await expect(page.locator(".shell")).not.toHaveAttribute("data-site", "ib");
});

test("every page of a submission is looked up with it, in one request; page 2 opens its own e621 post", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  await page.goto("/ib-post/9002/2");
  await expect(page.getByTestId("post-also-e621")).toContainText("Post #4512347");
  expect(lookups(e6)).toHaveLength(1);
  expect(hashesOf(lookups(e6)[0].tags).sort()).toEqual([H(2), H(3)].sort());
  // the tags of the e621 post the page matched are on the page
  await expect(page.getByTestId("post-info")).toContainText("page two");
});

test("a post e621 doesn't hold has no such row, and e621 is not asked for what has no hash", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  await page.goto("/ib-post/9001");
  await expect(page.getByTestId("post-page")).toBeVisible();
  await expect(page.getByTestId("post-card")).toBeVisible();
  await expect(page.getByTestId("post-also-e621")).toHaveCount(0);
  expect(lookups(e6)).toHaveLength(0);
});

test("the heart on a matched post favorites the e621 post, with e621's count (O-S3a.4)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page, { signedIn: true });
  await page.goto(`/ib-artist/${ARTIST}`);
  const pill = card(page, 9000).getByTestId("card-fav");
  await expect(pill).toHaveAccessibleName("Favorite, 12");
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toHaveAccessibleName("Favorite, 13");
  await expect.poll(() => e6.favorites).toEqual([{ method: "POST", postId: TWIN }]);
  // a post with no twin keeps Inkbunny's heart, which needs Inkbunny's sign-in (S2): e621 isn't touched
  await card(page, 9001).getByTestId("card-fav").click();
  await expect(toast(page)).toContainText("Sign in to Inkbunny to favorite");
  expect(e6.favorites).toHaveLength(1);
  // its Sign in opens Inkbunny's sheet (S2a), not e621's (S3a merge review, #2)
  await toast(page).getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("ib-sign-in-username")).toBeVisible();
});

test("signed out of e621, the heart on a matched post offers e621's sign-in, which wears e621's colours over the Inkbunny screen (S1 → S3, O-S3a.9)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page);
  await page.goto(`/ib-artist/${ARTIST}`);
  const shell = page.locator(".shell");
  await expect(shell).toHaveAttribute("data-site", "ib");
  const gold = (sel: string) => page.locator(sel).first().evaluate((n) => getComputedStyle(n).getPropertyValue("--color-gold").trim());
  expect(await gold(".shell")).toBe("#73d216");
  await card(page, 9000).getByTestId("card-fav").click();
  await expect(toast(page)).toContainText("Sign in to e621 to favorite it there");
  expect(e6.favorites).toEqual([]);
  await toast(page).getByRole("button", { name: "Sign in" }).click();
  const sheet = page.getByTestId("sheet-sign-in");
  await expect(sheet).toBeVisible();
  // the sheet is e621's: its own colours, and the screen under it is still Inkbunny's
  await expect(sheet).toHaveAttribute("data-site", "e6");
  expect(await gold('[data-testid="sheet-sign-in"]')).toBe("#e8c446");
  expect(await sheet.locator(".sheet").evaluate((n) => getComputedStyle(n).getPropertyValue("--color-ground").trim())).toBe("#020f23");
  await expect(shell).toHaveAttribute("data-site", "ib");
});

test("the artist: e621's own link gives 'Also on e621 as x', which opens their e621 page (O11.1, O-S3a.5)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page, { e6: (m) => void (m.artists = [{ id: 5, name: "fox_painter", urls: ["https://inkbunny.net/Fox_Painter"] }]) });
  await page.goto(`/ib-artist/${ARTIST}`);
  const row = page.getByTestId("ib-artist-e621");
  await expect(row).toContainText("Also on e621 as fox painter");
  expect(e6.artistLookups).toEqual([`*inkbunny.net/${ARTIST}*`]);
  await row.click();
  await expect(page).toHaveURL(/\/artist\/fox_painter/);
});

test("a guess by name asks first; yes is kept across a reload with no more asking (O11.1, O-S3a.6)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6 } = await setup(page, { e6: (m) => void (m.tagCategories = { fox_painter: 1 }) });
  await page.goto(`/ib-artist/${ARTIST}`);
  const ask = page.getByTestId("ib-artist-ask");
  await expect(ask).toContainText("Same artist as fox painter on e621?");
  // nothing is believed unasked: no link on the page yet
  await expect(page.getByTestId("ib-artist-e621")).toHaveCount(0);
  await ask.getByTestId("ib-artist-yes").click();
  await expect(page.getByTestId("ib-artist-e621")).toContainText("Also on e621 as fox painter");
  await page.reload();
  await expect(page.getByTestId("ib-artist-e621")).toContainText("Also on e621 as fox painter");
  await expect(page.getByTestId("ib-artist-ask")).toHaveCount(0);
  expect(e6.artistLookups).toHaveLength(1);
});

test("no is kept: the question isn't asked again; and a name e621 has no artist for isn't asked about at all (O-S3a.6)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: (m) => void (m.tagCategories = { fox_painter: 1 }) });
  await page.goto(`/ib-artist/${ARTIST}`);
  await page.getByTestId("ib-artist-no").click();
  await expect(page.getByTestId("ib-artist-ask")).toHaveCount(0);
  await page.reload();
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId("ib-artist-ask")).toHaveCount(0);
  await expect(page.getByTestId("ib-artist-e621")).toHaveCount(0);
});

test("a name e621 has no artist tag for is not asked about", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: (m) => void (m.missingTags = ["fox_painter"]) });
  await page.goto(`/ib-artist/${ARTIST}`);
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId("ib-artist-ask")).toHaveCount(0);
  await expect(page.getByTestId("ib-artist-e621")).toHaveCount(0);
});

test("the post page of a matched post names the artist's e621 side too", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: (m) => void (m.artists = [{ id: 5, name: "fox_painter", urls: ["https://inkbunny.net/Fox_Painter"] }]) });
  await page.goto("/ib-post/9000");
  await expect(page.getByTestId("ib-artist-e621")).toContainText("Also on e621 as fox painter");
});
