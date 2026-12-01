import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, pickSite, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Goo beside the switch (S5; DESIGN.md "Goo beside the switch", owner-locked 2026-12-01): the goo treats the switch as a tab and
 * nothing moves; where it covers the switch the switch shows through in Goo Ink; the secret tab comes out from behind the
 * switch (one tab's drag, the switch not moving, no gap); a sideways drag or scroll that starts on the switch does nothing to the
 * tabs; one goo for the whole app. Against the mocks.
 */
test.use({ viewport: { width: 375, height: 812 } });
test.beforeEach(({ hosts }) => hosts.allowE621());

const bar = (page: Page) => page.getByRole("navigation", { name: "Tabs" });
const sw = (page: Page) => page.getByTestId("site-switch");
const centre = async (page: Page, id: string) => {
  const b = (await page.getByTestId(id).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** What is on top at the middle of an element (the hit-test, so a clipped tab is not it). */
const topAt = (page: Page, id: string) =>
  page.evaluate((t) => {
    const r = document.querySelector(`[data-testid="${t}"]`)!.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null;
  }, id);
async function setup(page: Page, goo = 0) {
  await mockE621(page);
  const mock = await mockInkbunny(page, [{ id: 9001, artist: "Fox_Painter", favs: 7 }, { id: 9002, artist: "Fox_Painter" }]);
  await ibOn(page);
  if (goo) await page.addInitScript((n) => localStorage.setItem("e6ss:v1:goo", String(n)), goo);
  return mock;
}
async function drag(page: Page, from: { x: number; y: number }, dx: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y);
  await page.mouse.up();
}

test("the secret tab comes out from behind the switch: one tab's drag takes Following out and brings Goo into Settings' place; the switch does not move", async ({ page }) => {
  await setup(page);
  await page.goto("/settings");
  await expect(sw(page)).toBeVisible();
  await page.waitForTimeout(600);
  const settings = await centre(page, "tab-settings");
  const following = await centre(page, "tab-following");
  const cap = (await sw(page).boundingBox())!;
  // shut, Goo is behind the divider: nothing there takes a touch
  expect(await topAt(page, "tab-goo")).not.toBe("tab-goo");
  // the track ends 3 before the divider, cut straight: in that gap the secret tab (which lies under it) takes no touch
  const gap = await page.evaluate(() => {
    const d = document.querySelector(".tube-div")!.getBoundingClientRect();
    const e = document.elementFromPoint(d.left - 4, d.top + d.height / 2);
    return e?.closest("[data-testid]")?.getAttribute("data-testid") ?? null;
  });
  expect(gap).not.toBe("tab-goo");
  await drag(page, { x: following.x + 20, y: following.y }, -90);
  await expect(bar(page)).toHaveAttribute("data-open", "");
  await page.waitForTimeout(900);
  const goo = await centre(page, "tab-goo");
  expect(Math.abs(goo.x - settings.x)).toBeLessThan(3);
  expect(await topAt(page, "tab-goo")).toBe("tab-goo");
  // Following left at the left end: nothing of it takes a touch; and the switch stood still
  expect(await topAt(page, "tab-following")).not.toBe("tab-following");
  expect(await sw(page).boundingBox()).toEqual(cap);
  // a drag back shuts it
  await drag(page, { x: goo.x, y: goo.y }, 90);
  await expect(bar(page)).not.toHaveAttribute("data-open", "");
  await page.waitForTimeout(900);
  const back = await centre(page, "tab-following");
  expect(Math.abs(back.x - following.x)).toBeLessThan(3);
});

test("a sideways drag or scroll that starts on the switch does nothing to the tabs (its own gestures still work)", async ({ page }) => {
  await setup(page);
  await page.goto("/settings");
  await expect(sw(page)).toBeVisible();
  await page.waitForTimeout(600);
  const before = await centre(page, "tab-following");
  const s = await centre(page, "site-switch");
  await drag(page, s, -120);
  await page.waitForTimeout(500);
  await expect(bar(page)).not.toHaveAttribute("data-open", "");
  expect(await centre(page, "tab-following")).toEqual(before);
  // a sideways wheel over it, too
  await page.mouse.move(s.x, s.y);
  await page.mouse.wheel(260, 0);
  await page.waitForTimeout(500);
  await expect(bar(page)).not.toHaveAttribute("data-open", "");
  // and over the tabs the same wheel does open the secret one (the guard is the switch's alone)
  const t = await centre(page, "tab-artists");
  await page.mouse.move(t.x, t.y);
  await page.mouse.wheel(260, 0);
  await expect(bar(page)).toHaveAttribute("data-open", "");
  // the switch's own flick still goes to the next side
  await page.waitForTimeout(700);
  const c = await centre(page, "site-switch");
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x, c.y - 10);
  await page.mouse.move(c.x, c.y - 30);
  await page.mouse.up();
  await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
});

test("goo that covers the switch shows it through in Goo Ink: a one-colour mark with the Play cut out, and the name; stInkBunny's is its grey", async ({ page }) => {
  await setup(page, 60);
  await page.goto("/settings");
  await expect(bar(page)).toHaveAttribute("data-goo", "", { timeout: 6000 });
  await page.waitForTimeout(1500);
  // the goo lies along the top edge, 90% along: over the switch's place
  const over = await page.evaluate(() => {
    const g = document.querySelector(".goo-body")!.getBoundingClientRect();
    const s = document.querySelector('[data-testid="site-switch"]')!.getBoundingClientRect();
    return g.right > s.left && g.left < s.right + 60 && g.bottom > s.top - 10;
  });
  expect(over).toBe(true);
  if (process.env.E6_SHOTS) await bar(page).screenshot({ path: `${process.env.E6_SHOTS}/goo-switch.png` });
  const ink = bar(page).locator(".goo-ink-cap");
  await expect(ink.locator("text")).toHaveText("eLicks21");
  await expect(ink.locator("g > path")).toHaveAttribute("mask", /goo-play/);
  const fill = (n: string) => ink.locator(n).evaluate((e) => getComputedStyle(e).fill);
  expect(await fill("g > path")).toBe("rgb(53, 82, 127)");
  expect(await fill("text")).toBe("rgb(53, 82, 127)");
  // the ink sits where the switch does (not scrolled with the tabs)
  const a = (await ink.locator("text").boundingBox())!;
  const b = (await sw(page).boundingBox())!;
  expect(Math.abs(a.x + a.width / 2 - (b.x + b.width / 2))).toBeLessThan(4);
  // the lit tab's copy is the deeper navy, and there are no ears on eLicks21's mark
  const lit = () => bar(page).locator(".goo-ink-tab[data-on] text").evaluate((e) => getComputedStyle(e).fill);
  expect(await lit()).toBe("rgb(10, 29, 59)");
  await expect(ink.locator("g g > rect")).toHaveCount(0);
  // on stInkBunny's grey bar the copies are dark grey (#555753; #2E3436 for the lit tab), the mark has its two ears, and the second tab is Popular's flame
  await pickSite(page, "ib");
  await expect(ink.locator("text")).toHaveText("stInkBunny");
  expect(await fill("g > path")).toBe("rgb(85, 87, 83)");
  expect(await fill("text")).toBe("rgb(85, 87, 83)");
  await expect(ink.locator("g g > rect")).toHaveCount(2);
  expect(await ink.locator("g g > rect").first().evaluate((e) => getComputedStyle(e).fill)).toBe("rgb(85, 87, 83)");
  expect(await lit()).toBe("rgb(46, 52, 54)");
  await expect(bar(page).locator(".goo-ink-tab").nth(1).locator("text")).toHaveText("Popular");
  await expect(bar(page).locator(".goo-ink-tab").nth(1).locator("svg")).toHaveClass(/flame/);
  // and Both wears eLicks21's navy
  await pickSite(page, "both");
  await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  await expect.poll(() => fill("g > path")).toBe("rgb(53, 82, 127)");
});

test("one goo for the whole app: changing side changes no goo; an Inkbunny favorite adds a drop like an e621 one", async ({ page }) => {
  const mock = await setup(page, 25);
  await ibSignedIn(page, mock);
  await page.goto("/ib-artist/Fox_Painter");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect(bar(page)).toHaveAttribute("data-goo", "", { timeout: 6000 });
  const kept = () => page.evaluate(() => localStorage.getItem("e6ss:v1:goo") ?? sessionStorage.getItem("e6ss:v1:goo"));
  expect(await kept()).toBe("25");
  await pickSite(page, "e6");
  await pickSite(page, "both");
  await expect(bar(page)).toHaveAttribute("data-goo", "");
  expect(await kept()).toBe("25");
  // a heart on an Inkbunny post: the count is one more (the app's one goo)
  await pickSite(page, "ib");
  await page.goto("/ib-artist/Fox_Painter");
  await page.getByTestId("post-card").first().getByTestId("card-fav").click();
  await expect.poll(kept, { timeout: 6000 }).toBe("26");
});

test("Wipe clean's blade sweeps the whole bar, the switch included", async ({ page }) => {
  await setup(page, 40);
  await page.goto("/settings");
  await expect(bar(page)).toHaveAttribute("data-goo", "", { timeout: 6000 });
  await expect(sw(page)).toBeVisible();
  // the blade is above the switch in the stack (it is drawn last), and it reaches the bar's far end
  expect(await page.evaluate(() => {
    const n = document.querySelector(".tube")!;
    const s = n.querySelector('[data-testid="site-switch"]')!;
    const b = n.querySelector(".tube-blade")!;
    return !!(s.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { __x: number[] };
    w.__x = [];
    const b = document.querySelector(".tube-blade")!;
    const tick = () => {
      const r = b.getBoundingClientRect();
      if (+getComputedStyle(b).opacity > 0.1) w.__x.push(r.left + r.width / 2);
      requestAnimationFrame(tick);
    };
    tick();
  });
  await page.getByTestId("goo-wipe").click();
  await expect(bar(page)).not.toHaveAttribute("data-goo", "", { timeout: 5000 });
  const xs = await page.evaluate(() => (window as unknown as { __x: number[] }).__x);
  const s = (await sw(page).boundingBox())!;
  expect(xs.length).toBeGreaterThan(5);
  expect(Math.max(...xs)).toBeGreaterThan(s.x + s.width / 2);
});
