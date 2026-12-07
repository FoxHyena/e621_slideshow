import { expect, test, type Page } from "@playwright/test";
import { defaultSpecs, mockE621 } from "./mock";

/**
 * Review of adda3d0: a For You list keeps the marks it was made with until Update ranking, and Post
 * info's "For you because" is said to name "as its marked tags on the card" (sheets.tsx `useWhy`).
 */

const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });

const marksOf = (page: Page, id: number) =>
  page
    .locator(`[data-testid=post-card][data-post-id="${id}"] [data-testid=card-tag][data-marked]`)
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-tag")!).sort());

test("Post info's reasons match the card's marks after a mute made since the list was ranked", async ({ page }) => {
  const specs = defaultSpecs().map((s) => {
    if (s.id === 1100) return { ...s, tags: ["pawpads", "solo"] };
    if (s.id === 1050) return { ...s, tags: ["pawpads", "toebeans", "solo"] };
    return s;
  });
  const mock = await mockE621(page, specs);
  mock.setFavorites(Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "toebeans", "solo"] })));
  mock.tagCounts = { pawpads: 5, toebeans: 5 };
  await signIn(page);
  await page.goto("/for-you");
  await expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 15_000 });
  expect(await marksOf(page, 1050)).toEqual(["pawpads", "toebeans"]);

  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-status")).toContainText("10 favorites", { timeout: 15_000 });
  await page.getByRole("button", { name: "Mute toebeans" }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/for-you$/);
  await expect(page.getByTestId("update-ranking")).toBeVisible();
  // (adda3d0: the list keeps the marks it was made with until Update ranking; before it, they followed the mute)
  const card = await marksOf(page, 1050);
  expect(card).toHaveLength(2);

  await page.getByTestId("play-fab").click();
  await expect(page).toHaveURL(/\/for-you\?play=1050$/);
  await page.getByTestId("info-button").click();
  const why = page.getByTestId("sheet-info").getByTestId("info-why");
  await expect(why).toBeVisible();
  const named = await why.locator("b").allTextContents();
  // Post info names the post's reasons "as its marked tags on the card" (sheets.tsx useWhy)
  expect(named.sort()).toEqual(card);
});
