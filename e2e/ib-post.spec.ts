import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, switchTold, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The Inkbunny post page, fetch by site, the missing and blocked states, cold links with the "Show
 * Inkbunny in the app" switch, and Zoom and Save through the Worker (S1h; docs/inkbunny/UX.md §6, §11, §13;
 * ENGINEERING §8; O6.7, O12.2). Synthetic data only; `test` is ib-mock's, so every test also asserts that
 * no request left for a host the mocks don't own, and that e621 wasn't asked (unless a test says it was).
 */
const BBCODE = "[b]Hello[/b] there, see [url=https://example.test/x]my page[/url]";
const subs = (): IbMockSub[] => [
  { id: 9000, artist: "Fox_Painter", pages: 3, description: BBCODE, keywords: ["red fox", "digital art"] },
  { id: 9001, artist: "Fox_Painter" },
  { id: 8000, artist: "Shy_Artist", blocked: "guest" },
  { id: 8001, artist: "Close_Artist", blocked: "friends" },
  { id: 8002, artist: "Gone_Artist", hidden: true },
];

async function setup(page: Page, on = true) {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  // the once-ever welcome is the switch spec's; these are about the ordinary toast
  await switchTold(page);
  if (on) await ibOn(page);
  return mock;
}
/** the post page's id for submission `sub`, page `n` (0-based): `-(sub × 10,000 + n)` */
const key = (sub: number, n = 0) => String(-(sub * 10_000 + n));
const full = (urls: string[]) => urls.filter((u) => u.includes("/files/full/"));
const asks = (mock: { calls: { script: string; fields: Record<string, string> }[] }) => mock.calls.filter((c) => c.script === "submissions");

test("a reload of /ib-post/<sub>/<page> opens that page, asked of Inkbunny by its submission; the picture is the screen file (O6.7)", async ({ page }) => {
  const mock = await setup(page);
  await page.goto("/ib-post/9000/2");
  const root = page.getByTestId("post-page");
  await expect(root).toHaveAttribute("data-post-id", key(9000, 1));
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await expect(page.getByTestId("post-card")).toBeVisible();
  // one call for the whole submission, with its description; pages come from it
  expect(asks(mock)).toHaveLength(1);
  expect(asks(mock)[0].fields).toMatchObject({ submission_ids: "9000", show_description: "yes" });
  // the post panel's picture: the screen file through the Worker, never the full one (O12.2)
  const img = page.getByTestId("card-media").locator("img").first();
  await expect(img).toHaveAttribute("src", "https://ib-worker.test/img/files/screen/1/9000_1.png");
  await expect(page.getByTestId("post-card")).toContainText("page 2 of 3");

  // a reload opens the same page
  await page.reload();
  await expect(root).toHaveAttribute("data-post-id", key(9000, 1));
  await expect(page.getByTestId("card-media").locator("img").first()).toHaveAttribute("src", "https://ib-worker.test/img/files/screen/1/9000_1.png");
  expect(full(mock.images)).toEqual([]);
});

test("the post page: Open on Inkbunny, the description as plain text, keywords as tags, no preview card (UX §6)", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/9000");
  await expect(page.getByTestId("post-page")).toHaveAttribute("data-post-id", key(9000));
  const open = page.getByTestId("post-e621");
  await expect(open).toContainText("Open on Inkbunny");
  await expect(open).toHaveAttribute("href", "https://inkbunny.net/s/9000");
  await expect(page.getByText("Open on e621")).toHaveCount(0);
  // BBCode is dropped and nothing is a link
  const desc = page.getByTestId("post-desc");
  await expect(desc).toHaveText("Hello there, see my page");
  await expect(desc.locator("a")).toHaveCount(0);
  await expect(page.locator('a[href*="example.test"]')).toHaveCount(0);
  // keywords, in the muted colour of Inkbunny's "general"
  const tags = page.getByTestId("post-tag");
  await expect(tags).toHaveText(["Fox Painter", "red fox", "digital art"]);
  const color = (n: number) => tags.nth(n).evaluate((el) => getComputedStyle(el).color);
  expect(await color(1)).toBe(await color(2));
  expect(await color(1)).not.toBe(await color(0));
  await expect(page.getByRole("heading", { name: "Keywords" })).toBeVisible();
  // the share link is the app's own, and e621's "More from" and comic row aren't there
  await expect(page.getByTestId("post-more-from")).toHaveCount(0);
  await expect(page.getByTestId("post-comic")).toHaveCount(0);
  // a keyword opens an Inkbunny search
  await tags.nth(1).click();
  await page.getByTestId("tag-action-search").click();
  await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox/);
});

test("a submission that isn't there: 'This post isn't on Inkbunny' with Open on Inkbunny", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/424242");
  const missing = page.getByTestId("post-missing");
  await expect(missing).toContainText("This post isn't on Inkbunny");
  await expect(missing.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/424242");
  await expect(page.getByTestId("post-card")).toHaveCount(0);
});

test("a post the member's own Inkbunny settings hide says so, and keeps Open on Inkbunny", async ({ page }) => {
  const mock = await setup(page);
  await ibSignedIn(page, mock);
  await page.goto("/ib-post/8002");
  const rated = page.getByTestId("post-rated");
  await expect(rated).toContainText("Hidden by your Inkbunny settings");
  await expect(rated).not.toContainText("isn't on Inkbunny");
  await expect(rated.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/8002");
  await expect(page.getByTestId("post-card")).toHaveCount(0);
});

test("a post Inkbunny's defaults hide from a guest says so, with Sign in and Open on Inkbunny", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/8002");
  const rated = page.getByTestId("post-rated");
  await expect(rated).toContainText("Inkbunny hides this post from guests");
  await expect(rated).not.toContainText("your Inkbunny");
  await expect(rated.getByTestId("rated-ib-sign-in")).toBeVisible();
  await expect(rated.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/8002");
});

test("a guest-blocked post: the can't-be-shown well with the lock, 'Sign in to Inkbunny to see this post' (UX §11)", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/8000");
  const gate = page.getByTestId("post-gate");
  await expect(gate).toContainText("Sign in to Inkbunny to see this post");
  await expect(gate.locator("svg.lucide-lock")).toBeVisible();
  // one Open on Inkbunny, in the well (round 3, #2); no row under the info panel
  await expect(gate.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/8000");
  await expect(page.getByTestId("post-e621")).toHaveCount(0);
  await expect(page.getByTestId("post-card")).toHaveCount(0);
});

test("a friends-only post: 'Only the artist's friends can see this' with Open on Inkbunny (UX §11)", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/8001");
  const gate = page.getByTestId("post-gate");
  await expect(gate).toContainText("Only the artist's friends can see this");
  await expect(gate).not.toContainText("Sign in");
  await expect(gate.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/8001");
  await expect(page.getByTestId("post-e621")).toHaveCount(0);
});

test("a failed ask says why and Try again asks anew (UX §12)", async ({ page }) => {
  const mock = await setup(page);
  mock.override = (script) => (script === "submissions" ? { status: 502, body: { result: "upstream" } } : null);
  await page.goto("/ib-post/9001");
  const err = page.getByTestId("ib-ask-failed");
  await expect(err).toContainText("Couldn't reach Inkbunny");
  mock.override = null;
  await err.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("post-card")).toBeVisible();
});

test("the page past a submission's last is its first, at its own address (round 1, #6)", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/9001/5");
  await expect(page).toHaveURL(/\/ib-post\/9001$/);
  await expect(page.getByTestId("post-page")).toHaveAttribute("data-post-id", key(9001));
  // a real page of a longer one is left as it is
  await page.goto("/ib-post/9000/3");
  await expect(page.getByTestId("post-page")).toHaveAttribute("data-post-id", key(9000, 2));
  await expect(page).toHaveURL(/\/ib-post\/9000\/3$/);
});

test("a failed ask on the page: Open on Inkbunny always, Try again unless Inkbunny is off (UX §0.5, §12; round 1, #3)", async ({ page }) => {
  const mock = await setup(page);
  mock.override = (script) => (script === "submissions" ? { status: 503, body: { result: "off" } } : null);
  await page.goto("/ib-post/9001");
  const err = page.getByTestId("ib-ask-failed");
  await expect(err).toContainText("Inkbunny isn't available right now");
  await expect(err.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/9001");
  await expect(err.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a slow-down on the page is the feed's busy panel: Try now asks again, and Open on Inkbunny stays (merge, round-3 nit 5)", async ({ page }) => {
  const mock = await setup(page);
  mock.override = (script) => (script === "submissions" ? { status: 429, body: undefined } : null);
  await page.goto("/ib-post/9001");
  const err = page.getByTestId("ib-ask-failed");
  await expect(err).toContainText("slow down");
  await expect(err.getByRole("link", { name: "Open on Inkbunny" })).toHaveAttribute("href", "https://inkbunny.net/s/9001");
  mock.override = null;
  await err.getByTestId("state-retry").click();
  await expect(page.getByTestId("post-card")).toBeVisible();
});

test.describe("cold links with Inkbunny off (UX §13)", () => {
  test("tapping a keyword turns Inkbunny on first, with the same toast, then searches it (round 1, #5)", async ({ page }) => {
    await setup(page, false);
    await page.goto("/ib-post/9000");
    await expect(page.getByTestId("post-card")).toBeVisible();
    const on = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:sources") ?? "{}").ib ?? false);
    expect(await on()).toBe(false);
    await page.getByTestId("post-tag").nth(1).click();
    await page.getByTestId("tag-action-search").click();
    await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox/);
    expect(await on()).toBe(true);
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Inkbunny turned on");
  });

  test("the post opens Inkbunny-themed; the switch turns Inkbunny on in place with Undo; Back goes to Following", async ({ page, hosts }) => {
    hosts.allowE621();
    await setup(page, false);
    await page.goto("/ib-post/9001");
    await expect(page.getByTestId("post-card")).toBeVisible();
    await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
    const sw = page.getByTestId("ib-show-switch");
    await expect(page.getByTestId("ib-show-row")).toContainText("Show Inkbunny in the app");
    await expect(sw).not.toBeChecked();
    const on = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:sources") ?? "{}").ib ?? false);
    expect(await on()).toBe(false);

    await sw.click();
    await expect(sw).toBeChecked();
    await expect.poll(on).toBe(true);
    const toast = page.locator("[data-sonner-toast]");
    await expect(toast).toContainText("Inkbunny turned on");
    // still on the post, nowhere else
    await expect(page).toHaveURL(/\/ib-post\/9001$/);
    await expect(page.getByTestId("post-card")).toBeVisible();
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect.poll(on).toBe(false);
    await expect(sw).not.toBeChecked();

    // a cold link's Back goes to Following
    await page.getByRole("button", { name: "Back" }).first().click();
    await expect(page).toHaveURL(/\/following$/);
  });

  test("a keyword in the viewer's Post info turns Inkbunny on first too (round 3, #3)", async ({ page }) => {
    await setup(page, false);
    await page.goto("/ib-post/9000?view=ib9000.0");
    await expect(page.getByTestId("viewer")).toHaveAttribute("data-post-id", key(9000));
    await page.getByTestId("viewer").getByTestId("info-button").click();
    const on = () => page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:sources") ?? "{}").ib ?? false);
    expect(await on()).toBe(false);
    await page.getByTestId("info-tag").filter({ hasText: "red fox" }).click();
    await page.getByTestId("tag-action-search").click();
    await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox/);
    expect(await on()).toBe(true);
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Inkbunny turned on");
  });

  test("the switch is only where Inkbunny was off: with it on there is no row", async ({ page }) => {
    await setup(page, true);
    await page.goto("/ib-post/9001");
    await expect(page.getByTestId("post-card")).toBeVisible();
    await expect(page.getByTestId("ib-show-row")).toHaveCount(0);
  });

  test("an artist's page opens too, Inkbunny-themed, and loads the chunk", async ({ page }) => {
    const mock = await setup(page, false);
    await page.goto("/ib-artist/Fox_Painter");
    await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    expect(mock.calls.some((c) => c.script === "search")).toBe(true);
  });
});

test.describe("the viewer: fetch by site, Zoom and Save through the Worker (ENGINEERING §8, O12.2)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const viewer = (page: Page) => page.getByTestId("viewer");

  test("a reload of ?view=ib<sub>.<page> asks Inkbunny; the picture is the screen file, and only a zoom loads the full one", async ({ page }) => {
    const mock = await setup(page);
    await page.goto("/ib-post/9000/2?view=ib9000.1");
    await expect(viewer(page)).toHaveAttribute("data-post-id", key(9000, 1));
    const pic = page.getByTestId("viewer-pic").locator("img").first();
    await expect(pic).toHaveAttribute("src", "https://ib-worker.test/img/files/screen/1/9000_1.png");
    await expect(pic).toHaveJSProperty("complete", true);
    // the page and the viewer shared one ask
    expect(asks(mock)).toHaveLength(1);
    expect(full(mock.images)).toEqual([]);

    await page.getByTestId("viewer-stage").dblclick({ position: { x: 640, y: 400 } });
    await expect(viewer(page)).toHaveAttribute("data-zoomed", "true");
    await expect.poll(() => full(mock.images)).toEqual(["https://ib-worker.test/img/files/full/1/9000_1.png"]);
    await expect(page.locator(".viewer-sharp")).toHaveAttribute("src", "https://ib-worker.test/img/files/full/1/9000_1.png");
  });

  test("a viewer ask that fails says why, not 'isn't on Inkbunny'; Try again asks anew, and none when Inkbunny is off (round 1, #2)", async ({ page }) => {
    const mock = await setup(page);
    // the page behind it doesn't ask: the viewer's own ask is the one that fails
    mock.override = (script) => (script === "submissions" ? { status: 502, body: { result: "upstream" } } : null);
    await page.goto("/search?site=ib&text=zzz&view=ib9001.0");
    const err = page.getByTestId("ib-ask-failed");
    await expect(err).toContainText("Couldn't reach Inkbunny");
    await expect(page.getByTestId("ib-missing")).toHaveCount(0);
    mock.override = null;
    await err.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("viewer-pic").locator("img").first()).toHaveAttribute("src", "https://ib-worker.test/img/files/screen/1/9001_0.png");

    mock.override = (script) => (script === "submissions" ? { status: 503, body: { result: "off" } } : null);
    await page.goto("/search?site=ib&text=zzz&view=ib9000.1");
    await expect(page.getByTestId("ib-ask-failed")).toContainText("Inkbunny isn't available right now");
    await expect(page.getByTestId("state-retry")).toHaveCount(0);
  });

  test("Post info shows the description as plain text, as the page does (round 2, #1)", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/9000/2?view=ib9000.1");
    await expect(viewer(page)).toHaveAttribute("data-post-id", key(9000, 1));
    await viewer(page).getByTestId("info-button").click();
    // the sheet is a dialog inside the viewer's: look for its text, not a dialog
    await expect(page.getByTestId("info-desc")).toHaveText("Hello there, see my page");
    await expect(page.getByText("[b]")).toHaveCount(0);
    await expect(page.locator('a[href*="example.test"]')).toHaveCount(0);
  });

  test("a viewer link to a submission that isn't there says so, in Inkbunny's words", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-post/424242?view=ib424242.0");
    await expect(page.getByTestId("ib-missing")).toContainText("This post isn't on Inkbunny");
  });

  test("a viewer link to a submission the member's settings hide says so, with Open on Inkbunny", async ({ page }) => {
    const mock = await setup(page);
    await ibSignedIn(page, mock);
    await page.goto("/ib-post/8002?view=ib8002.0");
    const rated = page.getByTestId("viewer").getByTestId("ib-rated-out");
    await expect(rated).toContainText("Hidden by your Inkbunny settings");
    await expect(rated.getByRole("link", { name: "Open on Inkbunny" })).toBeVisible();
  });

  test("Save downloads the full file, fetched through the Worker, named for the submission and page", async ({ page }) => {
    const mock = await setup(page);
    await page.goto("/ib-post/9000/2?view=ib9000.1");
    await expect(page.getByTestId("viewer-pic").locator("img").first()).toHaveJSProperty("complete", true);
    expect(full(mock.images)).toEqual([]);
    const download = page.waitForEvent("download");
    await viewer(page).getByTestId("save-button").click();
    expect((await download).suggestedFilename()).toBe("fox_painter_inkbunny_9000_2.png");
    expect(full(mock.images)).toEqual(["https://ib-worker.test/img/files/full/1/9000_1.png"]);
  });

  test("a full file that fails: the toast offers Open, which opens the full file, and nothing opens by itself", async ({ page, context }) => {
    const mock = await setup(page);
    mock.failImage = "/files/full/";
    await page.goto("/ib-post/9000/2?view=ib9000.1");
    await expect(viewer(page)).toHaveAttribute("data-post-id", key(9000, 1));
    // the new tab is outside the page's mock: keep it off the real network
    await context.route("https://ib-worker.test/**", (r) => r.fulfill({ body: "", contentType: "image/png" }));
    let tabs = 0;
    context.on("page", () => tabs++);
    await viewer(page).getByTestId("save-button").click();
    const toast = page.locator("[data-sonner-toast]");
    await expect(toast).toContainText("Couldn't save it here");
    await expect(toast.locator(".toast6-sub")).toHaveText("Open the full picture instead");
    expect(tabs).toBe(0);
    const tab = context.waitForEvent("page");
    await toast.getByRole("button", { name: "Open" }).click();
    expect((await tab).url()).toBe("https://ib-worker.test/img/files/full/1/9000_1.png");
  });

  test("the slideshow's slide and its preload never pull a full file (P12)", async ({ page }) => {
    const mock = await setup(page);
    await page.goto("/ib-artist/Fox_Painter");
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    await page.getByTestId("play-fab").click();
    await expect(page.getByTestId("player")).toBeVisible();
    // the slide and the next ones it preloads: all screen files, and by then no full one
    await expect.poll(() => mock.images.filter((u) => u.includes("/files/screen/")).length).toBeGreaterThanOrEqual(2);
    expect(full(mock.images)).toEqual([]);
  });
});
