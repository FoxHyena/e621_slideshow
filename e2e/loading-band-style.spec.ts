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

type Box = { x: number; y: number; width: number; height: number };
const box = async (l: Locator): Promise<Box> => (await l.boundingBox())!;
const near = (a: Box, b: Box, px: number) => {
  for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(px);
};

async function wait(page: Page, style: string) {
  await mockE621(page, posts());
  await page.addInitScript((s) => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ intervalSec: 60, quality: "sample", style: s })), style);
  const pics = gate();
  await hold(page, SAMPLE, pics);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  const well = page.getByTestId("viewer-well");
  await expect(well).toBeVisible();
  await expect(page.getByTestId("viewer-small")).toBeVisible();
  // the stage's own settling (the plate sliding in, the scene fading up, the tile's layout) is over
  await page.waitForTimeout(1600);
  await expect(page.getByTestId("slide-loading")).toHaveCount(0);
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  if (process.env.E6_SHOTS) await page.screenshot({ path: `${process.env.E6_SHOTS}/style-wait-${style}.png` });
  return { pics, well, real: page.getByTestId("slide-image").first() };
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
  expect(await well.evaluate((el) => getComputedStyle(el.parentElement!).transform)).toBe(t0);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  near(held, await box(real), 6);
  await expect.poll(() => layer.evaluate((el) => getComputedStyle(el).transform)).not.toBe(t0);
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

for (const style of ["kenburns", "collage", "prints", "reflections"]) {
  plain(`${style}: no dip: the stand-in goes only once the picture is opaque`, async ({ page }) => {
    const { pics } = await wait(page, style);
    const run = page.evaluate(
      () =>
        new Promise<{ real: number; place: number }[]>((resolve) => {
          const out: { real: number; place: number }[] = [];
          const t0 = performance.now();
          const eff = (el: Element | null) => {
            let o = 1;
            for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity;
            return o;
          };
          const tick = () => {
            const real = document.querySelector("[data-testid=slide-image]");
            const place = document.querySelector("[data-testid=viewer-well]");
            // the picture counts once it is in (its load made it drawable)
            if (real && (real as HTMLImageElement).complete && (real as HTMLImageElement).naturalWidth > 0) out.push({ real: eff(real), place: place ? eff(place) : 0 });
            if (performance.now() - t0 < 2200) requestAnimationFrame(tick);
            else resolve(out);
          };
          requestAnimationFrame(tick);
        }),
    );
    await page.waitForTimeout(100);
    pics.open();
    const samples = await run;
    expect(samples.length).toBeGreaterThan(10);
    // wherever the picture is not yet opaque, the stand-in still is (what shows is never less than one of them)
    for (const s of samples) expect(Math.max(s.real, s.place)).toBeGreaterThan(0.9);
    await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  });
}
