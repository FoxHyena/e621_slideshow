import { expect, test as plain } from "@playwright/test";
import { gate, hold } from "./hold";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The slideshow's waiting slide does what the viewer does (DESIGN.md "The viewer's waiting picture", owner:
 * "Yes, the same"): the small file, blurred, then the picture; no spinner on a picture; the slide's time starts
 * when the picture is in. And the comic reader's page. Answers are held with the mocks.
 */
const SAMPLE = /static1\.e621\.net\/data\/sample\//;
const posts = (): MockPostSpec[] => Array.from({ length: 6 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" }));

plain("a picture slide waits as the viewer does: the small file, blurred; no spinner; its time starts when the picture is in", async ({ page }) => {
  await mockE621(page, posts());
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ intervalSec: 2, quality: "sample" })));
  const pics = gate();
  await hold(page, SAMPLE, pics);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  const player = page.getByTestId("player");
  await expect(player).toHaveAttribute("data-post-id", "1150");
  const small = player.getByTestId("viewer-small");
  await expect(small).toBeVisible();
  expect(await small.evaluate((el) => getComputedStyle(el).filter)).toBe("blur(20px)");
  await expect(player.getByTestId("viewer-well")).not.toHaveAttribute("data-pic-wait", "");
  // no spinner on a picture, and the controls stay and work
  await expect(page.getByTestId("slide-loading")).toHaveCount(0);
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  await expect(page.getByTestId("pause-button")).toBeVisible();
  // the interval is 2 s: well past it the slide has not moved, because its picture is not in
  await page.waitForTimeout(3500);
  await expect(player).toHaveAttribute("data-post-id", "1150");
  pics.open();
  await expect(page.getByTestId("slide-image").first()).toBeVisible();
  await expect(player.getByTestId("viewer-well")).toHaveCount(0);
  // now its 2 s run, and then the next
  await expect(player).toHaveAttribute("data-post-id", "1149", { timeout: 6000 });
});

plain("a slide before even its small file has come: the Well with the band, still no spinner", async ({ page }) => {
  await mockE621(page, posts());
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  const well = page.getByTestId("player").getByTestId("viewer-well");
  await expect(well).toHaveAttribute("data-pic-wait", "");
  await expect.poll(() => well.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("sk-band");
  await expect(page.getByTestId("slide-loading")).toHaveCount(0);
  pics.open();
  await expect(well).toHaveCount(0);
});

plain("the comic reader's page waits the same way: the small file, blurred, then the page", async ({ page }) => {
  const PAGES = [2003, 2001, 2005, 2002, 2004];
  const mock = await mockE621(page, PAGES.map((id) => ({ id, pools: [77], artist: "mossy_otter" })));
  mock.pools = [{ id: 77, name: "Riverbank_Tales", post_ids: PAGES }];
  const pics = gate();
  await hold(page, SAMPLE, pics);
  await page.goto("/search?tags=wolf&view=2005", { waitUntil: "domcontentloaded" });
  const viewer = page.getByTestId("viewer");
  await expect(viewer).toHaveAttribute("data-pages", "");
  await expect(viewer.getByTestId("viewer-small")).toBeVisible();
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  pics.open();
  await expect(viewer.getByTestId("viewer-well")).toHaveCount(0);
  await expect(viewer.getByTestId("viewer-pic").locator("> img").first()).toBeVisible();
});

const playback = (page: import("@playwright/test").Page, extra: Record<string, unknown> = {}) =>
  page.addInitScript((p) => localStorage.setItem("e6ss:v1:playback", JSON.stringify(p)), { intervalSec: 60, quality: "sample", ...extra });

plain("a preloaded or quick slide never mounts the place", async ({ page }) => {
  await mockE621(page, posts());
  await playback(page);
  await page.addInitScript(() => {
    (window as unknown as { __wells: number }).__wells = 0;
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && (n.matches("[data-testid=viewer-well]") || n.querySelector("[data-testid=viewer-well]"))) (window as unknown as { __wells: number }).__wells++;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("slide-image").first()).toBeVisible();
  // the next slides were preloaded: stepping to them draws no place at all
  await page.waitForTimeout(600);
  await page.evaluate(() => ((window as unknown as { __wells: number }).__wells = 0));
  for (let i = 0; i < 3; i++) {
    await page.getByTestId("next-button").click();
    await page.waitForTimeout(500);
  }
  expect(await page.evaluate(() => (window as unknown as { __wells: number }).__wells)).toBe(0);
});

plain("rapid Next and Previous while the pictures are held: one place at a time, no spinner, all gone when they come", async ({ page }) => {
  await mockE621(page, posts());
  await playback(page);
  const pics = gate();
  await hold(page, "https://static1.e621.net/**", pics);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  await page.getByTestId("viewer-well").waitFor();
  for (let i = 0; i < 5; i++) await page.getByTestId("next-button").click();
  await page.waitForTimeout(400);
  await expect(page.getByTestId("viewer-well")).toHaveCount(1);
  await expect(page.getByTestId("slide-loading")).toHaveCount(0);
  pics.open();
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
  await expect(page.getByTestId("slide-image").first()).toBeVisible();
});

plain("the slide's place goes only when the picture is opaque: no dip to black mid-fade", async ({ page }) => {
  await mockE621(page, posts());
  await playback(page, { transition: "fade" });
  const pics = gate();
  await hold(page, SAMPLE, pics);
  await page.goto("/search?tags=wolf");
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("viewer-small")).toBeVisible();
  // sample, every frame from the moment it comes: wherever the picture is not yet opaque, the place still is
  const run = page.evaluate(
    () =>
      new Promise<{ real: number; place: number }[]>((resolve) => {
        const out: { real: number; place: number }[] = [];
        const t0 = performance.now();
        const tick = () => {
          const real = document.querySelector<HTMLElement>("[data-testid=slide-image]");
          const place = document.querySelector<HTMLElement>("[data-testid=viewer-well]");
          if (real) out.push({ real: +getComputedStyle(real).opacity, place: place ? +getComputedStyle(place).opacity : 0 });
          if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
          else resolve(out);
        };
        requestAnimationFrame(tick);
      }),
  );
  // (the place has come in over the slide before the picture arrives)
  await page.waitForTimeout(800);
  pics.open();
  const samples = await run;
  expect(samples.length).toBeGreaterThan(10);
  // from the moment the picture starts to come in, the place holds until it is opaque
  const from = samples.findIndex((x) => x.real > 0.01);
  expect(from).toBeGreaterThan(-1);
  for (const s of samples.slice(from)) if (s.real < 0.98) expect(s.place).toBeGreaterThan(0.98);
  await expect(page.getByTestId("viewer-well")).toHaveCount(0);
});

for (const style of ["collage", "prints", "kenburns"]) {
  plain(`${style}: a picture slide that waits draws the place, no spinner, and nothing breaks`, async ({ page }) => {
    await mockE621(page, posts());
    await playback(page, { style });
    const pics = gate();
    await hold(page, "https://static1.e621.net/**", pics);
    await page.goto("/search?tags=wolf");
    await page.getByTestId("play-fab").click();
    await expect(page.getByTestId("viewer-well")).toBeVisible();
    await expect(page.getByTestId("slide-loading")).toHaveCount(0);
    await page.waitForTimeout(500);
    if (process.env.E6_SHOTS) await page.screenshot({ path: `${process.env.E6_SHOTS}/waiting-slide-${style}.png` });
    pics.open();
    await expect(page.getByTestId("viewer-well")).toHaveCount(0);
    if (process.env.E6_SHOTS) await page.screenshot({ path: `${process.env.E6_SHOTS}/waiting-slide-${style}-in.png` });
  });
}

plain("a swipe on the comic reader while its page waits turns to the next page, which waits the same way", async ({ page }) => {
  const PAGES = [2003, 2001, 2005, 2002, 2004];
  const mock = await mockE621(page, PAGES.map((id) => ({ id, pools: [77], artist: "mossy_otter" })));
  mock.pools = [{ id: 77, name: "Riverbank_Tales", post_ids: PAGES }];
  const pics = gate();
  await hold(page, SAMPLE, pics);
  await page.goto("/search?tags=wolf&view=2005", { waitUntil: "domcontentloaded" });
  const viewer = page.getByTestId("viewer");
  await expect(viewer.getByTestId("viewer-well")).toBeVisible();
  await expect(viewer).toHaveAttribute("data-pages", "");
  const box = (await page.getByTestId("viewer-stage").boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x - (300 * i) / 8, y);
  await page.mouse.up();
  await expect(viewer).toHaveAttribute("data-post-id", "2002");
  await expect(viewer.getByTestId("viewer-well")).toHaveCount(1);
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  pics.open();
  await expect(viewer.getByTestId("viewer-well")).toHaveCount(0);
});
