import type { Page } from "@playwright/test";
import { expect, ibSignedIn, mockInkbunny, pickSite, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Screenshots of the site switch for the UX and design rounds (placeholder art, the e2e mocks). Skipped unless E6_SHOTS is set;
 * they go to $E6_SHOTS (a folder). Not assertions: the switch's behaviour is e2e/ib-switch.spec.ts.
 */
const dir = process.env.E6_SHOTS;
test.skip(!dir, "set E6_SHOTS to a folder to take the switch's screenshots");
test.beforeEach(({ hosts }) => hosts.allowE621());

async function setup(page: Page) {
  const e6 = await mockE621(page);
  e6.subscriptions = ["fox_artist"];
  const mock = await mockInkbunny(page);
  await ibSignedIn(page, mock);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${dir}/${name}.png` });

for (const [w, h, tag] of [[375, 812, "375"], [1280, 800, "1280"]] as const) {
  test(`the switch at ${tag}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await setup(page);
    await page.goto("/following");
    await expect(page.getByTestId("site-switch")).toBeVisible();
    await shot(page, `${tag}-1-both-following`);
    await page.getByTestId("site-switch").click();
    await page.getByTestId("site-menu").waitFor();
    await page.waitForTimeout(700);
    await shot(page, `${tag}-2-bubbles`);
    await page.getByTestId("site-ib").click();
    await page.waitForTimeout(900);
    await page.waitForTimeout(500);
    await shot(page, `${tag}-3-stinkbunny-following`);
    await page.getByTestId("tab-for-you").click();
    await page.getByTestId("ib-popular").waitFor();
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    await page.waitForTimeout(500);
    await shot(page, `${tag}-4-popular`);
    await page.getByTestId("tab-artists").click();
    await page.waitForTimeout(800);
    await shot(page, `${tag}-5-artists-stinkbunny`);
    await pickSite(page, "e6");
    await page.waitForTimeout(900);
    await page.getByTestId("tab-following").click();
    await page.waitForTimeout(800);
    await shot(page, `${tag}-6-elicks21-following`);
    await page.goto("/search");
    await pickSite(page, "both");
    await page.waitForTimeout(900);
    await shot(page, `${tag}-7-search-on-both`);
  });
}
