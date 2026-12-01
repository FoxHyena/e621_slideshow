import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { mockE621, type E621Mock } from "./mock";

/**
 * DESIGN.md "A video: the viewer, the bar, the slideshow" (owner-locked 2026-11-30, redrawn the same
 * day): a tap on a video opens the viewer; Play is at the bar's left end; a tap shows or hides the
 * controls and a double tap plays or pauses, with the disc's flash; the bar seeks; the slideshow shows
 * the bar while paused on a video. The clip (e2e/fixtures/clip.webm) is 1.93 s long.
 */

const SHOTS = process.env.E6_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false, animations: "disabled" });
};
const viewer = (page: Page) => page.getByTestId("viewer");
const clip = (page: Page) => page.getByTestId("viewer-video");
const box = async (page: Page, testId: string) => (await viewer(page).getByTestId(testId).boundingBox())!;
const time = (page: Page) => clip(page).evaluate((v: HTMLVideoElement) => v.currentTime);
const paused = (page: Page) => clip(page).evaluate((v: HTMLVideoElement) => v.paused);
/** the clip has its length (and the bar knows it) */
const ready = async (page: Page) => {
  await expect.poll(() => clip(page).evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await expect(viewer(page).getByTestId("video-length")).toHaveText("0:01");
};
/** Pause it (the bar's Play, while the buttons show), so the buttons stay. */
const pause = async (page: Page) => {
  await expect.poll(() => paused(page)).toBe(false);
  await viewer(page).getByTestId("video-play").click();
  await expect.poll(() => paused(page)).toBe(true);
  await expect(viewer(page).getByTestId("video-play")).toHaveAccessibleName("Play");
  // (and the mouse off the bar: resting there, it would keep the buttons up)
  await page.mouse.move(1, 1);
};

/** A real finger (Chromium's touch input: pointerType "touch", the browser's own pan and close gestures in play). */
const finger = async (page: Page) => {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  return {
    down: (x: number, y: number) => touch("touchStart", x, y),
    move: async (x0: number, y0: number, x1: number, y1: number, steps = 6) => {
      for (let i = 1; i <= steps; i++) await touch("touchMove", x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
    },
    up: () => touch("touchEnd"),
    tap: async (x: number, y: number) => {
      await touch("touchStart", x, y);
      await touch("touchEnd");
    },
  };
};

let mock: E621Mock;
test.beforeEach(async ({ page }) => {
  mock = await mockE621(page, [{ id: 1150, ext: "webm", duration: 2, realPath: true }, { id: 1149 }, { id: 1148 }]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("a tap on a video opens the viewer, from the card's moment and muted as the card was", async ({ page }) => {
    await page.goto("/search?tags=wolf");
    const card = page.locator('[data-testid=post-card][data-post-id="1150"]');
    const cardClip = card.getByTestId("card-video");
    await expect.poll(() => cardClip.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(1);
    // hold the card at 1 s, and note where the viewer puts its own video
    await page.evaluate(() => {
      const w = window as unknown as { seeks: number[] };
      w.seeks = [];
      const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime")!;
      Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
        get() {
          return d.get!.call(this);
        },
        set(v: number) {
          if ((this as HTMLElement).dataset.testid === "viewer-video") w.seeks.push(v);
          d.set!.call(this, v);
        },
      });
    });
    await cardClip.evaluate((v: HTMLVideoElement) => {
      v.pause();
      v.currentTime = 1;
    });
    await card.getByTestId("card-media").click();
    await expect(page).toHaveURL(/view=1150/);
    await expect(viewer(page)).toHaveAttribute("data-video", "true");
    await expect(page.getByTestId("player")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { seeks: number[] }).seeks[0])).toBeCloseTo(1, 1);
    // it plays, muted as the card was (cards start muted)
    await expect.poll(() => paused(page)).toBe(false);
    expect(await clip(page).evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await expect(viewer(page).getByTestId("video-mute")).toHaveAccessibleName("Unmute");
    await expect(viewer(page).getByTestId("save-button")).toHaveAccessibleName("Save video");
  });

  test("the bar: under the four buttons, Play under Favorite, 112 in, mute under Save; the buttons leave while it plays", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=1150");
    await ready(page);
    await pause(page);
    const bar = await box(page, "video-bar");
    const track = await box(page, "video-track");
    const rail = await box(page, "favorite-button");
    const save = await box(page, "save-button");
    const mute = await box(page, "video-mute");
    const play = await box(page, "video-play");
    expect(Math.round(bar.height)).toBe(44);
    expect(Math.round(812 - (bar.y + bar.height))).toBe(34);
    expect(Math.round(bar.y - (rail.y + rail.height))).toBe(16);
    // (the viewer's width: 375 on a phone, less a scrollbar's gutter where the system draws one)
    const w = await viewer(page).evaluate((el) => el.clientWidth);
    expect(Math.round(play.width)).toBe(44);
    expect(Math.round(play.x + play.width / 2)).toBe(Math.round(rail.x + rail.width / 2));
    expect(Math.round(track.x)).toBe(112);
    // 151 at 375: 16, Play's 44, 12, the time's 28, 12, the track, 12, the length's 28, 12, mute's 44, 16
    expect(Math.round(track.width)).toBe(w - 224);
    expect(Math.round(mute.x + mute.width / 2)).toBe(Math.round(save.x + save.width / 2));
    // nothing in the middle is a button
    await expect(viewer(page).getByTestId("video-disc")).toHaveCount(0);
    await shot(page, "video-viewer");
    // paused, the buttons stay; playing, they leave after 2.5 s
    await page.waitForTimeout(3000);
    await expect(viewer(page).getByTestId("controls")).toHaveAttribute("data-visible", "true");
    await viewer(page).getByTestId("video-play").click();
    await expect.poll(() => paused(page)).toBe(false);
    await expect(viewer(page).getByTestId("video-play")).toHaveAccessibleName("Pause");
    // (the pointer off the bar: a mouse over it keeps the buttons)
    await page.mouse.move(w / 2, 300);
    // (the Play button doesn't flash the disc)
    await expect(viewer(page).getByTestId("video-disc")).toHaveCount(0);
    await expect(viewer(page).getByTestId("controls")).toHaveAttribute("data-visible", "false", { timeout: 5000 });
  });

  test.describe("with a finger", () => {
    test.use({ hasTouch: true });

    test("a drag on the bar seeks, clears the other buttons, and never closes the viewer", async ({ page }) => {
      await page.goto("/search?tags=wolf&view=1150");
      await ready(page);
      await pause(page);
      const track = await box(page, "video-track");
      const y = track.y + track.height / 2;
      const end = track.x + 7 + (track.width - 14) * 0.75;
      const f = await finger(page);
      // down near the start, along, then down the screen (as if to close)
      await f.down(track.x + 10, y);
      await expect(viewer(page)).toHaveAttribute("data-scrub", "true");
      await expect(viewer(page).getByTestId("video-pill")).toHaveAttribute("data-on", "true");
      await f.move(track.x + 10, y, end, y + 2);
      await f.move(end, y + 2, end, y + 200);
      await expect.poll(() => time(page)).toBeCloseTo(1.93 * 0.75, 1);
      await expect(viewer(page).locator(".player-top")).toHaveCSS("opacity", "0");
      await expect(viewer(page).locator(".player-rail")).toHaveCSS("opacity", "0");
      await expect(viewer(page).getByTestId("video-play")).toHaveCSS("opacity", "1");
      await shot(page, "video-drag");
      await f.up();
      await expect(viewer(page)).not.toHaveAttribute("data-scrub");
      await expect(viewer(page).getByTestId("video-pill")).not.toHaveAttribute("data-on");
      await expect(page).toHaveURL(/view=1150/);
      await expect(viewer(page)).toBeVisible();
      // paused before the drag, paused after it
      expect(await paused(page)).toBe(true);
      await expect(viewer(page).getByTestId("video-time")).toHaveText("0:01");
      await expect(viewer(page).getByTestId("video-track")).toHaveAttribute("aria-valuetext", "0:01 of 0:01");
    });

    test("playing, a drag holds it still under the finger and it plays on after", async ({ page }) => {
      await page.goto("/search?tags=wolf&view=1150");
      await ready(page);
      await expect.poll(() => paused(page)).toBe(false);
      const track = await box(page, "video-track");
      const y = track.y + track.height / 2;
      const f = await finger(page);
      await f.down(track.x + 10, y);
      await f.move(track.x + 10, y, track.x + track.width / 2, y);
      await expect.poll(() => paused(page)).toBe(true);
      await f.up();
      await expect.poll(() => paused(page)).toBe(false);
      await expect(viewer(page)).toBeVisible();
    });

    test("a tap shows or hides the controls, paused too; a double tap plays or pauses and flashes the disc", async ({ page }) => {
      await page.goto("/search?tags=wolf&view=1150");
      await ready(page);
      await pause(page);
      const controls = viewer(page).getByTestId("controls");
      const f = await finger(page);
      const w = await viewer(page).evaluate((el) => el.clientWidth);
      // the middle of the video: where the disc was, nothing is in the way
      const [x, y] = [w / 2, 406];
      await expect(controls).toHaveAttribute("data-visible", "true");
      await f.tap(x, y);
      await expect(controls).toHaveAttribute("data-visible", "false");
      expect(await paused(page)).toBe(true);
      // a double tap with them hidden: it plays, the disc flashes Play, they stay hidden
      await f.tap(x, y);
      await page.waitForTimeout(60);
      await f.tap(x, y);
      await expect.poll(() => paused(page)).toBe(false);
      const disc = viewer(page).getByTestId("video-disc");
      await expect(disc).toHaveAttribute("data-flash", "play");
      await expect(disc).toHaveCSS("pointer-events", "none");
      await shot(page, "video-flash");
      await expect(disc).toHaveCount(0, { timeout: 2000 });
      await expect(controls).toHaveAttribute("data-visible", "false");
      // it doesn't zoom
      await expect(viewer(page)).not.toHaveAttribute("data-zoomed");
      // again: it pauses, and flashes Pause
      await f.tap(x, y);
      await page.waitForTimeout(60);
      await f.tap(x, y);
      await expect.poll(() => paused(page)).toBe(true);
      await expect(viewer(page).getByTestId("video-disc")).toHaveAttribute("data-flash", "pause");
      // a tap brings them back, paused
      await page.waitForTimeout(800);
      await f.tap(x, y);
      await expect(controls).toHaveAttribute("data-visible", "true");
      // a finger on Play: it plays, and they still leave (a tap is no pointer resting on them)
      const play = await box(page, "video-play");
      await f.tap(play.x + play.width / 2, play.y + play.height / 2);
      await expect.poll(() => paused(page)).toBe(false);
      await expect(controls).toHaveAttribute("data-visible", "false", { timeout: 5000 });
    });
  });

  test("a video that won't load: its picture dimmed, a refresh in the disc, and the toast offers e621", async ({ page }) => {
    await page.route(/static1\.e621\.net\/.*\.webm$/, (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto("/search?tags=wolf&view=1150");
    const disc = viewer(page).getByTestId("video-play");
    await expect(disc).toHaveAttribute("data-failed", "true");
    await expect(disc).toHaveAccessibleName("Try again");
    // the middle stays free
    await expect(viewer(page).getByTestId("video-disc")).toHaveCount(0);
    await expect(page.getByTestId("video-failed")).toHaveCSS("opacity", "0.5");
    const t = page.locator("[data-sonner-toast]").filter({ hasText: "Couldn't play this video" });
    await expect(t).toContainText("Open it on e621 instead");
    await expect(t.getByRole("button", { name: "Open" })).toBeVisible();
    await shot(page, "video-failed");
    // it comes back: a try again plays it
    await page.unroute(/static1\.e621\.net\/.*\.webm$/);
    // (from the keyboard: the fresh bar's Play keeps the focus)
    await disc.focus();
    await page.keyboard.press("Enter");
    await expect(clip(page)).toBeAttached();
    await expect(viewer(page).getByTestId("video-play")).toBeFocused();
    await expect.poll(() => paused(page)).toBe(false);
  });
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Space plays and pauses, M mutes, Shift with an arrow moves 5 s; the arrows alone don't seek", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=1150");
    await ready(page);
    await expect.poll(() => paused(page)).toBe(false);
    await page.keyboard.press(" ");
    await expect.poll(() => paused(page)).toBe(true);
    await page.keyboard.press(" ");
    await expect.poll(() => paused(page)).toBe(false);
    await page.keyboard.press(" ");
    await expect.poll(() => paused(page)).toBe(true);
    // mute: the app's one setting (it starts muted, as "Mute videos" does)
    const muted = await clip(page).evaluate((v: HTMLVideoElement) => v.muted);
    await page.keyboard.press("m");
    await expect.poll(() => clip(page).evaluate((v: HTMLVideoElement) => v.muted)).toBe(!muted);
    await clip(page).evaluate((v: HTMLVideoElement) => (v.currentTime = 0.2));
    await page.keyboard.press("ArrowRight");
    expect(await time(page)).toBeCloseTo(0.2, 1);
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => time(page)).toBeGreaterThan(1.9);
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(() => time(page)).toBe(0);
    await expect(viewer(page)).toBeVisible();
    // a click on the track leaves focus there: Space still plays and pauses
    const track = (await viewer(page).getByTestId("video-track").boundingBox())!;
    await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
    await expect(viewer(page).getByTestId("video-track")).toBeFocused();
    const was = await paused(page);
    await page.keyboard.press(" ");
    await expect.poll(() => paused(page)).toBe(!was);
    await page.keyboard.press(" ");
    await expect.poll(() => paused(page)).toBe(was);
  });

  test("the bar spans the row, 12 over it, mute over Save; the pointer over the track shows its time", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=1150");
    await ready(page);
    await pause(page);
    const bar = await box(page, "video-bar");
    const save = await box(page, "save-button");
    const mute = await box(page, "video-mute");
    expect(Math.round(save.y - (bar.y + bar.height))).toBe(12);
    expect(Math.round(mute.x + mute.width / 2)).toBe(Math.round(save.x + save.width / 2));
    const track = await box(page, "video-track");
    await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
    const pill = viewer(page).getByTestId("video-pill");
    await expect(pill).toHaveAttribute("data-on", "true");
    await expect(pill).toHaveText("0:00");
    const p = (await pill.boundingBox())!;
    expect(Math.round(track.y + track.height / 2 - (p.y + p.height))).toBe(14);
    await shot(page, "video-desktop-hover");
    // Play at the bar's left end
    const play = await box(page, "video-play");
    expect(Math.round(play.x - bar.x)).toBe(0);
    // a click on the video plays it, with the flash
    await page.mouse.move(200, 300);
    await page.mouse.click(200, 300);
    await expect.poll(() => paused(page)).toBe(false);
    await expect(viewer(page).getByTestId("video-disc")).toHaveAttribute("data-flash", "play");
  });

  test("Save video downloads the file through the /media pass-through", async ({ page }) => {
    await page.goto("/search?tags=wolf&view=1150");
    await ready(page);
    const download = page.waitForEvent("download");
    await viewer(page).getByRole("button", { name: "Save video" }).click();
    expect((await download).suggestedFilename()).toBe("mock_artist_e621_1150.webm");
    expect(mock.media.some((u) => new URL(u).pathname === `/media/00/00/${"1150".padStart(32, "0")}.webm`)).toBe(true);
  });

  test("the slideshow, paused on a video, swaps its timer for the bar; a drag on it never changes the slide", async ({ page }) => {
    await page.goto("/search?tags=wolf&play=1150");
    const player = page.getByTestId("player");
    await expect(player).toHaveAttribute("data-post-id", "1150");
    await expect(player.getByTestId("video-bar")).toHaveCount(0);
    await player.getByTestId("pause-button").click();
    const bar = player.getByTestId("video-bar");
    await expect(bar).toBeVisible();
    // gold is that screen's only play button
    await expect(bar.getByTestId("video-play")).toHaveCount(0);
    await expect(player.getByTestId("progress")).toHaveCSS("visibility", "hidden");
    const slide = player.locator('video[data-post-id="1150"]');
    const track = (await player.getByTestId("video-track").boundingBox())!;
    await page.mouse.move(track.x + 10, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width - 10, track.y + track.height / 2, { steps: 8 });
    // (checked while the button is still down: the drag itself moves it)
    await expect.poll(() => slide.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1.5);
    await page.mouse.up();
    await expect(player).toHaveAttribute("data-post-id", "1150");
    // Shift with an arrow moves it; the arrow alone still changes the slide
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(() => slide.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(0.5);
    await expect(player).toHaveAttribute("data-post-id", "1150");
    await shot(page, "video-slideshow-paused");
    // playing again: the timer comes back
    await player.getByTestId("pause-button").click();
    await expect(player.getByTestId("video-bar")).toHaveCount(0);
  });
});
