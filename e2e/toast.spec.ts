import { expect, test, type Page } from "@playwright/test";
import { mockE621 } from "./mock";

/**
 * The toast (DESIGN.md "Toast"): a mark always, the words, at most one way back, one at a time. Since
 * 2026-11-30 (owner-locked): centred on Play's line, at most the screen less 160 wide, its words wrapping
 * to two even lines (a name never broken), and the action a glyph in a round button.
 */

const SHOTS = process.env.E6_SHOTS;
test.use({ viewport: { width: 375, height: 812 } });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};
const toast = (page: Page) => page.locator("[data-sonner-toast]");

test("a follow's toast wears the artist's mark and Undo with its ring; Undo unfollows", async ({ page }) => {
  const mock = await mockE621(page, [{ id: 1150, artist: "fox_artist" }]);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto("/artist/fox_artist");
  await page.getByTestId("follow-button").click();
  await expect(toast(page)).toContainText("Following fox artist");
  await expect(toast(page).locator(".toast6-mark [data-testid=avatar]")).toHaveAttribute("data-seed", "fox_artist");
  const undo = toast(page).getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  // the action is a 28 round button with the undo glyph; its word is its label and its title
  const u = (await undo.boundingBox())!;
  expect([Math.round(u.width), Math.round(u.height)]).toEqual([28, 28]);
  await expect(undo.locator("svg")).toHaveCount(1);
  await expect(undo.locator("[title=Undo]")).toHaveCount(1);
  await shot(page, "toast-follow");
  await undo.click();
  await expect.poll(() => mock.followWrites.map((w) => w.method)).toEqual(["POST", "DELETE"]);
});

test("a plain toast still has its mark; a new toast replaces the one showing", async ({ page }) => {
  await mockE621(page);
  await page.goto("/settings/content");
  await page.getByTestId("rating-e").uncheck();
  await page.getByTestId("rating-q").uncheck();
  await page.getByTestId("rating-s").click();
  await expect(toast(page)).toHaveText("Keep at least one rating on");
  const mark = await toast(page).evaluate((el) => getComputedStyle(el, "::before").width);
  expect(mark).toBe("28px");
  await shot(page, "toast-plain");
  // no Play on this screen: still on Play's line, centred on the page (less any scrollbar; polled: it slides in)
  await expect
    .poll(() =>
      toast(page).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return [Math.round(innerHeight - (b.y + b.height / 2)), Math.round(b.x + b.width / 2 - document.documentElement.clientWidth / 2)];
      }),
    )
    .toEqual([128, 0]);
  await page.getByTestId("blacklist-import").click();
  await expect(toast(page).filter({ hasText: "from the preset" })).toBeVisible();
  await expect(page.locator("[data-sonner-toast][data-visible=true]")).toHaveCount(1);
  // the one it replaced is gone for the keyboard too
  const hidden = page.locator("[data-sonner-toast][data-visible=false]");
  if (await hidden.count()) await expect(hidden.first()).toHaveCSS("visibility", "hidden");
});

test("a long message wraps to two even lines, keeps a name whole, and the toast hugs its words between Play and the arrow", async ({ page }) => {
  const long = "a_very_long_artist_name_that_never_ends";
  await mockE621(page, [{ id: 1150, artist: long }]);
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto(`/artist/${long}`);
  await page.getByTestId("follow-button").click();
  const t = toast(page).filter({ hasText: "Following" });
  await expect(t).toBeVisible();
  // taller than 44: its bottom on Play's (100), growing upward (polled: it slides in)
  await expect.poll(() => t.evaluate((el) => [Math.round(el.getBoundingClientRect().height), Math.round(innerHeight - el.getBoundingClientRect().bottom)])).toEqual([56, 100]);
  const m = await t.evaluate((el) => {
    const nm = el.querySelector(".toast6-nm") as HTMLElement;
    const text = el.querySelector(".toast6-text") as HTMLElement;
    const r = el.getBoundingClientRect();
    return { w: r.width, nmH: nm.getBoundingClientRect().height, cut: nm.scrollWidth > nm.clientWidth, textW: text.getBoundingClientRect().width };
  });
  // two lines: "Following" over the name, which is one line ending in "…"
  expect(m.nmH).toBe(20);
  expect(m.cut).toBe(true);
  // never wider than the screen less 160 (215 at 375)
  expect(m.w).toBeLessThanOrEqual(215);
  await shot(page, "toast-long");
});

test("a short message that wraps hugs its longest line, not the widest it could be", async ({ page }) => {
  await mockE621(page, [{ id: 1150, artist: "fox_artist" }]);
  await page.goto("/settings/content");
  await page.getByTestId("rating-e").uncheck();
  await page.getByTestId("rating-q").uncheck();
  await page.getByTestId("rating-s").click();
  const t = toast(page);
  await expect(t).toHaveText("Keep at least one rating on");
  // the words' box ends at their longest line: no empty room at the right
  await expect
    .poll(() =>
      t.evaluate((el) => {
        const text = el.querySelector(".toast6-text") as HTMLElement;
        const title = el.querySelector(".toast6-title") as HTMLElement;
        const r = document.createRange();
        r.selectNodeContents(title);
        const right = Math.max(...[...r.getClientRects()].map((q) => q.right));
        return Math.round(text.getBoundingClientRect().right - right);
      }),
    )
    .toBeLessThanOrEqual(9);
});
