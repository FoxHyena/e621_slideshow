import { expect, test, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The player's slideshow styles (DESIGN.md "Slideshow styles"), on the stages the player shares
 * with the old app: ported from the classic slideshow's flows when it was removed (2026-11-28).
 */

const slide = (page: Page) => page.locator("[data-testid=slide-image],[data-testid=slide-video]");

/** Results for "wolf" in the player at `first`, with these playback settings. */
async function play(page: Page, playback: Record<string, unknown>, first: number, specs?: MockPostSpec[]) {
  await mockE621(page, specs);
  await page.addInitScript((p) => localStorage.setItem("e6ss:v1:playback", JSON.stringify(p)), playback);
  await page.goto(`/search?tags=wolf&play=${first}`);
  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(first));
}

test("the previous image fades out instead of staying underneath", async ({ page }) => {
  await play(page, { intervalSec: 60, transition: "fade" }, 1150);
  await page.keyboard.press("ArrowRight");
  await expect(slide(page)).toHaveAttribute("data-post-id", "1149");
  const prev = page.getByTestId("previous-layer");
  await expect(prev).toHaveCount(1);
  await expect.poll(() => prev.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
});

/** Where each style keeps the posts shown before the current one. */
const KEPT: Record<string, string> = { prints: "print", collage: "collage-tile", kenburns: "previous-layer", reflections: "previous-layer" };

for (const style of ["prints", "kenburns", "collage", "reflections"]) {
  test(`${style}: plays a video, advances, and keeps the previous post on screen`, async ({ page }) => {
    await play(page, { style, intervalSec: 1 }, 3, [{ id: 3, ext: "webm", duration: 2 }, { id: 2 }, { id: 1 }]);
    await expect(page.getByTestId(`${style}-stage`)).toBeVisible();
    const video = page.getByTestId("slide-video");
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
    await expect(slide(page)).toHaveAttribute("data-post-id", "2", { timeout: 5000 });
    const kept = page.getByTestId(KEPT[style]);
    await expect(kept.first()).toBeAttached();
    // The video's background copy is its poster, never a second player.
    await expect(page.getByTestId("player").locator("video")).toHaveCount(0);
    if (style === "prints" || style === "collage") await expect(kept.and(page.locator('[data-post-id="3"]'))).toBeAttached();
    // (the video's scene fades out, then leaves)
    if (style === "prints")
      await expect
        .poll(() =>
          page.evaluate(() => {
            const el = document.querySelector('[data-testid=prints-scene][data-scene-id="3"]');
            return el ? getComputedStyle(el).opacity : "gone";
          }),
        )
        .toMatch(/^(0|gone)$/);
  });
}

test("prints: one colour print over a grey heap; each slide dips to black and arrives whole", async ({ page }) => {
  await play(page, { style: "prints", intervalSec: 60 }, 1150);
  const scene = (id: number) => page.locator(`[data-testid=prints-scene][data-scene-id="${id}"]`);
  const ids = (sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("data-post-id")));

  // A full heap from the first slide (drawn from upcoming posts), one focus print on top.
  await expect(scene(1150).getByTestId("prints-bg")).toHaveCount(6);
  await expect(scene(1150).getByTestId("print")).toHaveCount(1);
  const heap = await ids("[data-scene-id='1150'] [data-testid=prints-bg]");
  expect(heap).not.toContain("1150");

  await page.keyboard.press("ArrowRight");
  await expect(slide(page)).toHaveAttribute("data-post-id", "1149");
  // The focus print never animates on its own: no scale, always opaque; the scene layer fades it in.
  const pose = await scene(1149)
    .getByTestId("print")
    .evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { scale: Math.hypot(m.a, m.b), opacity: getComputedStyle(el).opacity };
    });
  expect(pose.scale).toBeCloseTo(1, 5);
  expect(pose.opacity).toBe("1");
  // (once its picture is in, it waits out the old scene's fade to black)
  await expect.poll(() => scene(1149).evaluate((el) => getComputedStyle(el).transitionDelay)).toBe("0.7s");
  await expect.poll(() => scene(1150).evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  await expect.poll(() => scene(1149).evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  // The old scene keeps its own heap while it fades.
  expect(await ids("[data-scene-id='1150'] [data-testid=prints-bg]")).toEqual(heap);
  await expect(page.getByTestId("print")).toHaveCount(2);
});

test("collage: the fourth post replaces the oldest tile", async ({ page }) => {
  await play(page, { style: "collage", intervalSec: 60 }, 1150);
  for (const id of [1149, 1148, 1147]) {
    await page.keyboard.press("ArrowRight");
    await expect(slide(page)).toHaveAttribute("data-post-id", String(id));
  }
  const ids = await page.getByTestId("collage-tile").evaluateAll((els) => els.map((e) => e.getAttribute("data-post-id")).sort());
  expect(ids).toEqual(["1148", "1149"]);
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /** A one-finger drag of (dx, dy) from the middle of the screen. */
  async function swipe(page: Page, dx: number, dy = 0) {
    const player = page.getByTestId("player");
    const base = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true };
    await player.dispatchEvent("pointerdown", { ...base, clientX: 195, clientY: 300 });
    await player.dispatchEvent("pointerup", { ...base, clientX: 195 + dx, clientY: 300 + dy });
  }

  test("swiping left and right changes the slide", async ({ page }) => {
    await play(page, { intervalSec: 60 }, 1150);
    await swipe(page, -120);
    await expect(slide(page)).toHaveAttribute("data-post-id", "1149");
    await swipe(page, 120);
    await expect(slide(page)).toHaveAttribute("data-post-id", "1150");
  });

  test("short or mostly vertical drags don't change the slide", async ({ page }) => {
    await play(page, { intervalSec: 60 }, 1150);
    await swipe(page, -20);
    await swipe(page, -60, -120);
    await page.waitForTimeout(300);
    await expect(slide(page)).toHaveAttribute("data-post-id", "1150");
  });

  test("1:1 fit leaves sideways drags for panning", async ({ page }) => {
    await play(page, { intervalSec: 60, fit: "original" }, 1150);
    await swipe(page, -120);
    await page.waitForTimeout(300);
    await expect(slide(page)).toHaveAttribute("data-post-id", "1150");
  });
});
