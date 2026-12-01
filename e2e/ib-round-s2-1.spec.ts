import { expect, IB_TEST_USER, ibOn, ibSignedIn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The fixes of the S2 UX and design round 1 (docs/inkbunny/REVIEWS.md): each against the mocks, at 375 wide
 * where the finding was a phone one.
 */
test.use({ viewport: { width: 375, height: 812 } });

const subs = (): IbMockSub[] => [
  { id: 9100, artist: "Fox_Painter", unread: 0.1 },
  { id: 8000, artist: "Shy_Artist", blocked: "guest" },
];

test("the sign-out question reads in full at 375, its buttons under it (finding 1)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock);
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-signout").click();
  const row = page.getByTestId("sources-ib-account");
  const head = row.locator("b");
  await expect(head).toHaveText("Sign out of Inkbunny?");
  expect(await head.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  const sub = row.locator("small");
  expect(await sub.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  const [t, b] = await Promise.all([head.boundingBox(), page.getByTestId("sources-ib-signout-confirm").boundingBox()]);
  expect(b!.y).toBeGreaterThan(t!.y + t!.height - 1);
  expect(b!.x + b!.width).toBeLessThanOrEqual(375);
});

test("the signed-out Sources row's line isn't cut off at 375 (finding 7)", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.goto("/settings/sources");
  const small = page.getByTestId("sources-ib-guest").locator("small");
  await expect(small).toHaveText("Inbox, favorites and hearts");
  expect(await small.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test("Reading only: the row says 'Until then, hearts open Inkbunny' (finding 9)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock, IB_TEST_USER, null);
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-ib-reading")).toContainText("Until then, hearts open Inkbunny");
});

test("the compact Sign in on a blocked well reaches 44 tall (finding 5)", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.goto("/ib-post/8000");
  const btn = page.getByTestId("post-gate-ib-sign-in");
  await expect(btn).toBeVisible();
  const box = await btn.boundingBox();
  const reach = await btn.evaluate((e) => parseFloat(getComputedStyle(e, "::before").height) || 0);
  expect(box!.height).toBeLessThan(44);
  expect(reach).toBeGreaterThanOrEqual(44);
});

test("an empty inbox's 'Find more artists' opens Inkbunny's Search, whatever Search was left on (finding 2)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:search-site", '"e6"'));
  await page.route("**/ib/api/search.php", async (route) => {
    if (!(route.request().postData() ?? "").includes("unread_submissions=yes")) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
  });
  await page.goto("/following");
  await page.getByTestId("following-empty").getByRole("button", { name: "Find more artists" }).click();
  await expect(page.getByTestId("ib-search-text")).toBeVisible();
});

test("the Sign in to Inkbunny row keeps its two buttons on one line at 375 (finding 6)", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6 = await mockE621(page);
  e6.subscriptions = ["mock_artist"];
  e6.lastSeen = 1140;
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto("/following");
  const nag = page.getByTestId("ib-nag");
  await expect(nag).toBeVisible();
  const [a, b] = await Promise.all([page.getByTestId("ib-nag-sign-in").boundingBox(), page.getByTestId("ib-nag-not-now").boundingBox()]);
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(4);
});

test("Mark all as seen on the inbox says Inkbunny's own inbox isn't changed (finding 6)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock);
  await page.goto("/following");
  await expect(page.getByTestId("following-status")).toHaveText(/new since/);
  // a filter on, so the short list doesn't mark itself after 0.5 s at rest while the menu is opened (main, 2026-12-01)
  await page.getByTestId("chip-hide-faved").click();
  await expect(page.getByTestId("following-status")).toHaveText(/new since/);
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-mark-all").click();
  await expect(page.getByTestId("sheet-mark-all")).toContainText("Inkbunny’s own inbox isn’t changed.");
  await expect(page.getByTestId("sheet-mark-all")).not.toContainText("undone");
});

test("the sign-in sheet's setup step is underlined, and a disabled Sign in has its own fill (findings 7, 10)", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-signin").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  expect(await page.getByTestId("ib-sign-in-settings").evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("underline");
  const [bg, sheet] = await Promise.all([
    page.getByTestId("ib-sign-in-submit").evaluate((e) => getComputedStyle(e).backgroundColor),
    page.getByTestId("sheet-ib-sign-in").evaluate((e) => getComputedStyle(e).backgroundColor),
  ]);
  expect(bg).not.toBe(sheet);
});
