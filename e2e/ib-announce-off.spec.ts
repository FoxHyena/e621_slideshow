import { expect, mockInkbunny, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The "Inkbunny is here" sheet's release gate, CLOSED (docs/inkbunny/DECISIONS.md, 2026-12-01: "a flag in vercel"). This spec
 * runs on the ordinary "app" server, which is built without NEXT_PUBLIC_IB_ANNOUNCE like production before the release: the
 * sheet never shows, on a first open or any other, and its code is not even fetched.
 */
test.beforeEach(({ hosts }) => hosts.allowE621());
test.use({ viewport: { width: 375, height: 812 } });

test("with the gate off a first open shows nothing, marks nothing, and never loads the sheet's code", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page);
  const scripts: Promise<string>[] = [];
  page.on("response", (r) => {
    if (r.request().resourceType() === "script") scripts.push(r.text().catch(() => ""));
  });
  await page.goto("/");
  await expect(page.getByTestId("tab-following")).toBeVisible();
  await page.waitForTimeout(5000);
  await expect(page.getByTestId("sheet-ib-announce")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:ib-announced"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:sources"))).toBeNull();
  // none of the scripts the page fetched has the sheet in it
  const code = (await Promise.all(scripts)).join("\n");
  expect(code.length).toBeGreaterThan(1000);
  expect(code).not.toContain("Turn on Inkbunny");
  expect(code).not.toContain("ib-announce");
  // and nothing in the address asks for it
  await page.goto("/?ib-announce=1");
  await page.waitForTimeout(3500);
  await expect(page.getByTestId("sheet-ib-announce")).toHaveCount(0);
});
