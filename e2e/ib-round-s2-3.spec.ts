import { expect } from "@playwright/test";
import { ibOn, mockInkbunny, test } from "./ib-mock";
import { mockE621 } from "./mock";

test.describe("S2 UX round 3: the 1280 sidebar footer", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("'e621: Not signed in' is readable in full, not cut with an ellipsis", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page, []);
    await ibOn(page);
    await page.goto("/settings");
    const b = page.getByTestId("side-account").locator("b").first();
    await expect(b).toHaveText("e621: Not signed in");
    const cut = await b.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    expect(cut).toBe(false);
    // balanced, so no word is left alone on the second line (round 4): at most two lines
    const lines = await b.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBeLessThanOrEqual(2);
    expect(await b.evaluate((el) => getComputedStyle(el).textWrapStyle)).toBe("balance");
  });
});
