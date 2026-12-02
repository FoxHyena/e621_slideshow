import { expect, test as plain, type Locator, type Page } from "@playwright/test";
import { gate, hold } from "./hold";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The waiting slide follows its style's framing (DESIGN.md "The viewer's waiting picture", owner: "Yes, follow it"):
 * Ken Burns full-bleed at the pose the pan starts from, held still; Collage in the new tile, the picture's own shape;
 * Prints in the colour print's frame with the scene up; Reflections on the plate; Classic unchanged. Answers are held.
 */
const SAMPLE = /static1\.e621\.net\/data\/sample\//;
const posts = (): MockPostSpec[] => Array.from({ length: 6 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" }));
const STYLES = ["kenburns", "collage", "prints", "reflections"];

type Box = { x: number; y: number; width: number; height: number };
const box = async (l: Locator): Promise<Box> => (await l.boundingBox())!;
const near = (a: Box, b: Box, px: number) => {
  for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(px);
};

/** The stage has settled: no transition (the tile's layout, the plate, the scene) and no stand-in fade-in is still running. */
const settled = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().every((a) => a.playState !== "running" || !(a instanceof CSSTransition || (a as CSSAnimation).animationName === "place-in"))),
    )
    .toBe(true);

async function start(page: Page, style: string, opts: { held?: boolean; intervalSec?: number; reduced?: boolean } = {}) {
  const { held = true, intervalSec = 60, reduced = false } = opts;
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  await mockE621(page, posts());
  await page.addInitScript((p) => localStorage.setItem("e6ss:v1:playback", JSON.stringify(p)), { intervalSec, quality: "sample", style });
  const pics = gate();
  if (held) await hold(page, SAMPLE, pics);
  else pics.open();
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  return { pics, well: page.getByTestId("viewer-well"), real: page.getByTestId("slide-image").first() };
}

async function wait(page: Page, style: string, opts: { intervalSec?: number; reduced?: boolean } = {}) {
  const s = await start(page, style, opts);
  await expect(s.well).toBeVisible();
  await expect(page.getByTestId("viewer-small")).toBeVisible();
  await settled(page);
  await expect(page.getByTestId("slide-loading")).toHaveCount(0);
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  if (process.env.E6_SHOTS) await page.screenshot({ path: `${process.env.E6_SHOTS}/style-wait-${style}.png` });
  return s;
}

plain("Ken Burns: the stand-in is full-bleed at the pose the pan starts from, held still; the pan starts with the picture", async ({ page }) => {
  const { pics, well, real } = await wait(page, "kenburns");
  const layer = page.locator(".kenburns");
  const held = await box(well);
  // cropped as the picture will be: the very box of the picture's own layer
  near(held, await box(real), 1);
  const t0 = await layer.evaluate((el) => getComputedStyle(el).transform);
  await page.waitForTimeout(700);
  expect(await layer.evaluate((el) => getComputedStyle(el).transform)).toBe(t0);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  await expect.poll(() => layer.evaluate((el) => getComputedStyle(el).transform)).not.toBe(t0);
});

plain("Ken Burns at 5 s: at the swap the picture is where the stand-in was, not panned on", async ({ page }) => {
  const { pics, well, real } = await wait(page, "kenburns", { intervalSec: 5 });
  // the wait before the picture came is longer than a fifth of the slide: it must not have panned
  await page.waitForTimeout(1500);
  const held = await box(real);
  near(await box(well), held, 1);
  // every frame until the stand-in starts to go: the picture's box, and the stand-in's, side by side
  const swap = page.evaluate(
    () =>
      new Promise<{ real: DOMRect; well: DOMRect }>((resolve) => {
        const tick = () => {
          const well = document.querySelector("[data-testid=viewer-well]");
          const img = document.querySelector("[data-testid=slide-image]") as HTMLImageElement | null;
          if (well?.hasAttribute("data-done") && img) resolve({ real: img.getBoundingClientRect(), well: well.getBoundingClientRect() });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  pics.open();
  const at = await swap;
  near(at.well, at.real, 2);
  near(at.real, held, 2);
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
});

plain("Collage: the stand-in is in the new tile, in the picture's own shape inside it", async ({ page }) => {
  const { pics, well, real } = await wait(page, "collage");
  expect(await well.evaluate((el) => !!el.closest(".collage-tile"))).toBe(true);
  const held = await box(well);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  // the real picture, contained in the tile (64 x 48), is where the stand-in was
  const tile = await box(real);
  const a = 64 / 48;
  const w = Math.min(tile.width, tile.height * a);
  const h = w / a;
  near(held, { x: tile.x + (tile.width - w) / 2, y: tile.y + (tile.height - h) / 2, width: w, height: h }, 2);
});

plain("Prints: the scene is up before the picture, the stand-in in the colour print's frame", async ({ page }) => {
  const { pics, well, real } = await wait(page, "prints");
  expect(await well.evaluate((el) => !!el.closest("[data-testid=print]"))).toBe(true);
  // the new scene has come up with it: not black
  await expect(page.getByTestId("prints-scene")).toHaveCSS("opacity", "1");
  const held = await box(well);
  near(held, await box(real), 1);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  near(held, await box(real), 2);
});

plain("Reflections: the stand-in stands on the plate, which is in", async ({ page }) => {
  const { pics, well, real } = await wait(page, "reflections");
  expect(await well.evaluate((el) => !!el.closest(".reflections-plate"))).toBe(true);
  const held = await box(well);
  // the plate is in the screen, not waiting off to the right
  expect(held.x).toBeGreaterThanOrEqual(0);
  expect(held.x + held.width).toBeLessThanOrEqual(1280);
  near(held, await box(real), 1);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  near(held, await box(real), 2);
});

plain("Classic is unchanged: the viewer's centred box over the slide", async ({ page }) => {
  const { pics, well } = await wait(page, "classic");
  expect(await well.evaluate((el) => !!el.closest(".player-place"))).toBe(true);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
});

for (const style of [...STYLES, "classic"]) {
  for (const reduced of [false, true]) {
    plain(`${style}${reduced ? " (reduced motion)" : ""}: no dip: the stand-in goes only once the picture is opaque`, async ({ page }) => {
      const { pics } = await wait(page, style, { reduced });
      // from before the picture is complete, every frame: what shows is never less than the stand-in or the picture
      const run = page.evaluate(
        () =>
          new Promise<{ real: number; place: number; done: boolean }[]>((resolve) => {
            const out: { real: number; place: number; done: boolean }[] = [];
            const t0 = performance.now();
            const eff = (el: Element | null) => {
              let o = 1;
              for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity;
              return o;
            };
            const tick = () => {
              const img = document.querySelector("[data-testid=slide-image]") as HTMLImageElement | null;
              const place = document.querySelector("[data-testid=viewer-well]");
              const here = !!img && img.complete && img.naturalWidth > 0;
              out.push({ real: here ? eff(img) : 0, place: place ? eff(place) : 0, done: here });
              if (performance.now() - t0 < 2200) requestAnimationFrame(tick);
              else resolve(out);
            };
            requestAnimationFrame(tick);
          }),
      );
      await page.waitForTimeout(100);
      pics.open();
      const samples = await run;
      expect(samples.some((s) => s.done)).toBe(true);
      expect(samples.some((s) => !s.done && s.place > 0.9)).toBe(true);
      for (const s of samples) expect(Math.max(s.real, s.place)).toBeGreaterThan(0.9);
      await expect(page.getByTestId("viewer-well")).toHaveCount(0);
    });
  }
}

plain("Ken Burns, reduced motion: the stand-in and the picture are at the same box, no zoom jump", async ({ page }) => {
  const { pics, well, real } = await wait(page, "kenburns", { reduced: true });
  const held = await box(well);
  near(held, await box(real), 1);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  near(held, await box(real), 1);
});

for (const style of [...STYLES, "classic"]) {
  plain(`${style}: a slide that was preloaded draws no stand-in`, async ({ page }) => {
    const { real } = await start(page, style, { held: false });
    await page.addInitScript(() => undefined);
    await expect(real).toBeVisible();
    // count the stand-ins drawn from here on, then step to slides that were loaded ahead
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      (window as unknown as { __wells: number }).__wells = 0;
      new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && (n.matches("[data-testid=viewer-well]") || n.querySelector("[data-testid=viewer-well]"))) (window as unknown as { __wells: number }).__wells++;
      }).observe(document, { childList: true, subtree: true });
    });
    for (let i = 0; i < 2; i++) {
      await page.getByTestId("next-button").click();
      await page.waitForTimeout(700);
    }
    expect(await page.evaluate(() => (window as unknown as { __wells: number }).__wells)).toBe(0);
    // its own timing, as before: Ken Burns' layer fades in over 1200 ms; Prints' scene comes with the picture
    if (style === "kenburns") expect(await page.locator(".kenburns").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("1.2s");
    if (style === "prints") await expect(page.getByTestId("prints-scene").last()).toHaveCSS("opacity", "1");
  });
}

for (const style of [...STYLES, "classic"]) {
  plain(`${style}: rapid Next and Previous while the pictures are held: one stand-in at a time, no spinner, all gone when they come`, async ({ page }) => {
    const { pics, well } = await start(page, style);
    await well.waitFor();
    for (const k of ["next-button", "next-button", "next-button", "prev", "next-button"]) {
      if (k === "prev") await page.keyboard.press("ArrowLeft");
      else await page.getByTestId(k).click();
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(600);
    await expect(well).toHaveCount(1);
    await expect(page.getByTestId("slide-loading")).toHaveCount(0);
    await expect(page.getByLabel("Loading image")).toHaveCount(0);
    pics.open();
    await expect(well).toHaveCount(0);
    await expect(page.getByTestId("slide-image").first()).toBeVisible();
  });
}
