import type { Page } from "@playwright/test";
import { expect, ibOn, mockInkbunny, siteIs, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Screenshots of Search on Both for the UX and design rounds (placeholder art, the e2e mocks). Skipped unless E6_SHOTS is set;
 * they go to $E6_SHOTS (a folder). Not assertions: the behaviour is e2e/ib-mixed-search.spec.ts.
 */
const dir = process.env.E6_SHOTS;
test.skip(!dir, "set E6_SHOTS to a folder to take Search on Both's screenshots");
test.beforeEach(({ hosts }) => hosts.allowE621());

const shot = (page: Page, name: string) => page.screenshot({ path: `${dir}/${name}.png` });

async function setup(page: Page, side: "e6" | "ib" | "both" = "both") {
  const e6 = await mockE621(page, [
    { id: 5001, created_at: new Date(Date.now() - 0.5 * 86_400_000).toISOString(), tags: ["fox", "scarf"], artist: "red_fern" },
    { id: 5002, created_at: new Date(Date.now() - 2.5 * 86_400_000).toISOString(), tags: ["fox"], artist: "red_fern" },
  ]);
  const ib = await mockInkbunny(page, [
    { id: 9001, artist: "redmoss", ageDays: 1, favs: 412, keywords: ["red fox", "autumn"] },
    { id: 9002, artist: "redmoss", ageDays: 3, favs: 50, keywords: ["fox"] },
  ]);
  ib.keywords = [
    { value: "red species", count: 9400 },
    { value: "red fox", count: 9400 },
    { value: "red fur", count: 2100 },
    { value: "red fox girl", count: 310 },
  ];
  ib.users = [{ id: "5", value: "redmoss" }];
  await ibOn(page);
  await siteIs(page, side);
  return { e6, ib };
}

for (const [w, h, tag] of [
  [375, 812, "375"],
  [1280, 800, "1280"],
] as const) {
  test(`Search on Both at ${tag}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await setup(page);
    await page.goto("/search");
    await expect(page.getByTestId("both-search-text")).toBeVisible();
    await page.waitForTimeout(500);
    await shot(page, `${tag}-1-empty`);
    await page.getByTestId("both-search-text").fill("red");
    await page.getByTestId("both-suggest").waitFor();
    await expect(page.getByTestId("both-suggest-artist-ib")).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, `${tag}-2-typing`);
    await page.getByTestId("both-search-text").fill("red_fox -comic score:>200");
    await page.getByTestId("both-search-text").press("Enter");
    await page.getByTestId("both-note").waitFor();
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    await page.waitForTimeout(600);
    await shot(page, `${tag}-3-results`);
    await page.getByTestId("chip-ib-order").click();
    await page.waitForTimeout(400);
    await shot(page, `${tag}-4-order-menu`);
    await page.keyboard.press("Escape");
    await page.goto("/search");
    await page.waitForTimeout(500);
    await shot(page, `${tag}-5-recent`);
    // the field on each side
    await page.getByTestId("site-switch").click();
    await page.getByTestId("site-e6").click();
    await page.waitForTimeout(900);
    await shot(page, `${tag}-6-field-elicks21`);
    await page.getByTestId("site-switch").click();
    await page.getByTestId("site-ib").click();
    await page.waitForTimeout(900);
    await shot(page, `${tag}-7-field-stinkbunny`);
  });
}

test("one site failing on Both's results, at 375", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { ib } = await setup(page);
  ib.override = (script) => (script === "search" ? { status: 500, body: undefined } : null);
  await page.goto("/search?site=both&text=fox");
  await page.getByTestId("both-row-ib").waitFor();
  await page.waitForTimeout(500);
  await shot(page, "375-8-one-site-fails");
});
