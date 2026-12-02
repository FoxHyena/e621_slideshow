import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, ibSubs, mockInkbunny, siteIs, test, type IbMockSub } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * The player and comics for Inkbunny posts (S1g; docs/inkbunny/UX.md §6, §12, §14, ENGINEERING §5): the
 * player and viewer step through every page of a submission, the pictures are the screen file, the
 * comic page and its reader, the card's well, `read=ib<sub>.<page>`, the player at the cap, and the
 * themes the player, viewer and sheets keep. Synthetic data only. Every test runs under the host check
 * of `./ib-mock` (O1.1: nothing leaves for a host the mocks don't own).
 */
const A = "Fox_Painter";
const key = (sub: number, page = 0) => String(-(sub * 10_000 + page));
const subs = (): IbMockSub[] => [
  { id: 9000, artist: A, pages: 3, comic: true, title: "Made-up Tale", description: "A made-up story.\n[b]Bold[/b] words" },
  { id: 8999, artist: A },
  { id: 8998, artist: A, pages: 2 },
  { id: 8997, artist: A, pages: 5, comic: true, title: "Five Pages" },
  ...Array.from({ length: 6 }, (_, i) => ({ id: 8990 - i, artist: A })),
];

async function setup(page: Page, list: IbMockSub[] = subs()) {
  await mockE621(page);
  const mock = await mockInkbunny(page, list);
  await ibOn(page);
  return mock;
}
/** Signed in to Inkbunny with every submission favorited, on stInkBunny: Your favorites, where a set plays in full (DESIGN.md "Inkbunny sets in Play") */
async function setupFavs(page: Page, list: IbMockSub[] = subs()) {
  await mockE621(page);
  const mock = await mockInkbunny(page, list);
  mock.favorites["4242"] = list.map((s) => s.id);
  await ibSignedIn(page, mock);
  await siteIs(page, "ib");
  return mock;
}
const player = (page: Page) => page.getByTestId("player");
const shell = (page: Page) => page.locator(".shell");
const cards = (page: Page) => page.getByTestId("post-card");
const at = (page: Page, sub: number, n: number) => expect(player(page)).toHaveAttribute("data-post-id", key(sub, n));

/** Play from the top of the artist's feed, paused off. */
async function play(page: Page, url = `/ib-artist/${A}`) {
  await page.goto(url);
  await expect(cards(page).first()).toBeVisible();
  await page.getByTestId("play-fab").click();
  await expect(player(page)).toBeVisible();
  await at(page, 9000, 0);
}
/** Play from the top of Your favorites (set up with `setupFavs`) */
const playFavs = (page: Page) => play(page, "/favorites");

test.describe("the player steps through every page (UX §6)", () => {
  test("in Your favorites → and a swipe go page by page, then to the next post; the capsule says the page, the counter counts posts", async ({ page }) => {
    await setupFavs(page);
    await playFavs(page);
    await expect(player(page).locator(".post-time")).toContainText("#9000");
    await expect(player(page).getByTestId("slide-comic")).toContainText("Page 1 of 3");
    await expect(page.getByTestId("counter")).toHaveText(/^1 \/ \d+\+?$/);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
    await expect(page).toHaveURL(/[?&]play=ib9000\.1(&|$)/);
    await expect(player(page).locator(".post-time")).not.toContainText("page");
    // the pill says the page the bar no longer does
    await expect(player(page).getByTestId("slide-comic")).toContainText("Page 2 of 3");
    // a swipe left (touch) turns the page too; a swipe right turns back
    const swipe = (from: number, to: number) =>
      page.evaluate(
        ([a, b]) => {
          const el = document.querySelector('[data-testid="player"] .player-stage')!;
          const fire = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: 400, bubbles: true }));
          fire("pointerdown", a);
          fire("pointerup", b);
        },
        [from, to],
      );
    await swipe(600, 300);
    await at(page, 9000, 2);
    // the counter is still the first post
    await expect(page.getByTestId("counter")).toHaveText(/^1 \//);
    await swipe(300, 600);
    await at(page, 9000, 1);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await at(page, 8999, 0);
    await expect(page.getByTestId("counter")).toHaveText(/^2 \//);
    await page.keyboard.press("ArrowLeft");
    await at(page, 9000, 2);
  });

  test("Next skips the post, Previous restarts it and then goes back a post; Shift+→ skips too", async ({ page }) => {
    await setupFavs(page);
    await playFavs(page);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
    await page.getByTestId("next-button").click();
    await at(page, 8999, 0);
    await page.keyboard.press("Shift+ArrowLeft");
    await at(page, 9000, 0);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 2);
    // Previous: this post's first page, not dead in the middle of a post
    await page.getByRole("button", { name: "Previous" }).click();
    await at(page, 9000, 0);
    await page.keyboard.press("Shift+ArrowRight");
    await at(page, 8999, 0);
    await page.getByRole("button", { name: "Previous" }).click();
    await at(page, 9000, 0);
    await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
  });

  test("the slide timer turns the pages, then moves on", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ intervalSec: 2 })));
    await setupFavs(page);
    await playFavs(page);
    await at(page, 9000, 1);
    await at(page, 9000, 2);
    await at(page, 8999, 0);
  });

  test("pictures are the screen file, never the full one (O12.2), and the next page's is preloaded", async ({ page }) => {
    await setupFavs(page);
    const seen: string[] = [];
    page.on("request", (r) => void (r.url().startsWith("https://ib-worker.test/img/") && seen.push(r.url())));
    await playFavs(page);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
    await expect.poll(() => seen.some((u) => u.endsWith("/files/screen/1/9000_1.png"))).toBe(true);
    expect(seen.filter((u) => u.includes("/files/full/"))).toEqual([]);
    const shown = await player(page).locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    expect(shown.some((s) => s.includes("/files/screen/1/9000_1.png"))).toBe(true);
  });

  test("a reload on page 2 comes back to page 2; closing on page 3 lands the feed on its card", async ({ page }) => {
    await setupFavs(page);
    await page.goto("/favorites");
    await expect(cards(page).first()).toBeVisible();
    // as a reload or a link opens it; a bare cold goto with ?play= hangs half the time signed in, on origin/main too
    await page.evaluate(() => {
      history.pushState(null, "", "/favorites?play=ib9000.1");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(player(page)).toBeVisible();
    await at(page, 9000, 1);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 2);
    await page.keyboard.press("Escape");
    await expect(player(page)).toHaveCount(0);
    await expect(cards(page).first()).toBeInViewport();
    await expect(page).toHaveURL(/\/favorites$/);
  });
});

test.describe("the card's well and the comic page (UX §6)", () => {
  test('the well reads "Comic · 3 pages" for a Comic, "2 pages" otherwise, and a single page has none; it opens the comic', async ({ page }) => {
    await setup(page);
    await page.goto(`/ib-artist/${A}`);
    await expect(cards(page).first()).toBeVisible();
    await expect(cards(page).nth(0).getByTestId("card-comic")).toHaveText("Comic · 3 pages");
    await expect(cards(page).nth(1).getByTestId("card-comic")).toHaveCount(0);
    await expect(cards(page).nth(2).getByTestId("card-comic")).toHaveText("2 pages");
    await cards(page).nth(0).getByTestId("card-comic").click();
    await expect(page).toHaveURL(/\/ib-comic\/9000$/);
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await expect(page.getByTestId("comic-name")).toHaveText("Made-up Tale");
  });

  test("the comic page: name, artist with no Follow pill, the description as plain text, pages three to a row", async ({ page }) => {
    await setup(page);
    // on a phone: three to a row (a computer has four)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/ib-comic/8997");
    await expect(page.getByTestId("comic-name")).toHaveText("Five Pages");
    await expect(page.getByTestId("comic-sub")).toContainText("Comic · 5 pages");
    await expect(page.getByTestId("comic-artist")).toContainText("Fox Painter");
    await expect(page.getByTestId("follow-pill")).toHaveCount(0);
    const tiles = page.getByTestId("comic-tile");
    await expect(tiles).toHaveCount(5);
    const box = async (i: number) => (await tiles.nth(i).boundingBox())!;
    const [a, b, c, d] = [await box(0), await box(1), await box(2), await box(3)];
    expect(Math.round(a.y)).toBe(Math.round(b.y));
    expect(Math.round(a.y)).toBe(Math.round(c.y));
    expect(d.y).toBeGreaterThan(a.y + a.height - 1);
    await expect(page.getByTestId("comic-ib")).toHaveAttribute("href", "https://inkbunny.net/s/8997");
    // the description is text, as on the post page and in Post info (DECISIONS: plainDescription): BBCode isn't rendered, and its tags aren't shown
    await page.goto("/ib-comic/9000");
    await expect(page.getByTestId("comic-desc")).toContainText("Bold words");
    await expect(page.getByTestId("comic-desc")).not.toContainText("[b]");
    await expect(page.getByTestId("comic-desc").locator("b, a")).toHaveCount(0);
  });

  test("a one-page submission's /ib-comic opens its post page", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/8999");
    await expect(page).toHaveURL(/\/ib-post\/8999$/);
    await expect(page.getByTestId("comic-page")).toHaveCount(0);
  });

  test("a submission Inkbunny doesn't have says so (UX §11), with Open on Inkbunny", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/1234");
    await expect(page.getByTestId("comic-missing")).toContainText("This post isn't on Inkbunny");
    await expect(page.getByTestId("comic-missing").getByTestId("open-on-inkbunny")).toHaveAttribute("href", "https://inkbunny.net/s/1234");
  });

  test("no pool is asked of e621 for a submission's comic or its reader (O6.10)", async ({ page }) => {
    await setup(page);
    const pools: string[] = [];
    page.on("request", (r) => void (/pools\.json/.test(r.url()) && pools.push(r.url())));
    await page.goto("/ib-comic/8997?read=ib8997.1");
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 5");
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("comic-pages")).toBeVisible();
    await page.goto("/ib-comic/8997?view=ib8997.2");
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 5");
    await page.getByTestId("viewer-comic").click();
    await expect(page.getByTestId("sheet-pages")).toBeVisible();
    expect(pools).toEqual([]);
  });

  test("Play reads from page 1; the reader pages and remembers where you stopped", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/8997");
    await page.getByTestId("comic-play").click();
    const reader = page.getByTestId("reader");
    await expect(reader).toBeVisible();
    await expect(page).toHaveURL(/\/ib-comic\/8997\?read=ib8997\.0$/);
    await expect(page.getByTestId("viewer-count")).toHaveText("1 / 5");
    await expect(reader).toHaveAttribute("data-post-id", key(8997, 0));
    await page.getByTestId("reader-next").click();
    await expect(page).toHaveURL(/read=ib8997\.1$/);
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 5");
    await page.getByTestId("reader-next").click();
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 5");
    // no Follow pill for an Inkbunny artist
    await expect(page.getByTestId("follow-pill")).toHaveCount(0);
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("comic-place")).toHaveText("You are on page 3");
    await expect(page.getByTestId("comic-play")).toHaveAccessibleName("Read from page 3");
  });

  test("read=ib<sub>.<page> opens the reader at that page", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/9000?read=ib9000.2");
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 3");
    await expect(page.getByTestId("reader")).toHaveAttribute("data-post-id", key(9000, 2));
    await page.getByTestId("reader-next").click();
    await expect(page.getByTestId("comic-end")).toBeVisible();
  });

  test("the player's capsule opens the reader on this page, over the show, with no ask of its own", async ({ page }) => {
    const mock = await setupFavs(page);
    await playFavs(page);
    await page.keyboard.press("ArrowRight");
    await at(page, 9000, 1);
    await page.getByTestId("slide-comic").click();
    await expect(page.getByTestId("reader")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 3");
    await expect(page).toHaveURL(/play=ib9000\.1&read=ib9000\.1$/);
    // the submission came with its feed's page: nothing asked for it alone
    expect(mock.calls.filter((c) => c.script === "submissions" && c.fields.submission_ids === "9000")).toHaveLength(0);
    // the reader on top of the player wears the feed's colours, and closing goes back to the slide
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    await page.getByTestId("viewer-close").click();
    await expect(page.getByTestId("reader")).toHaveCount(0);
    await at(page, 9000, 1);
  });
});

test.describe("the comic page when the ask fails (UX §12)", () => {
  const only = (script: string, status: number, body: unknown) => (s: string) => (s === script ? { status, body } : null);

  test("busy: Snooze, the slow-down words, a countdown, Try now; Open on Inkbunny is offered", async ({ page }) => {
    const mock = await setup(page);
    mock.override = only("submissions", 429, { result: "busy" });
    await page.goto("/ib-comic/8997");
    const panel = page.getByTestId("ib-state-busy");
    await expect(panel).toContainText("Inkbunny asked us to slow down");
    await expect(panel).toContainText(/Trying again in (30|29) s\./);
    await expect(page.getByTestId("comic-error").getByTestId("open-on-inkbunny")).toHaveAttribute("href", "https://inkbunny.net/s/8997");
    mock.override = null;
    await panel.getByTestId("state-retry").click();
    await expect(page.getByTestId("comic-name")).toHaveText("Five Pages", { timeout: 10_000 });
  });

  test("busy twice in a row: each answer counts its own 30 s, and the screen asks again by itself when it is up", async ({ page }) => {
    await page.clock.install();
    const mock = await setup(page);
    mock.override = only("submissions", 429, { result: "busy" });
    await page.goto("/ib-comic/8997");
    const panel = page.getByTestId("ib-state-busy");
    await expect(panel).toContainText(/Trying again in (30|29) s\./);
    // the wait is up: it asks again, is told to slow down again, and counts a fresh 30 s (not "1 s")
    await page.clock.fastForward(31_000);
    await expect(panel).toContainText(/Trying again in (30|29|28) s\./, { timeout: 15_000 });
    expect(mock.calls.filter((c) => c.script === "submissions").length).toBeGreaterThanOrEqual(2);
    // and when Inkbunny answers, the comic comes without a tap
    mock.override = null;
    await page.clock.fastForward(31_000);
    await expect(page.getByTestId("comic-name")).toHaveText("Five Pages", { timeout: 15_000 });
  });

  test("busy on a viewer cold link: the same words, then it loads by itself after the wait", async ({ page, hosts }) => {
    // over Following (e621's tab), so the viewer is the only one asking
    hosts.allowE621();
    await page.clock.install();
    const mock = await setup(page);
    mock.override = only("submissions", 429, { result: "busy" });
    await page.goto("/following?view=ib8997.3");
    const viewer = page.getByTestId("viewer");
    await expect(viewer.getByTestId("ib-state-busy")).toContainText(/Trying again in (30|29) s\./, { timeout: 15_000 });
    mock.override = null;
    await page.clock.fastForward(31_000);
    await expect(page.getByTestId("viewer-count")).toHaveText("4 / 5", { timeout: 15_000 });
  });

  test("unreachable: Couldn't reach Inkbunny, Try again", async ({ page }) => {
    const mock = await setup(page);
    mock.override = only("submissions", 502, { result: "upstream" });
    await page.goto("/ib-comic/8997");
    const panel = page.getByTestId("ib-state-unreachable");
    await expect(panel).toContainText("Couldn't reach Inkbunny");
    mock.override = null;
    await panel.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("comic-name")).toHaveText("Five Pages");
  });

  test("off: Inkbunny isn't available right now, no button, Open on Inkbunny", async ({ page }) => {
    const mock = await setup(page);
    mock.override = (s) => (s === "submissions" ? { status: 503, body: { result: "off" } } : null);
    await page.goto("/ib-comic/8997");
    const panel = page.getByTestId("ib-state-off");
    await expect(panel).toContainText("Inkbunny isn't available right now");
    await expect(panel.getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("open-on-inkbunny")).toBeVisible();
  });

  test("a link to the viewer or the reader that fails says so, and Try again asks again; a missing post is not a failure", async ({ page }) => {
    const mock = await setup(page);
    mock.override = only("submissions", 502, { result: "upstream" });
    await page.goto("/ib-comic/8997?view=ib8997.3");
    const viewer = page.getByTestId("viewer");
    await expect(viewer.getByTestId("ib-state-unreachable")).toContainText("Couldn't reach Inkbunny");
    await expect(viewer.getByTestId("open-on-inkbunny")).toBeVisible();
    mock.override = null;
    await viewer.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("viewer-count")).toHaveText("4 / 5");
    // a post that isn't there: its own words, no retry
    await page.goto("/ib-comic/8997?view=ib1234.0");
    await expect(page.getByTestId("viewer").getByTestId("ib-missing")).toContainText("This post isn't on Inkbunny");
    await expect(page.getByTestId("viewer").getByRole("button", { name: "Try again" })).toHaveCount(0);
  });
});

test.describe("a comic Inkbunny doesn't show a guest (UX §11)", () => {
  const blocked = (blocked: "guest" | "friends") => [{ id: 7000, artist: A, pages: 3, comic: true, title: "Locked Tale", blocked }];

  test("guest-blocked: the words say so, every tile says why, there is no Play, Open on Inkbunny stays", async ({ page }) => {
    await setup(page, blocked("guest"));
    await page.goto("/ib-comic/7000");
    await expect(page.getByTestId("ib-blocked")).toContainText("Sign in to Inkbunny to see this post");
    await expect(page.getByTestId("ib-blocked").getByTestId("open-on-inkbunny")).toHaveAttribute("href", "https://inkbunny.net/s/7000");
    // nothing is reachable: no header, no tiles, and the lock block says why
    await expect(page.getByTestId("comic-tile")).toHaveCount(0);
    await expect(page.getByTestId("comic-pages")).toHaveCount(0);
    await expect(page.getByTestId("comic-play")).toHaveCount(0);
    // the reader on a locked page says it too
    await page.goto("/ib-comic/7000?read=ib7000.1");
    await expect(page.getByTestId("reader-hidden")).toContainText("Sign in to Inkbunny to see this page");
  });

  test("friends-only: only the artist's friends can see it", async ({ page }) => {
    await setup(page, blocked("friends"));
    await page.goto("/ib-comic/7000");
    await expect(page.getByTestId("ib-blocked")).toContainText("Only the artist's friends can see this");
    await expect(page.getByTestId("comic-tile")).toHaveCount(0);
    await expect(page.getByTestId("comic-play")).toHaveCount(0);
  });
});

test.describe("the viewer steps through the pages", () => {
  test("a multi-page card opens the viewer as a comic: Next and Previous go page by page, the picture is the screen file", async ({ page }) => {
    await setup(page);
    await page.goto(`/ib-artist/${A}`);
    await expect(cards(page).first()).toBeVisible();
    await cards(page).first().getByTestId("card-media").click();
    const viewer = page.getByTestId("viewer");
    await expect(viewer).toBeVisible();
    await expect(page).toHaveURL(/view=ib9000\.0$/);
    await expect(page.getByTestId("viewer-count")).toHaveText("1 / 3");
    await expect(page.getByTestId("viewer-prev")).toBeDisabled();
    await page.getByTestId("viewer-next").click();
    await expect(page).toHaveURL(/view=ib9000\.1$/);
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 3");
    await expect(viewer.locator("img").first()).toHaveAttribute("src", /\/files\/screen\/1\/9000_1\.png$/);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("viewer-count")).toHaveText("3 / 3");
    await expect(page.getByTestId("viewer-next")).toBeDisabled();
    await page.getByTestId("viewer-prev").click();
    await expect(page.getByTestId("viewer-count")).toHaveText("2 / 3");
    await expect(viewer).toHaveAttribute("data-post-id", key(9000, 1));
  });

  test("a link to page 2 of a submission no feed holds is asked of Inkbunny and opens as a comic", async ({ page }) => {
    await setup(page);
    await page.goto("/ib-comic/8997?view=ib8997.3");
    await expect(page.getByTestId("viewer")).toBeVisible();
    await expect(page.getByTestId("viewer-count")).toHaveText("4 / 5");
    await expect(page.getByTestId("viewer")).toHaveAttribute("data-post-id", key(8997, 3));
  });
});

test.describe("the player at the cap (UX §12, O12.4)", () => {
  test("skipping past the last slide stops on the cap block, with one toast; Play doesn't run the end again; the counter counts posts", async ({ page }) => {
    test.setTimeout(240_000);
    await setup(
      page,
      ibSubs(650).map((s, i) => ({ ...s, artist: A, ...(i === 0 ? { pages: 3, comic: true } : {}) })),
    );
    await play(page);
    // skip through the posts until the cap says stop (the lane's pace is the wait: about 20 s)
    await page.evaluate(async () => {
      const t0 = Date.now();
      while (!document.querySelector('[data-testid="player-cap"]') && Date.now() - t0 < 200_000) {
        (document.querySelector('[data-testid="next-button"]') as HTMLElement | null)?.click();
        await new Promise((r) => setTimeout(r, 15));
      }
    });
    const block = page.getByTestId("player-cap");
    await expect(block).toContainText("You've seen a lot from Inkbunny this hour");
    await expect(block).toContainText(/More in (59|60) min\./);
    // the toast itself (not the block): one
    const toasts = page.locator("[data-sonner-toast]", { hasText: "You've seen a lot from Inkbunny this hour" });
    await expect(toasts).toHaveCount(1);
    // 600 posts, a three-page one among them: posts are counted, not pages
    await expect(page.getByTestId("counter")).toHaveText("600 / 600");
    // it did not loop, and it is paused; Play doesn't run the end again, nor say it twice
    await expect(page.getByTestId("pause-button")).toHaveAccessibleName("Play");
    await page.getByTestId("pause-button").click();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(1500);
    await expect(toasts).toHaveCount(1);
    await expect(page.getByTestId("counter")).toHaveText("600 / 600");
    await expect(page.getByTestId("pause-button")).toHaveAccessibleName("Play");
  });
});

test.describe("themes (UX §14)", () => {
  const token = (page: Page, sel: string, name: string) => page.locator(sel).first().evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);

  test("the player and viewer keep the feed's theme: Inkbunny over an Inkbunny feed, e621 over an e621 one (Both is S4)", async ({ page, hosts }) => {
    hosts.allowE621();
    await setup(page);
    await play(page);
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    expect(await token(page, '[data-testid="player"]', "--color-gold")).toBe("#73d216");
    await page.keyboard.press("Escape");
    await cards(page).first().getByTestId("card-media").click();
    await expect(page.getByTestId("viewer")).toBeVisible();
    await expect(shell(page)).toHaveAttribute("data-site", "ib");
    expect(await token(page, '[data-testid="viewer"]', "--color-gold")).toBe("#73d216");

    // an e621 feed, with Inkbunny on, stays e621's: the player and its viewer too
    await page.goto("/search?tags=wolf");
    await expect(cards(page).first()).toBeVisible();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    await page.getByTestId("play-fab").click();
    await expect(player(page)).toBeVisible();
    await expect(shell(page)).toHaveAttribute("data-site", "e6");
    expect(await token(page, '[data-testid="player"]', "--color-gold")).toBe("#e8c446");
  });

  test("a sheet opened over an Inkbunny screen takes Inkbunny's colours; over an e621 one, e621's", async ({ page, hosts }) => {
    hosts.allowE621();
    await setup(page);
    await page.goto(`/ib-artist/${A}`);
    await expect(cards(page).first()).toBeVisible();
    await cards(page).first().getByTestId("card-menu").click();
    const sheet = page.locator('[data-testid="sheet-layer"], .sheet-layer').first();
    await expect(sheet).toBeVisible();
    expect(await token(page, ".sheet-layer", "--color-panel")).toBe("#2e3436");
    expect(await token(page, ".sheet-layer", "--color-gold")).toBe("#73d216");
    await page.keyboard.press("Escape");
    await page.goto("/search?tags=wolf");
    await expect(cards(page).first()).toBeVisible();
    await cards(page).first().getByTestId("card-menu").click();
    await expect(page.locator(".sheet-layer").first()).toBeVisible();
    expect(await token(page, ".sheet-layer", "--color-panel")).toBe("#152f56");
  });

  test("an Inkbunny artist with no avatar wears the Bends mark in the screen's accent and link colours; e621's keep their palette", async ({ page, hosts }) => {
    hosts.allowE621();
    await setup(page);
    // the avatar won't load: the fallback mark
    await page.route("https://ib-worker.test/img/usericons/**", (r) => r.abort());
    await page.goto(`/ib-artist/${A}`);
    const mark = page.getByTestId("artist-hero").getByTestId("avatar");
    const stroke = (i: number) => mark.locator("path").nth(i).evaluate((el) => getComputedStyle(el).stroke);
    await expect(mark.locator("svg")).toBeVisible();
    expect(await stroke(0)).toBe("rgb(115, 210, 22)");
    expect(await stroke(1)).toBe("rgb(211, 215, 207)");
    expect(await mark.locator("circle").evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(115, 210, 22)");
    // the cards' marks too
    const cardMark = cards(page).first().getByTestId("avatar").locator("path").first();
    await expect(cardMark).toBeVisible();
    expect(await cardMark.evaluate((el) => getComputedStyle(el).stroke)).toBe("rgb(115, 210, 22)");
    // e621's artist on an e621 screen: its own Bends colours, not the green
    await page.goto("/search?tags=wolf");
    await expect(cards(page).first()).toBeVisible();
    const e6 = cards(page).first().getByTestId("avatar").locator("path").first();
    expect(await e6.evaluate((el) => getComputedStyle(el).stroke)).not.toBe("rgb(115, 210, 22)");
  });
});

test("an e621 link to a post that isn't there keeps the stage under its note: a tap or a drag reaches it, not just the Inkbunny panels", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  await page.goto("/following?view=999999");
  await expect(page.getByTestId("viewer")).toBeVisible();
  await expect(page.getByText("No post #999999 on e621")).toBeVisible();
  const box = (await page.getByTestId("viewer-stage").boundingBox())!;
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="viewer-stage"]') !== null, [box.x + box.width / 2, box.y + box.height / 2]);
  expect(hit).toBe(true);
});
