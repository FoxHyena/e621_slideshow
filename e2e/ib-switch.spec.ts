import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, pickSite, siteIs, switchTold, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The site switch (S5; docs/inkbunny/UX.md §13; DESIGN.md "One switch for both sites"): eLicks21 · stInkBunny · Both at the tab
 * bar's right end. Tap, flick up or down, press-slide-let go; one saved choice; the colours and the second tab follow it; Search
 * follows it (and asks on Both); with Inkbunny off there is no switch. Everything against the mocks.
 */

const PHONE = { width: 375, height: 812 };
// the app asks e621 for its own things whichever side is up (the guard is for Inkbunny screens that must not)
test.beforeEach(({ hosts }) => hosts.allowE621());
const KEY = "e6ss:v1:site";
const saved = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const sw = (page: Page) => page.getByTestId("site-switch");
const shell = (page: Page) => page.locator(".shell");

/** What the bar looks like on every frame from now: the pill's width, a tab's layout width, and whether the switch is there or fading. */
async function watchBar(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __rec: Record<string, number | boolean>[]; __raf: number };
    const seen = new Map<string, unknown>();
    (window as unknown as { __anims: unknown[] }).__anims = [];
    w.__rec = [];
    const look = () => {
      for (const a of document.getAnimations()) {
        const t = a.effect?.getTiming();
        const n = a as unknown as { animationName?: string; transitionProperty?: string };
        const e = a.effect as KeyframeEffect | null;
        const name = n.animationName ?? n.transitionProperty ?? "";
        const target = e?.target?.className?.toString() ?? "";
        const pseudo = e?.pseudoElement ?? "";
        const key = `${name}|${target}|${pseudo}`;
        if (seen.has(key)) continue;
        const rec = { name, duration: Number(t?.duration), delay: Number(t?.delay), easing: t?.easing ?? "", target, pseudo };
        seen.set(key, rec);
        (window as unknown as { __anims: unknown[] }).__anims.push(rec);
      }
    };
    // timers too: a busy machine skips frames, and a 300 ms fade must still be seen
    setInterval(look, 15);
    const tick = () => {
      look();
      const ind = document.querySelector(".tube-ind");
      const tab = document.querySelector<HTMLElement>('[data-testid="tab-following"]');
      const cap = document.querySelector<HTMLElement>('[data-testid="site-switch"]');
      w.__rec.push({
        leave: document.documentElement.hasAttribute("data-sw-leave"),
        sw: !!cap,
        capOpacity: cap ? +getComputedStyle(cap).opacity : -1,
        pill: ind ? parseFloat(getComputedStyle(ind, "::before").width) : 0,
        tab: tab ? tab.offsetWidth : 0,
      });
      w.__raf = requestAnimationFrame(tick);
    };
    tick();
  });
}
async function frames(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __rec: { leave: boolean; sw: boolean; capOpacity: number; pill: number; tab: number }[]; __raf: number };
    cancelAnimationFrame(w.__raf);
    return w.__rec;
  });
}
/** Every CSS animation and transition seen in the bar since `watchBar`, by name/property with its timing. */
async function running(page: Page) {
  return page.evaluate(() => (window as unknown as { __anims: { name: string; duration: number; delay: number; easing: string; target: string; pseudo: string }[] }).__anims);
}


/** A token as the page resolves it on the app's current site (a probe on .shell), as "rgb(...)". */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const p = document.createElement("span");
    p.style.color = `var(${n})`;
    document.querySelector(".shell")!.append(p);
    const c = getComputedStyle(p).color;
    p.remove();
    return c;
  }, name);
/** The two tones of a name inside `scope`: its main colour and its soft part's colour and opacity. */
const tones = (scope: ReturnType<Page["locator"]>) =>
  scope.locator(".wm").first().evaluate((w) => {
    const i = w.querySelector("i");
    return { main: getComputedStyle(w).color, soft: i ? getComputedStyle(i).color : "", opacity: i ? getComputedStyle(i).opacity : "" };
  });

async function setup(page: Page) {
  await mockE621(page);
  const mock = await mockInkbunny(page);
  await ibOn(page);
  return mock;
}
/** The centre of the switch, for a flick or a press. */
async function centre(page: Page) {
  const b = (await sw(page).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function flick(page: Page, dy: number) {
  await page.waitForTimeout(700);
  const { x, y } = await centre(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2);
  await page.mouse.move(x, y + dy);
  await page.mouse.up();
}

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("with Inkbunny off there is no switch, and the tab bar is as it was: four tabs, For You second", async ({ page }) => {
    await mockE621(page);
    await page.goto("/following");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await expect(sw(page)).toHaveCount(0);
    const tab = (await page.getByTestId("tab-following").boundingBox())!;
    // 84 wide, as before the switch (DESIGN.md "Tab bar")
    expect(tab.width).toBeGreaterThan(80);
    // a saved stInkBunny means nothing without Inkbunny
    await page.addInitScript((k) => localStorage.setItem(k, '"ib"'), KEY);
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(sw(page)).toHaveCount(0);
  });

  test("with Inkbunny on: the mark and name of the side you are on, the four tabs narrower, eLicks21 first", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    await expect(sw(page)).toHaveAccessibleName(/Showing eLicks21/);
    await expect(sw(page)).toContainText("eLicks21");
    const tab = (await page.getByTestId("tab-following").boundingBox())!;
    expect(tab.width).toBeGreaterThan(64);
    expect(tab.width).toBeLessThan(78);
    // the switch stands right of the four tabs, level with them
    const cap = (await sw(page).boundingBox())!;
    const last = (await page.getByTestId("tab-settings").boundingBox())!;
    expect(cap.x + cap.width / 2).toBeGreaterThan(last.x + last.width / 2 + 40);
    expect(cap.width).toBeGreaterThan(60);
    // nothing is written until a side is picked
    expect(await saved(page)).toBeNull();
  });

  test("a tap raises three bubbles in order; a tap on one picks it; the choice is kept, and a reload shows it", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await sw(page).click();
    const menu = page.getByTestId("site-menu");
    await expect(menu).toBeVisible();
    await expect(sw(page)).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("menuitemradio")).toHaveText(["eLicks21", "stInkBunny", "Both"].map((t) => new RegExp(t)));
    await expect(menu.getByRole("menuitemradio", { name: /eLicks21/ })).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("site-ib").click();
    await expect(menu).toHaveCount(0);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(sw(page)).toContainText("stInkBunny");
    expect(await saved(page)).toBe('"ib"');
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
  });

  test("a tap anywhere else puts the bubbles away; Esc does too, and the switch has the focus again", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await sw(page).click();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await page.mouse.click(40, 200);
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    expect(await saved(page)).toBeNull();
    await sw(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("site-menu")).toBeVisible();
    // the keyboard lands on the side you are on, and the arrows walk the bubbles
    await expect(page.getByTestId("site-e6")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("site-ib")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    await expect(sw(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
  });

  test("a flick up is the next side, a flick down the one before, round and round, with no bubbles", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    // up from the last wraps to the first
    await flick(page, -30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    // down from the first wraps to the last, and back
    await flick(page, 30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await flick(page, 30);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    expect(await saved(page)).toBe('"ib"');
  });

  test("a short move or a sideways one is a tap or nothing, not a flick", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    const { x, y } = await centre(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y - 12);
    await page.mouse.up();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    expect(await saved(page)).toBeNull();
  });

  test("press, slide, let go: held 200 ms the bubbles rise under the thumb, the one under it grows, letting go picks it", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    const { x, y } = await centre(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    // (the bubbles are still rising when they appear: wait for them to settle, as a thumb sliding to one would)
    await page.waitForTimeout(700);
    const both = (await page.getByTestId("site-both").boundingBox())!;
    await page.mouse.move(both.x + both.width - 20, both.y + both.height / 2, { steps: 6 });
    await expect(page.getByTestId("site-both")).toHaveAttribute("data-hot", /^(true)?$/);
    await page.mouse.up();
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await expect(page.getByTestId("site-menu")).toHaveCount(0);
    // letting go anywhere else leaves them open
    await page.waitForTimeout(700);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await page.mouse.move(20, 300, { steps: 4 });
    await page.mouse.up();
    await expect(page.getByTestId("site-menu")).toBeVisible();
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  });

  test("the colours follow the switch, not the screen: stInkBunny is Inkbunny's on every screen, Both is navy and gold", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await pickSite(page, "ib");
    for (const tab of ["following", "for-you", "artists", "settings"]) {
      await page.getByTestId(`tab-${tab}`).click();
      await expect(shell(page), tab).toHaveAttribute("data-site", "ib");
    }
    expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe("#1B1F20");
    await pickSite(page, "both");
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(page.locator("html")).not.toHaveAttribute("data-site", /./);
    expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe("#020F23");
    // a link keeps its own site's colours: an Inkbunny post is Inkbunny's on eLicks21
    await pickSite(page, "e6");
    await page.goto("/ib-post/123");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    // and Following goes back to the switch's own
    await page.getByTestId("tab-following").click();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
  });

  test("stInkBunny's second tab is Popular (Today · Week · Month); eLicks21 and Both keep For You", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await pickSite(page, "ib");
    await expect(page.getByTestId("tab-for-you")).toHaveText("Popular");
    await page.getByTestId("tab-for-you").click();
    await expect(page).toHaveURL(/\/for-you$/);
    const pop = page.getByTestId("ib-popular");
    await expect(pop.getByRole("heading", { name: "Popular" })).toBeVisible();
    await expect(pop.getByTestId("post-card").first()).toBeVisible();
    await expect(page.getByTestId("chip-ib-days")).toContainText("Week");
    await page.getByTestId("chip-ib-days").click();
    await page.getByTestId("days-1").click();
    await expect(page.getByTestId("chip-ib-days")).toContainText("Today");
    await expect(pop.getByTestId("ib-popular-note")).toContainText("today");
    await pickSite(page, "both");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
    await expect(page.getByTestId("ib-popular")).toHaveCount(0);
    await pickSite(page, "e6");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
  });

  test("Search follows the switch: eLicks21's tags, stInkBunny's keywords, and on Both one box for both sites (it no longer asks)", async ({ page }) => {
    await setup(page);
    await page.goto("/search");
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    await expect(page.locator('[role="search"]').first()).toBeVisible();
    await expect(page.getByTestId("ib-search-note")).toHaveCount(0);
    await pickSite(page, "ib");
    await expect(page.getByTestId("ib-search-note")).toBeVisible();
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    // Popular is no longer Search's empty state
    await expect(page.getByTestId("ib-popular")).toHaveCount(0);
    await pickSite(page, "both");
    // Both is one box (S6, e2e/ib-mixed-search.spec.ts): the old question of which site is gone
    await expect(page.getByTestId("both-search-text")).toBeVisible();
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    expect(await saved(page)).toBe('"both"');
    await pickSite(page, "e6");
    await expect(page.getByTestId("search-site")).toHaveCount(0);
    await expect(page.getByTestId("ib-search-note")).toHaveCount(0);
  });

  test("stInkBunny's mark is centred with its ears: as much room above the ears as below the hexagon (INKBUNNY-SWITCH §8b, \"C. Between\")", async ({ page }) => {
    await setup(page);
    await page.goto("/search");
    await pickSite(page, "ib");
    await expect(page.getByTestId("ib-search-note")).toBeVisible();
    const mark = page.locator(".field-mark:visible").first();
    await expect(mark).toBeVisible();
    // the switch's change of side has settled (no transform on the field mid-flight)
    await page.waitForTimeout(700);
    const m = await mark.evaluate((mark) => {
      const field = mark.closest(".field6")!.getBoundingClientRect();
      const svg = mark.querySelector("svg")!;
      const top = Math.min(...[...svg.querySelectorAll(".sitemark-ear rect")].map((r) => r.getBoundingClientRect().top));
      const hex = svg.querySelector(":scope > path")!.getBoundingClientRect();
      const box = mark.getBoundingClientRect();
      return { above: top - field.top, below: field.bottom - hex.bottom, hexH: hex.height, box: box.height, field: field.height };
    });
    // the 20 mark in a 44 field: about 10.2 above the ears and below the hexagon (the design's numbers; measured 10.2 and 10.5, the ears'
    // rotated boxes), the hexagon 88% of the box's ink (0.94 × 2 × 0.88). Before the fix: 5 and 12.2.
    expect(m.field).toBe(44);
    expect(m.box).toBe(20);
    expect(Math.abs(m.above - m.below)).toBeLessThan(0.8);
    expect(m.above).toBeGreaterThan(9.4);
    expect(m.above).toBeLessThan(11);
    expect(m.hexH / m.box).toBeCloseTo(0.94 * 0.88, 2);
  });

  test("Following follows the switch: stInkBunny is the inbox, signed in or not", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibOn(page);
    await siteIs(page, "ib");
    await page.goto("/following");
    // signed out of Inkbunny: its own needs-sign-in block, and no e621 anywhere
    await expect(page.getByTestId("needs-sign-in")).toContainText("Sign in to Inkbunny");
    await expect(page.getByTestId("ib-following-sign-in")).toBeVisible();
    expect(mock.calls.filter((c) => c.script === "search").length).toBe(0);
  });

  test("Favorites follows the switch, and the old chips are gone", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibSignedIn(page, mock);
    await siteIs(page, "ib");
    await page.goto("/favorites");
    await expect(page.getByTestId("favorites-site")).toHaveCount(0);
    await expect(page.getByTestId("following-site")).toHaveCount(0);
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await expect(page.getByRole("heading", { name: "Your favorites" })).toBeVisible();
  });

  test("Both with only e621 signed in: the signed-in site shows, with a two-line banner on Following, Favorites and Artists, none on Search", async ({ page }) => {
    const e6 = await mockE621(page);
    e6.subscriptions = ["fox_artist"];
    await mockInkbunny(page);
    await ibOn(page);
    await siteIs(page, "both");
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    const banner = page.getByTestId("one-site-banner");
    await page.goto("/following");
    await expect(banner).toContainText("Only e621 is showing");
    await expect(banner).toContainText("Inkbunny isn't signed in");
    // no "Not now": it stays until the sign-in
    await expect(banner.getByRole("button")).toHaveText(["Sign in"]);
    await banner.getByTestId("one-site-sign-in").click();
    await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/favorites");
    await expect(banner).toContainText("Only e621 is showing");
    await page.goto("/artists");
    await expect(banner).toContainText("Only e621 is showing");
    await page.goto("/search");
    await expect(banner).toHaveCount(0);
    await expect(page.getByTestId("site-switch")).toHaveAttribute("data-site-is", "both");
  });

  test("Both with only Inkbunny signed in: Inkbunny shows, the banner says e621 isn't signed in, and its Sign in is e621's", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page);
    await ibSignedIn(page, mock);
    await siteIs(page, "both");
    await page.goto("/following");
    const banner = page.getByTestId("one-site-banner");
    await expect(banner).toContainText("Only Inkbunny is showing");
    await expect(banner).toContainText("e621 isn't signed in");
    await banner.getByTestId("one-site-sign-in").click();
    await expect(page.getByTestId("sheet-sign-in")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/favorites");
    await expect(banner).toContainText("Only Inkbunny is showing");
    await page.goto("/artists");
    await expect(banner).toContainText("Only Inkbunny is showing");
    // stInkBunny alone has no banner
    await pickSite(page, "ib");
    await expect(banner).toHaveCount(0);
  });

  test("first arrival: turning Inkbunny on in Settings brings the switch (on eLicks21) with one toast, once ever; off takes it away without one", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/settings/sources");
    await expect(sw(page)).toHaveCount(0);
    const wide = (await page.getByTestId("tab-following").boundingBox())!.width;
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    const toast = page.locator("[data-sonner-toast]").first();
    await expect(toast).toContainText("Inkbunny is on");
    await expect(toast).toContainText("Change sides at the end of the bar");
    await expect(toast.getByRole("button")).toHaveCount(0);
    // the tabs are narrower, and the app stays on eLicks21
    await expect.poll(async () => (await page.getByTestId("tab-following").boundingBox())!.width).toBeLessThan(wide - 8);
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    // off: the switch goes, the tabs widen, no toast
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveCount(0);
    await expect.poll(async () => (await page.getByTestId("tab-following").boundingBox())!.width).toBeGreaterThan(wide - 4);
    // on again: the ordinary toast now (the welcome is once ever)
    await page.getByRole("switch").first().click();
    await expect(page.locator("[data-sonner-toast]").last()).toContainText("Inkbunny turned on");
  });

  test("arrival: the switch grows in (500 ms, after 140), the divider fades in (300 ms, after 200), the tabs and the pill move over in 420 ms and the pill's width follows", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/settings/sources");
    await expect(page.getByTestId("tab-following")).toBeVisible();
    const wide = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tube-ind")!, "::before").width));
    expect(wide).toBeGreaterThan(80);
    await watchBar(page);
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toBeVisible();
    const a = await running(page);
    const grow = a.find((x) => x.name === "sw-grow");
    expect([grow?.duration, grow?.delay]).toEqual([500, 140]);
    // (a CSS animation's easing is its keyframes', so ask the style)
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".sw-face")!).animationTimingFunction)).toBe("cubic-bezier(0.3, 1.5, 0.5, 1)");
    const fade = a.find((x) => x.name === "sw-fade");
    expect([fade?.duration, fade?.delay]).toEqual([300, 200]);
    const pill = a.find((x) => x.name === "width" && x.pseudo === "::before");
    expect([pill?.duration, pill?.easing]).toEqual([420, "cubic-bezier(0.3, 1.3, 0.5, 1)"]);
    const slide = a.find((x) => x.name === "transform" && x.target.includes("tube-tab"));
    expect([slide?.duration, slide?.easing]).toEqual([420, "cubic-bezier(0.3, 1.3, 0.5, 1)"]);
    await page.waitForTimeout(700);
    const f = await frames(page);
    // the pill's width moves through the places between, ending at the narrower tab's
    const end = f[f.length - 1].pill;
    expect(end).toBeLessThan(wide - 8);
    expect(f.filter((x) => x.pill > end + 2 && x.pill < wide - 2).length).toBeGreaterThan(2);
    // and the arrival leaves nothing behind: not a cold load's state
    await expect(page.locator("html")).not.toHaveAttribute("data-sw-arrive", "", { timeout: 4000 });
  });

  test("turning Inkbunny off: the divider and switch fade out (160 ms), then the tabs move back to 84; the app is on eLicks21; no toast", async ({ page }) => {
    await setup(page);
    await switchTold(page);
    await page.goto("/settings/sources");
    await expect(sw(page)).toBeVisible();
    await page.waitForTimeout(800);
    const toasts = await page.locator("[data-sonner-toast]").count();
    await watchBar(page);
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveCount(0);
    await page.waitForTimeout(700);
    const f = await frames(page);
    const gone = f.findIndex((x) => !x.sw);
    expect(gone).toBeGreaterThan(0);
    // before the tabs moved (their width is where they were), the switch faded: still there, going, and the bar's flag was up
    const before = f.slice(0, gone);
    expect(before.some((x) => x.leave && x.sw)).toBe(true);
    expect(before.every((x) => x.tab < 70)).toBe(true);
    expect(Math.min(...before.map((x) => x.capOpacity))).toBeLessThan(0.5);
    // then the switch is gone and the tabs are 84 again, the pill with them
    const after = f.slice(gone);
    expect(after.every((x) => !x.leave)).toBe(true);
    expect(after[after.length - 1].tab).toBeGreaterThan(80);
    expect(after[after.length - 1].pill).toBeGreaterThan(80);
    // the pill's width moves back through the places between (420 ms)
    expect(after.filter((x) => x.pill > 67 && x.pill < 83).length).toBeGreaterThan(2);
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    expect(await page.locator("[data-sonner-toast]").count()).toBeLessThanOrEqual(toasts);
  });

  test("arrival and leaving from a link: the post's switch plays the same arrival and the once-ever welcome (one toast), and the user stays on the post", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page, [{ id: 9001, artist: "Fox_Painter" }]);
    await page.goto("/ib-post/9001");
    await expect(page.getByTestId("post-card")).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await watchBar(page);
    await page.getByTestId("ib-show-switch").click();
    await expect(sw(page)).toBeVisible();
    const grow = (await running(page)).find((x) => x.name === "sw-grow");
    expect([grow?.duration, grow?.delay]).toEqual([500, 140]);
    const toast = page.locator("[data-sonner-toast]");
    await expect(toast).toHaveCount(1);
    await expect(toast).toContainText("Inkbunny is on");
    await expect(toast).toContainText("Change sides at the end of the bar");
    await expect(toast.getByRole("button")).toHaveCount(0);
    // stays on the post the link asked for, whatever side the switch is on
    await expect(page).toHaveURL(/\/ib-post\/9001$/);
    await expect(page.getByTestId("post-card")).toBeVisible();
    // the welcome was said: turned off and on again, the ordinary toast with Undo, and never both
    await page.getByTestId("ib-show-switch").click();
    await expect(sw(page)).toHaveCount(0);
    await page.getByTestId("ib-show-switch").click();
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Inkbunny turned on");
    await expect(page.locator("[data-sonner-toast]").first().getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(page.locator("[data-sonner-toast]", { hasText: "Inkbunny is on" })).toHaveCount(0);
  });

  test("a keyword on a link turns Inkbunny on with the arrival and the welcome, then searches it", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/ib-post/9000");
    await expect(page.getByTestId("post-card")).toBeVisible();
    await page.getByTestId("post-tag").nth(1).click();
    await page.getByTestId("tag-action-search").click();
    await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox/);
    await expect(sw(page)).toBeVisible();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
    await expect(page.locator("[data-sonner-toast]")).toContainText("Inkbunny is on");
  });

  test("reduced motion: the switch is simply there, and simply gone", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/settings/sources");
    await expect(page.getByTestId("tab-following")).toBeVisible();
    await watchBar(page);
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toBeVisible();
    const a = await running(page);
    expect(a.filter((x) => ["sw-grow", "sw-fade"].includes(x.name))).toHaveLength(0);
    expect(a.filter((x) => (x.pseudo === "::before" && x.name === "width") || x.target.includes("tube"))).toHaveLength(0);
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Inkbunny is on");
    await page.getByRole("switch").first().click();
    await expect(sw(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    const f = await frames(page);
    // never faded, never half-way: the pill is one width or the other on every frame
    expect(f.some((x) => x.leave)).toBe(false);
    expect(f.every((x) => x.pill < 70 || x.pill > 80)).toBe(true);
    expect(f[f.length - 1].pill).toBeGreaterThan(80);
  });

  test("the name wears the wordmark's two tones at every size: main in the text colour, the soft part in Link at full strength (bar, bubbles); a lit bubble's soft part is 85%", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    for (const side of ["e6", "ib"] as const) {
      if (side === "ib") await pickSite(page, "ib");
      await expect(sw(page)).toHaveAttribute("data-site-is", side);
      await expect.poll(async () => (await tones(sw(page))).soft).toBe(await token(page, "--color-link"));
      const bar = await tones(sw(page));
      expect(bar.main).toBe(await token(page, "--color-fg"));
      expect(bar.opacity).toBe("1");
      // the bubbles: three names, white and Link; the lit one is one colour with its soft part at 85%
      await sw(page).click();
      await page.waitForTimeout(600);
      const other = side === "e6" ? "site-ib" : "site-e6";
      const rest = await tones(page.getByTestId(other));
      expect(rest.main).toBe(await token(page, "--color-fg"));
      expect(rest.soft).toBe(await token(page, "--color-link"));
      expect(rest.opacity).toBe("1");
      const lit = await tones(page.getByTestId(`site-${side}`));
      expect(lit.main).toBe(await token(page, "--color-gold"));
      expect(lit.soft).toBe(lit.main);
      expect(lit.opacity).toBe("0.85");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("site-menu")).toHaveCount(0);
    }
  });

  test("an older build's chip is the first pick: Following's, then Favorites'; picking wins from then on", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => {
      if (!localStorage.getItem("seeded")) {
        localStorage.setItem("seeded", "1");
        localStorage.setItem("e6ss:v1:feed-chip:favorites", '"ib"');
      }
    });
    await page.goto("/following");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await pickSite(page, "e6");
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    expect(await saved(page)).toBe('"e6"');
  });

  test("turning Inkbunny off takes the switch away and the app is eLicks21's again; on, it is where it was left", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    // seeded once per tab, so a reload keeps what the page changed
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true }));
      localStorage.setItem("e6ss:v1:site", '"ib"');
    });
    await page.goto("/settings");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await page.evaluate(() => localStorage.removeItem("e6ss:v1:sources"));
    await page.reload();
    await expect(sw(page)).toHaveCount(0);
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await expect(page.getByTestId("tab-for-you")).toHaveText("For You");
  });
});

test.describe("on a phone narrower than 360 (owner: A. Mark only)", () => {
  /** The switch's box, the mark's, and the lit tab's name against its own box. */
  const measure = (page: Page) =>
    page.evaluate(() => {
      const cap = document.querySelector<HTMLElement>('[data-testid="site-switch"]')!;
      const box = (e: Element) => e.getBoundingClientRect();
      const c = box(cap);
      const mk = cap.querySelector<HTMLElement>(".sitemark")!;
      const m = box(mk);
      const tab = document.querySelector<HTMLElement>('[data-testid="tab-following"]')!;
      const t = box(tab);
      const name = box(tab.querySelector("span")!);
      return { w: cap.offsetWidth, text: cap.innerText.trim(), dx: m.left + m.width / 2 - (c.left + c.width / 2), dy: m.top + m.height / 2 - (c.top + c.height / 2), mark: mk.offsetWidth, tab: tab.offsetWidth, gap: t.right - name.right };
    });

  for (const width of [320, 359]) {
    test(`at ${width} wide the switch is its mark alone, 46 wide and centred; it still says its side; the bubbles keep their names; the tabs take the room`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await setup(page);
      await page.goto("/following");
      await sw(page).click();
      await page.getByTestId("site-ib").click();
      await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
      await expect(sw(page)).toHaveAttribute("data-mark-only", "true");
      await expect(sw(page)).toHaveAccessibleName(/^Showing stInkBunny\. Choose a side/);
      // the rolled-in face settles before it is measured
      await page.waitForTimeout(500);
      const m = await measure(page);
      expect(m.w).toBe(46);
      expect(m.text).toBe("");
      // its layout width: the bar's end is turned, so its on-screen box is a little wider
      expect(m.mark).toBe(24);
      expect(Math.abs(m.dx)).toBeLessThan(1.5);
      expect(Math.abs(m.dy)).toBeLessThan(1.5);
      if (width === 320) {
        // the designer's measure: each tab 56.8 where it would be 51.8, and "Following" clear of its pill's end
        expect(m.tab).toBeGreaterThanOrEqual(56);
        expect(m.tab).toBeLessThanOrEqual(58);
        expect(m.gap).toBeGreaterThan(3.5);
      } else {
        // a 327 bar: the 20 the switch gives back goes to the tabs here too (61.8 each at 360, with the name)
        expect(m.tab).toBeGreaterThanOrEqual(66);
        expect(m.tab).toBeLessThanOrEqual(68);
      }
      await sw(page).click();
      await expect(page.getByTestId("site-menu").getByRole("menuitemradio")).toHaveText(["eLicks21", "stInkBunny", "Both"].map((t) => new RegExp(t)));
    });
  }

  test("at 360 and wider nothing changes: the mark and the name, 66 wide", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 700 });
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await expect(sw(page)).not.toHaveAttribute("data-mark-only", /.*/);
    await expect(sw(page)).toContainText("eLicks21");
    const m = await measure(page);
    expect(m.w).toBe(66);
    // the designer's measure on a 360 phone: each tab 61.8
    expect(m.tab).toBeGreaterThanOrEqual(61);
    expect(m.tab).toBeLessThanOrEqual(63);
  });

  test("turning the phone (or a window narrowed past 360) changes it at once", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toContainText("eLicks21");
    await page.setViewportSize({ width: 320, height: 700 });
    await expect(sw(page)).toHaveAttribute("data-mark-only", "true");
    await expect(sw(page)).not.toContainText("eLicks21");
    await page.setViewportSize({ width: 375, height: 700 });
    await expect(sw(page)).toContainText("eLicks21");
  });
});

test.describe("on a computer", () => {
  const menu = (page: Page) => page.getByTestId("site-menu");

  test("the sidebar's first row IS the switch (no extra row): the side's mark and name, a chevron; a click opens the Menu, a pick changes the app's colours", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await expect(sw(page)).toContainText("eLicks21");
    // one row: the first, where the app's mark and name stood; it has the chevron, and nothing else sits between it and the tabs
    await expect(page.locator(".side-brand")).toHaveCount(1);
    await expect(sw(page)).toHaveClass(/side-brand/);
    await expect(sw(page).locator(".sw-chev")).toBeVisible();
    const mark = (await sw(page).locator(".sitemark").boundingBox())!;
    expect([Math.round(mark.width), Math.round(mark.height)]).toEqual([36, 36]);
    const row = (await sw(page).boundingBox())!;
    const chev = (await sw(page).locator(".sw-chev").boundingBox())!;
    expect([Math.round(chev.width), Math.round(row.x + row.width - (chev.x + chev.width))]).toEqual([16, 8]);
    const tabs = (await page.getByTestId("tab-following").boundingBox())!;
    expect(tabs.y - (row.y + row.height)).toBeLessThan(30);
    await sw(page).click();
    await page.waitForTimeout(400);
    // the app's own dropdown, the Menu: 216 wide, 4 under the row, its left edge 4 before the row's, three 44 rows, no bubbles
    await expect(menu(page)).toBeVisible();
    await expect(page.locator(".sw-bubbles")).toHaveCount(0);
    const drop = (await menu(page).locator(".drop").boundingBox())!;
    expect(Math.round(drop.width)).toBe(216);
    expect(Math.round(drop.y - (row.y + row.height))).toBe(4);
    expect(Math.round(drop.x - (row.x - 4))).toBe(0);
    await expect(menu(page).getByRole("radio")).toContainText(["eLicks21", "stInkBunny", "Both"]);
    const rows = await menu(page).locator(".menu-row").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(rows).toEqual([44, 44, 44]);
    await expect(menu(page).getByTestId("site-e6")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("site-ib").click();
    await expect(menu(page)).toHaveCount(0);
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await expect(page.getByTestId("tab-for-you")).toContainText("Popular");
    await page.reload();
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
  });

  test("the name wears the wordmark's two tones in the sidebar row and in every row of the Menu; the capsule alone marks the chosen row", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    for (const side of ["e6", "ib"] as const) {
      if (side === "ib") await pickSite(page, "ib");
      await expect(sw(page)).toHaveAttribute("data-site-is", side);
      await expect.poll(async () => (await tones(sw(page))).soft).toBe(await token(page, "--color-link"));
      const row = await tones(sw(page));
      expect(row.main).toBe(await token(page, "--color-fg"));
      expect(row.opacity).toBe("1");
      await sw(page).click();
      await expect(menu(page)).toBeVisible();
      for (const t of ["site-e6", "site-ib", "site-both"]) {
        const names = await tones(page.getByTestId(t).locator(".sw-opt"));
        expect(names.main, t).toBe(await token(page, "--color-fg"));
        // (Both has no soft part to speak of: its name is one word)
        if (t !== "site-both") {
          expect(names.soft, t).toBe(await token(page, "--color-link"));
          expect(names.opacity, t).toBe("1");
        }
      }
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
    }
  });

  test("the Menu opens with Enter or Space, closes with Esc or a click outside, and the switch has the focus again", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await sw(page).focus();
    await page.keyboard.press("Enter");
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(sw(page)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(menu(page)).toBeVisible();
    await page.getByTestId("drop-outside").click({ position: { x: 900, y: 500 } });
    await expect(menu(page)).toHaveCount(0);
    expect(await saved(page)).toBeNull();
  });

  test("press, slide, let go with a mouse: held 200 ms the Menu opens, letting go on a row picks it", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await page.waitForTimeout(500);
    const { x, y } = await centre(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(350);
    await expect(menu(page)).toBeVisible();
    const target = (await page.getByTestId("site-both").boundingBox())!;
    await page.mouse.move(target.x + 40, target.y + 22, { steps: 4 });
    await expect(page.getByTestId("site-both").locator("[data-to]")).toHaveAttribute("data-hot", "true");
    await page.mouse.up();
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await expect(menu(page)).toHaveCount(0);
  });

  test("S is the next side, Shift S the one before, round and round; a field keeps its S; the wheel does not change sides", async ({ page }) => {
    await setup(page);
    await page.goto("/following");
    await expect(sw(page)).toBeVisible();
    await page.keyboard.press("s");
    await expect(sw(page)).toHaveAttribute("data-site-is", "ib");
    await page.keyboard.press("s");
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await page.keyboard.press("s");
    await expect(sw(page)).toHaveAttribute("data-site-is", "e6");
    await page.keyboard.press("Shift+S");
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    await page.getByTestId("tab-following").hover();
    await page.mouse.wheel(0, 300);
    await page.mouse.wheel(300, 0);
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    // in a field the letter is a letter
    await page.goto("/search");
    const field = page.locator('[role="search"] input, [role="search"] textarea, [role="search"] [contenteditable]').first();
    await field.focus();
    await page.keyboard.type("sss");
    await expect(field).toHaveValue("sss");
    await expect(sw(page)).toHaveAttribute("data-site-is", "both");
  });

  test("Keyboard shortcuts lists S only while Inkbunny is on", async ({ page }) => {
    await setup(page);
    await page.goto("/settings");
    await page.getByTestId("app-keys").click();
    await expect(page.getByTestId("sheet-keys")).toContainText("Next side, the side before");
  });

  test("Keyboard shortcuts has no S with Inkbunny off", async ({ page }) => {
    await mockE621(page);
    await page.goto("/settings");
    await page.getByTestId("app-keys").click();
    await expect(page.getByTestId("sheet-keys")).toContainText("Play from this post");
    await expect(page.getByTestId("sheet-keys")).not.toContainText("Next side");
  });

  test("the welcome toast on a computer says where the switch is: the top of the sidebar", async ({ page }) => {
    await mockE621(page);
    await mockInkbunny(page);
    await page.goto("/settings");
    await page.getByTestId("sources-ib-switch").click();
    const toast = page.locator("[data-sonner-toast]").first();
    await expect(toast).toContainText("Inkbunny is on");
    await expect(toast).toContainText("Change sides at the top of the sidebar");
    await expect(sw(page)).toHaveClass(/side-brand/);
  });

  test.describe("icon-only sidebar (900 to 1099)", () => {
    test.use({ viewport: { width: 1000, height: 760 } });
    test("the mark alone is the switch; the Menu opens at its full 216 over the page", async ({ page }) => {
      await setup(page);
      await page.goto("/following");
      await expect(sw(page)).toBeVisible();
      await expect(sw(page).locator(".wm")).toBeHidden();
      await expect(sw(page).locator(".sw-chev")).toBeHidden();
      await sw(page).click();
      const drop = (await menu(page).locator(".drop").boundingBox())!;
      expect(Math.round(drop.width)).toBe(216);
      const m = (await sw(page).boundingBox())!;
      // under the 52 wash, centred on the mark
      expect(Math.round(drop.x - (m.x + m.width / 2 - 26))).toBe(0);
      await page.getByTestId("site-both").click();
      await expect(sw(page)).toHaveAttribute("data-site-is", "both");
    });
  });

  test("with Inkbunny off the sidebar has no switch", async ({ page }) => {
    await mockE621(page);
    await page.goto("/following");
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
  });
});
