import { expect, test as plain, type Page, type Route } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The slideshow's waiting slide does what the viewer does (DESIGN.md "The viewer's waiting picture", owner:
 * "Yes, the same"): the small file, blurred, then the picture; no spinner on a picture; the slide's time starts
 * when the picture is in. And the comic reader's page. Answers are held with the mocks.
 */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}
const hold = (page: Page, url: string | RegExp, g: ReturnType<typeof gate>) =>
  page.route(url, async (route: Route) => {
    await g.opened;
    return route.fallback();
  });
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
  await page.goto("/search?tags=wolf&view=2005");
  const viewer = page.getByTestId("viewer");
  await expect(viewer).toHaveAttribute("data-pages", "");
  await expect(viewer.getByTestId("viewer-small")).toBeVisible();
  await expect(page.getByLabel("Loading image")).toHaveCount(0);
  pics.open();
  await expect(viewer.getByTestId("viewer-well")).toHaveCount(0);
  await expect(viewer.getByTestId("viewer-pic").locator("> img").first()).toBeVisible();
});
