import { expect, IB_TEST_USER, ibOn, ibSignedIn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/** The fixes of the S2 UX and design round 2 (docs/inkbunny/REVIEWS.md), against the mocks, at 375 wide. */
test.use({ viewport: { width: 375, height: 812 } });

const subs = (): IbMockSub[] => [{ id: 9000, artist: "Fox_Painter", pages: 3, favs: 120 }, ...Array.from({ length: 3 }, (_, i) => ({ id: 8999 - i, artist: "Fox_Painter" }))];

test("Reading only on a three-page card: the footer stays inside the card at 375 (finding 1)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock, IB_TEST_USER, null);
  await page.goto("/ib-artist/Fox_Painter");
  const card = page.locator(`[data-testid="post-card"][data-post-id="${-(9000 * 10_000)}"]`);
  await card.waitFor();
  const foot = card.locator(".post-foot");
  const [c, kids] = await Promise.all([card.boundingBox(), foot.evaluate((e) => [...e.children].map((k) => k.getBoundingClientRect().left))]);
  for (const left of kids) expect(left).toBeGreaterThanOrEqual(c!.x);
  expect(await foot.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  const pill = card.getByTestId("card-fav");
  await expect(pill).toContainText("120");
  await expect(pill).toHaveAttribute("aria-label", /Open on Inkbunny/);
});

test("the sign-in sheet's Show button reaches 44 tall (finding 2)", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-signin").click();
  const show = page.getByTestId("ib-sign-in-show");
  await expect(show).toBeVisible();
  const reach = await show.evaluate((e) => parseFloat(getComputedStyle(e, "::before").height) || 0);
  expect(reach).toBeGreaterThanOrEqual(44);
});

test("Popular's note sits on the same edge as the chips (finding 3; S5: Popular is a tab)", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, subs());
  await ibOn(page);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
  await page.goto("/for-you");
  const note = page.getByTestId("ib-popular-note");
  await expect(note).toBeVisible();
  const [n, c] = [(await note.boundingBox())!, (await page.getByTestId("chip-media").boundingBox())!];
  expect(Math.round(n.x)).toBe(Math.round(c.x));
});

test("watching no one: the inbox header has no 'All caught up' (finding 4)", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  await ibSignedIn(page, mock);
  await page.route("**/ib/api/search.php", async (route) => {
    if (!(route.request().postData() ?? "").includes("unread_submissions=yes")) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
  });
  await page.goto("/following");
  await expect(page.getByTestId("following-empty")).toContainText("You don't watch anyone on Inkbunny yet");
  await expect(page.getByText("All caught up")).toHaveCount(0);
});

test.describe("the 1280 sidebar's footer", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("names e621 while Inkbunny is on, and is unchanged with Inkbunny off (owner, 2026-11-30)", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page, subs());
    await page.goto("/settings");
    const who = page.getByTestId("side-account");
    await expect(who.locator("b")).toHaveText("Not signed in");
    await ibOn(page);
    await page.reload();
    await expect(who.locator("b")).toHaveText("e621: Not signed in");
  });
});
