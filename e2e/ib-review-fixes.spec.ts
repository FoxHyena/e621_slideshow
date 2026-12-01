import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, test, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type MockPostSpec } from "./mock";

/**
 * The Phase 6 final review's fixes (docs/inkbunny/REVIEWS.md): a held tag on an Inkbunny card acts on Inkbunny, also
 * in Following and Favorites, and on Both by the card's own site; Post info's Inkbunny Search keeps Recent searches;
 * a cold player preloads as posts arrive. Mocks only.
 */

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

test.describe("a held tag follows its card's site", () => {
  test("Inkbunny's Following: Search opens Inkbunny's results, not e621's", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page, [{ id: 9100, artist: "Fox_Painter", unread: 0.1, keywords: ["red fox"] }]);
    await ibSignedIn(page, mock);
    await page.goto("/following");
    const card = page.getByTestId("post-card").first();
    await expect(card).toBeVisible();
    await card.getByTestId("card-tag").filter({ hasText: "red fox" }).click();
    await page.getByTestId("tag-action-search").click();
    await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox$/);
  });

  test("Inkbunny's Favorites: Search opens Inkbunny's results", async ({ page }) => {
    await mockE621(page);
    const mock = await mockInkbunny(page, [{ id: 9100, artist: "Fox_Painter", keywords: ["red fox"] }]);
    mock.favorites["4242"] = [9100];
    await ibSignedIn(page, mock);
    await page.goto("/favorites");
    const card = page.getByTestId("post-card").first();
    await expect(card).toBeVisible();
    await card.getByTestId("card-tag").filter({ hasText: "red fox" }).click();
    await page.getByTestId("tag-action-search").click();
    await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox$/);
  });

  test.describe("Both", () => {
    test.use({ viewport: { width: 700, height: 4000 } });
    const e6: MockPostSpec[] = [{ id: 5001, created_at: ago(0.5), artist: "e6_artist" }];
    const ibs: IbMockSub[] = [{ id: 9001, artist: "Fox_Painter", ageDays: 1, keywords: ["red fox"] }];

    async function both(page: Page) {
      const e = await mockE621(page, e6);
      e.favSearch = e6.map(mockPost);
      const ib = await mockInkbunny(page, ibs);
      ib.favorites["4242"] = [9001];
      await ibSignedIn(page, ib);
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
    }

    test("Favorites: an Inkbunny card's keyword searches Inkbunny; an e621 card's, e621", async ({ page, hosts }) => {
      hosts.allowE621();
      await both(page);
      await page.goto("/favorites");
      const ibCard = page.locator('[data-testid="post-card"][data-post-id^="-"]').first();
      const e6Card = page.locator('[data-testid="post-card"]:not([data-post-id^="-"])').first();
      await expect(ibCard).toBeVisible();
      await expect(e6Card).toBeVisible();
      await ibCard.getByTestId("card-tag").filter({ hasText: "red fox" }).click();
      await page.getByTestId("tag-action-search").click();
      await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox$/);
      await page.goBack();
      await expect(e6Card).toBeVisible();
      await e6Card.getByTestId("card-tag").first().click();
      await page.getByTestId("tag-action-search").click();
      await expect(page).toHaveURL(/\/search\?tags=/);
      await expect(page).not.toHaveURL(/site=ib/);
    });
  });
});

test("Post info's Search on an Inkbunny keyword is a Recent search on Inkbunny", async ({ page }) => {
  await mockE621(page);
  await mockInkbunny(page, [{ id: 9000, artist: "Fox_Painter", keywords: ["red fox"] }]);
  await ibOn(page);
  await page.goto("/ib-post/9000?view=ib9000.0");
  await page.getByTestId("viewer").getByTestId("info-button").click();
  await page.getByTestId("info-tag").filter({ hasText: "red fox" }).click();
  await page.getByTestId("tag-action-search").click();
  await expect(page).toHaveURL(/\/search\?site=ib&text=red\+fox/);
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:ib-history") ?? "[]") as { tags: string }[]);
  expect(recent.map((h) => h.tags)).toEqual(["red fox"]);
});

test("a player opened cold preloads the next posts once they arrive", async ({ page, hosts }) => {
  hosts.allowE621();
  // the preloader makes its pictures with `new Image()`; the cards under the player are <img> elements
  await page.addInitScript(() => {
    const w = window as unknown as { preloaded: string[] };
    w.preloaded = [];
    const Native = window.Image;
    window.Image = class extends Native {
      constructor(...a: ConstructorParameters<typeof Native>) {
        super(...a);
        const set = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!.set!;
        Object.defineProperty(this, "src", { set: (v: string) => (w.preloaded.push(v), set.call(this, v)) });
      }
    };
  });
  await mockE621(page);
  // the posts come after the player is up: nothing but their arrival can start the preload
  await page.route("https://e621.net/posts.json**", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fallback();
  });
  await page.goto("/search?tags=wolf&play=first");
  await expect(page.locator(".player-stage")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { preloaded: string[] }).preloaded.length)).toBeGreaterThan(0);
});
