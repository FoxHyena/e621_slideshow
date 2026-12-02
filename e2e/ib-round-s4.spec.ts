import type { Page } from "@playwright/test";
import { expect, ibSignedIn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type MockPostSpec } from "./mock";

/**
 * S4 UX and design round 1 (docs/inkbunny/REVIEWS.md): the twin's words in a card's lead so the age stays, a long toast
 * in two lines, the divider's note neutral in Both, the failure rows on the feed's own edge and in e621's tonal colour.
 */
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
const H = (n: number) => n.toString(16).padStart(32, "0");

test.use({ viewport: { width: 375, height: 812 } });

async function setup(page: Page, o: { e6?: MockPostSpec[]; ib?: IbMockSub[] } = {}) {
  const e6 = await mockE621(
    page,
    o.e6 ?? [
      { id: 2003, created_at: ago(0.3), artist: "fox_artist", md5: H(5001) },
      { id: 2001, created_at: ago(4), artist: "fox_artist" },
    ],
  );
  e6.subscriptions = ["fox_artist"];
  e6.lastSeen = 2001;
  const ib = await mockInkbunny(
    page,
    o.ib ?? [
      { id: 9101, artist: "Fox_Painter", unread: 1, md5: [H(5001)] },
      { id: 9102, artist: "Otter_Inks", unread: 0.1 },
      { id: 9103, artist: "Otter_Inks", unread: 10, ageDays: 10 },
    ],
  );
  await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  return { e6, ib };
}
const card = (page: Page, id: number) => page.locator(`[data-testid="post-card"][data-post-id="${id}"]`);
async function inkIn(page: Page) {
  const pill = page.getByTestId("new-posts-pill");
  await expect.poll(async () => ((await page.locator('[data-testid="post-card"][data-post-id^="-"]').count()) ? "in" : (await pill.count()) ? "pill" : "wait"), { timeout: 15_000 }).not.toBe("wait");
  if (await pill.count()) await pill.click();
}

test("a twin's 'Also on Inkbunny' sits in the card's lead, after the age, and the number stays whole (round 1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/following");
  await inkIn(page);
  const when = card(page, 2003).locator(".post-when");
  await expect(when.getByTestId("post-also-ib")).toHaveText("Also on Inkbunny");
  // the lead holds the age then the words; the number is its own item after them
  await expect(when.locator(".post-when-lead")).toContainText(/e621 · .*· Also on Inkbunny/);
  await expect(when.locator(".post-id")).toHaveText("#2003");
  // a phone has no room for both: the number goes, never a "#" stub
  await expect(when.locator(".post-id")).toBeHidden();
  // round 2: on a New card at 375 the words are whole (the number gives way, not them)
  await expect(card(page, 2003).getByTestId("card-new")).toBeVisible();
  const clipped = await when.getByTestId("post-also-ib").evaluate((el) => {
    const w = el.closest(".post-when")!.getBoundingClientRect();
    return el.getBoundingClientRect().right > w.right + 0.5;
  });
  expect(clipped).toBe(false);
  const lead = when.locator(".post-when-lead");
  expect(await lead.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  // wide enough, the number is back and inside the card
  await page.setViewportSize({ width: 700, height: 812 });
  await expect(when.locator(".post-id")).toBeVisible();
  const [n, c] = await Promise.all([when.locator(".post-id").boundingBox(), card(page, 2003).boundingBox()]);
  expect(n!.x + n!.width).toBeLessThanOrEqual(c!.x + c!.width);
});

test("Sources says a heart in Both favorites a matched post on both sites (round 2)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-both-note")).toContainText("favorites it on both");
});

test("'Not favorited on Inkbunny' is a two-line toast: the message, then the way back (round 1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/following");
  await inkIn(page);
  await page.evaluate(() => {
    const k = "e6ss:v1:ib-creds";
    const c = JSON.parse(localStorage.getItem(k) ?? "{}");
    localStorage.setItem(k, JSON.stringify({ ...c, session: null }));
  });
  await page.reload();
  await inkIn(page).catch(() => {});
  await card(page, 2003).getByTestId("card-fav").click();
  const t = page.locator("[data-sonner-toast]").filter({ hasText: "Not favorited on Inkbunny" }).first();
  await expect(t).toBeVisible();
  await expect(t.locator("[data-description]")).toHaveText("Sign in again to favorite there");
});

test("Both's divider note doesn't name one site (round 1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/following");
  await inkIn(page);
  await expect(page.getByTestId("caught-up")).toContainText("Older posts are below.");
  await expect(page.getByTestId("caught-up")).not.toContainText("from Inkbunny");
});

test("a fixed order is a status, not a capsule: no fill, no press (round 3)", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6 = await mockE621(page, [{ id: 5001, created_at: ago(0.5), artist: "e6_artist" }]);
  e6.favSearch = [mockPost({ id: 5001, created_at: ago(0.5), artist: "e6_artist" })];
  const ib = await mockInkbunny(page, [{ id: 9001, artist: "Fox_Painter", ageDays: 1 }]);
  ib.favorites["4242"] = [9001];
  await ibSignedIn(page, ib);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto("/favorites");
  const chip = page.getByTestId("chip-order-fixed");
  await expect(chip).toHaveText("Newest uploads");
  expect(await chip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  expect(await chip.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
});

test("a failed side's row sits on the cards' edge and its Retry isn't Inkbunny-grey (round 1)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { ib } = await setup(page);
  ib.override = (s) => (s === "search" ? { status: 502, body: undefined } : null);
  await page.goto("/following");
  const row = page.getByTestId("both-row-ib");
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // the row is the two-line banner: its own capsule stands on the card's edge
  const [r, c] = await Promise.all([row.boundingBox(), page.getByTestId("post-card").first().boundingBox()]);
  expect(Math.abs(r!.x - c!.x)).toBeLessThanOrEqual(1);
  // no Inkbunny theme on the row's button
  await expect(row).not.toHaveAttribute("data-site", /.+/);
});

void mockPost;
