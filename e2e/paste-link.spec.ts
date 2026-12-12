import { expect, test } from "@playwright/test";
import { mockE621, type E621Mock } from "./mock";

/** A friend pasted an e621 post link into Search and got nothing (2026-12-11): a link, or a post number, opens the post. */

let mock: E621Mock;
const POSTS = [{ id: 59839 }, { id: 59838 }, { id: 59837 }];

test.beforeEach(async ({ page }) => {
  mock = await mockE621(page, POSTS);
});

test("a post's e621 link in Search opens the post; Back comes back to Search", async ({ page }) => {
  await page.goto("/search");
  await page.getByTestId("search-tags").fill("https://e621.net/posts/59839?q=southnorth");
  await page.getByTestId("search-submit").click();
  await expect(page).toHaveURL(/\/post\/59839$/);
  await expect(page.getByTestId("post-page").getByTestId("post-card")).toHaveAttribute("data-post-id", "59839");
  // never searched as a tag
  expect(mock.searches.some((s) => s.tags.includes("https"))).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/search$/);
});

test("a post number and #n open the post; Enter in the field works too", async ({ page }) => {
  await page.goto("/search");
  await page.getByTestId("search-tags").fill("59838");
  await page.getByTestId("search-tags").press("Enter");
  await expect(page).toHaveURL(/\/post\/59838$/);
  await page.goBack();
  await page.getByTestId("search-tags").fill("#59837");
  await page.getByTestId("search-submit").click();
  await expect(page).toHaveURL(/\/post\/59837$/);
});

test("a search's and a pool's e621 links run their tags", async ({ page }) => {
  await page.goto("/search");
  await page.getByTestId("search-tags").fill("https://e621.net/posts?tags=wolf+solo&page=2");
  await page.getByTestId("search-submit").click();
  await expect(page).toHaveURL(/\/search\?tags=wolf\+solo$/);
  await page.goBack();
  await page.getByTestId("search-tags").fill("https://e621.net/pools/77");
  await page.getByTestId("search-submit").click();
  await expect(page).toHaveURL(/\/search\?tags=pool%3A77$/);
});

test("a post link in Results' edit sheet closes the sheet, then opens the post over Results", async ({ page }) => {
  await page.goto("/search?tags=wolf");
  await page.getByTestId("query-pill").click();
  const sheet = page.getByTestId("sheet-edit");
  await sheet.getByTestId("search-tags").fill("e621.net/posts/59839");
  // (the mock's autocomplete suggests for anything, and its list covers the sheet's Search button)
  await sheet.getByTestId("search-tags").press("Enter");
  await expect(page).toHaveURL(/\/post\/59839$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/search\?tags=wolf$/);
  await expect(page.getByTestId("sheet-edit")).toHaveCount(0);
});

test("e621's own paths on this site: /posts/<n> opens the post", async ({ page }) => {
  await page.goto("/posts/59839?q=southnorth");
  await expect(page).toHaveURL(/\/post\/59839$/);
  await expect(page.getByTestId("post-page").getByTestId("post-card")).toHaveAttribute("data-post-id", "59839");
});
