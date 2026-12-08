import { expect, test, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * The feed's first two pictures load eagerly (owner: "Second image down fails to load ... until I click into it").
 * A request the browser drops, or a file that errors once, is asked for again; the viewer is not the only way back
 * to the picture. Answers come from the mocks; nothing leaves for a real site.
 */

const posts = (): MockPostSpec[] => Array.from({ length: 8 }, (_, i) => ({ id: 1150 - i, artist: "fox_artist" }));
const GONE = "Can’t show this one";

/** Every request for post `id`'s sample, as the browser sent it (the retry carries `?again=1`). */
function watch(page: Page, id: number, how: (n: number, route: import("@playwright/test").Route) => Promise<void> | void) {
  const urls: string[] = [];
  return page
    .route("https://static1.e621.net/**", async (route) => {
      const url = route.request().url();
      if (!url.includes(`/sample/mock/${id}.jpg`)) return route.fallback();
      urls.push(url);
      return how(urls.length, route);
    })
    .then(() => urls);
}

test("a second card's picture that errors once is asked for again, and shows", async ({ page }) => {
  await mockE621(page, posts());
  const urls = await watch(page, 1149, (n, route) => (n === 1 ? route.abort("connectionreset") : route.fallback()));
  await page.goto("/artist/fox_artist");
  const second = page.getByTestId("card-media").nth(1);
  await expect(second.getByTestId("card-image")).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  await expect(second).not.toContainText(GONE);
  await expect(second).not.toHaveAttribute("data-pic-wait", "");
  expect(urls.map((u) => u.split("/").pop())).toEqual(["1149.jpg", "1149.jpg?again=1"]);
});

test("a picture that errors twice says so, after asking twice", async ({ page }) => {
  await mockE621(page, posts());
  const urls = await watch(page, 1149, (_n, route) => route.abort("connectionreset"));
  await page.goto("/artist/fox_artist");
  await expect(page.getByTestId("card-media").nth(1)).toContainText(GONE);
  expect(urls).toHaveLength(2);
});

test("a later card's picture that errors once is asked for again too", async ({ page }) => {
  await mockE621(page, posts());
  const urls = await watch(page, 1148, (n, route) => (n === 1 ? route.abort("connectionreset") : route.fallback()));
  await page.goto("/artist/fox_artist");
  const third = page.getByTestId("card-media").nth(2);
  await expect(third.getByTestId("card-image")).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  expect(urls).toHaveLength(2);
});

test("a second card's request the browser never answers is asked for again after a while", async ({ page }) => {
  await mockE621(page, posts());
  await page.clock.install();
  // the first request hangs for good (never answered, never failed); the second is served
  const urls = await watch(page, 1149, (n, route) => (n === 1 ? undefined : route.fallback()));
  await page.goto("/artist/fox_artist");
  const second = page.getByTestId("card-media").nth(1);
  await expect(second).toHaveAttribute("data-pic-wait", "");
  // not at 20 s: a slow download that is still coming isn't cut short
  await page.clock.runFor(20_000);
  expect(urls).toHaveLength(1);
  await page.clock.runFor(6_000);
  await expect(second.getByTestId("card-image")).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  expect(urls).toHaveLength(2);
});

test("a later card's request that goes quiet is not asked for again (only the first two are eager)", async ({ page }) => {
  await mockE621(page, posts());
  await page.clock.install();
  const urls = await watch(page, 1148, () => undefined);
  await page.goto("/artist/fox_artist");
  await expect.poll(() => urls.length).toBe(1);
  await page.clock.runFor(60_000);
  expect(urls).toHaveLength(1);
});

test.describe("a video's poster", () => {
  test.use({ reducedMotion: "reduce" });
  const withVideo = (): MockPostSpec[] => [{ id: 1150, artist: "fox_artist", ext: "webm", duration: 5 }, ...posts().slice(1)];

  test("that errors is not asked for again", async ({ page }) => {
    await mockE621(page, withVideo());
    const urls = await watch(page, 1150, (_n, route) => route.abort("connectionreset"));
    await page.goto("/artist/fox_artist");
    await expect(page.getByTestId("card-media").first()).toContainText(GONE);
    expect(urls).toHaveLength(1);
  });

  test("that goes quiet is not asked for again", async ({ page }) => {
    await mockE621(page, withVideo());
    await page.clock.install();
    const urls = await watch(page, 1150, () => undefined);
    await page.goto("/artist/fox_artist");
    await expect.poll(() => urls.length).toBe(1);
    await page.clock.runFor(60_000);
    expect(urls).toHaveLength(1);
  });
});

test("another post in the same card slot starts fresh: its own first ask, its own retry", async ({ page }) => {
  await mockE621(page, posts());
  const a = await watch(page, 1149, (n, route) => (n === 1 ? route.abort("connectionreset") : route.fallback()));
  const b = await watch(page, 1148, (n, route) => (n === 1 ? route.abort("connectionreset") : route.fallback()));
  await page.goto("/post/1149");
  const card = page.getByTestId("post-page").getByTestId("card-image");
  await expect(card).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  expect(a.map((u) => u.split("/").pop())).toEqual(["1149.jpg", "1149.jpg?again=1"]);
  // on to another post (a tile of the artist's other posts), in the same app
  await page.locator('[data-testid="post-more-tile"][data-post-id="1148"]').click();
  const next = page.locator('[data-testid="post-page"][data-post-id="1148"]').getByTestId("card-image");
  await expect(next).toHaveJSProperty("naturalWidth", 64, { timeout: 5000 });
  expect(b.map((u) => u.split("/").pop())).toEqual(["1148.jpg", "1148.jpg?again=1"]);
});
