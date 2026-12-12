import { expect, test, type Page } from "@playwright/test";
import { defaultSpecs, mockE621 } from "./mock";

/**
 * Links in and out: a share link (`?v=1`), an e621 search link (`?tags=`), and Results' "Copy share
 * link", with your sign-in when Settings › Account allows it (ported from the classic slideshow's
 * flows when it was removed, 2026-11-28).
 */

/** Seed localStorage once per test (not on reloads). */
async function seed(page: Page, s: { search?: object; playback?: object; creds?: { username: string; apiKey: string } }) {
  await page.addInitScript((s) => {
    if (localStorage.getItem("e6ss:seeded")) return;
    localStorage.setItem("e6ss:seeded", "1");
    if (s.playback) localStorage.setItem("e6ss:v1:playback", JSON.stringify(s.playback));
    if (s.search) localStorage.setItem("e6ss:v1:search", JSON.stringify(s.search));
    if (s.creds) localStorage.setItem("e6ss:v1:creds", JSON.stringify(s.creds));
  }, s);
}

test("a share link opens its Results and plays them, without touching saved settings", async ({ page }) => {
  const mock = await mockE621(
    page,
    defaultSpecs().map((s) => (s.id === 1150 ? { ...s, tags: ["badtag"] } : s)),
  );
  const own = { tags: "my_search", blacklist: "badtag" };
  await seed(page, { search: own, playback: { intervalSec: 60 } });
  await page.goto("/?v=1&tags=wolf&style=kenburns&int=30&mute=0");

  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", "1149"); // the visitor's own blacklist still applies
  expect(mock.searches[0].tags).toContain("wolf");
  await expect(page.getByText("Videos start muted")).toBeVisible();
  await expect(page).toHaveURL(/\/search\?v=1&tags=wolf&.*play=1149$/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:search")!))).toEqual(own);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:playback")!))).toEqual({ intervalSec: 60 });
  // Back steps down: the link's Results, then Following.
  await page.goBack();
  await expect(page.getByTestId("player")).toHaveCount(0);
  await expect(page.getByText("From a link")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/following$/);
});

test("a ?tags= link plays the e621 search as-is, with the visitor's playback and blacklist", async ({ page }) => {
  const mock = await mockE621(
    page,
    defaultSpecs().map((s) => (s.id === 1150 ? { ...s, tags: ["badtag"] } : s)),
  );
  const own = {
    tags: "my_search",
    blacklist: "badtag",
    ratings: { s: true, q: false, e: false },
    media: { image: true, gif: false, video: false },
    order: "score",
    minScore: 50,
  };
  await seed(page, { search: own, playback: { intervalSec: 60, style: "kenburns" } });
  await page.goto("/?tags=wolf++solo");

  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", "1149"); // saved blacklist still applies
  expect(mock.searches[0].tags).toBe("wolf solo"); // no saved filters or ratings added
  await expect(page).toHaveURL(/\/search\?l=1&tags=wolf\+solo&play=1149$/);
  // nothing saved: a later visit has the visitor's own search
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:search")!))).toEqual(own);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:playback")!))).toEqual({ intervalSec: 60, style: "kenburns" });
});

test("Copy share link: the search, and your sign-in only in the fragment when Account allows it; a visitor borrows it for that tab", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mockE621(page);
  await seed(page, { creds: { username: "tester", apiKey: "goodkey" } });
  const copy = async () => {
    await page.goto("/search?tags=wolf");
    await expect(page.getByTestId("post-card").first()).toBeVisible();
    await page.locator("[data-menu=menu]").filter({ visible: true }).first().click();
    await page.getByTestId("copy-share-link").click();
    return new URL(await page.evaluate(() => navigator.clipboard.readText()));
  };
  const plain = await copy();
  expect(plain.searchParams.get("tags")).toBe("wolf");
  expect(plain.hash).toBe("");
  expect(plain.href).not.toContain("goodkey");

  await page.goto("/settings/account");
  await page.getByTestId("share-sign-in").check();
  const url = await copy();
  await expect(page.getByText("Share link copied, with your sign-in")).toBeVisible();
  expect(url.hash).toBe("#u=tester&k=goodkey");
  expect(url.search).not.toContain("goodkey");

  // A fresh visitor with their own saved key: the link's sign-in is used but not saved over it.
  const visitor = await context.browser()!.newContext();
  const p2 = await visitor.newPage();
  const mock2 = await mockE621(p2);
  await p2.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "mine", apiKey: "goodkey" })));
  await p2.goto(url.href);
  await expect(p2.getByTestId("player")).toHaveAttribute("data-post-id", /\d+/);
  expect(mock2.searches[0].auth).toBe(`Basic ${Buffer.from("tester:goodkey").toString("base64")}`);
  expect(p2.url()).not.toContain("goodkey");
  // Close the player, leave the link's Results: Following never uses a borrowed sign-in; Account shows it.
  await p2.keyboard.press("Escape");
  await expect(p2.getByTestId("player")).toHaveCount(0);
  await p2.keyboard.press("Escape");
  await expect(p2).toHaveURL(/\/following$/);
  await expect(p2.getByTestId("following-sign-in")).toBeVisible();
  await p2.getByTestId("tab-settings").filter({ visible: true }).first().click();
  await expect(p2.getByTestId("account-name")).toHaveText("tester");
  await expect(p2.getByTestId("settings-page-account")).toContainText("On a shared link, for this tab");
  await expect(p2.getByTestId("share-sign-in")).toHaveCount(0); // a borrowed key can't be re-shared
  expect(await p2.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:creds")!))).toEqual({ username: "mine", apiKey: "goodkey" });
  // its Sign out asks too, ends the borrowing for this tab, and leaves the visitor's own saved key alone
  await p2.getByTestId("sign-out").click();
  await p2.getByTestId("sign-out-confirm-e6").click();
  await expect(p2.getByTestId("account-signed-out")).toBeVisible();
  expect(await p2.evaluate(() => JSON.parse(localStorage.getItem("e6ss:v1:creds")!))).toEqual({ username: "mine", apiKey: "goodkey" });
  await visitor.close();
});

test("signing out turns sharing the sign-in back off", async ({ page }) => {
  await mockE621(page);
  await seed(page, { creds: { username: "tester", apiKey: "goodkey" } });
  await page.goto("/settings/account");
  await page.getByTestId("share-sign-in").check();
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:shareSignIn"))).toBe("true");
  await page.getByTestId("sign-out").click();
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect(page.getByTestId("account-signed-out")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("e6ss:v1:shareSignIn"))).toBeNull();
});

test("the e621 button's userscript is served, named for updates", async ({ request }) => {
  const res = await request.get("/e621-slideshow.user.js");
  expect(res.ok()).toBe(true);
  const script = await res.text();
  expect(script).toContain("// ==UserScript==");
  // the button on e621 says the app's name; the script keeps its name in the manager, so it updates
  expect(script).toContain('"▶ eLicks21"');
  expect(script).toContain("// @name         e621 Slideshow button");
});

/** e621's search box as its pages draw it (e621ng posts/partials/common/_search), around the userscript. */
async function e621Page(page: import("@playwright/test").Page, url: string, tags = "") {
  await page.route("https://e621.net/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><section class="post-search"><form action="/posts" class="post-search-form"><textarea name="tags">${tags}</textarea></form></section><div id="image-and-nav"></div>`,
    }),
  );
  await page.goto(url);
  const script = await (await page.request.get("/e621-slideshow.user.js")).text();
  await page.addScriptTag({ content: script });
}

test("the userscript on a post's page: Open in eLicks21 opens the post; the search button only with a search", async ({ page }) => {
  await e621Page(page, "https://e621.net/posts/5983958?q=southnorth", "southnorth");
  await expect(page.locator("#e6ss-post")).toHaveAttribute("href", "https://e621.cumdump.dog/post/5983958");
  await expect(page.locator("#e6ss-post")).toHaveText("▶ Open in eLicks21");
  const play = page.locator("#e6ss-slideshow");
  await expect(play).toHaveText("▶ Play search in eLicks21");
  await expect(play).toHaveAttribute("href", "https://e621.cumdump.dog/?tags=southnorth");
  // the post's button comes first, under the search box
  expect(await page.evaluate(() => document.querySelector("#e6ss-post")?.nextElementSibling?.id)).toBe("e6ss-slideshow");

  await e621Page(page, "https://e621.net/posts/12345");
  await expect(page.locator("#e6ss-post")).toHaveAttribute("href", "https://e621.cumdump.dog/post/12345");
  await expect(page.locator("#e6ss-slideshow")).toBeHidden();
});

test("the userscript on a search page: one button that plays the search", async ({ page }) => {
  await e621Page(page, "https://e621.net/posts?tags=wolf+solo", "wolf solo");
  await expect(page.locator("#e6ss-post")).toHaveCount(0);
  await expect(page.locator("#e6ss-slideshow")).toHaveText("▶ eLicks21");
  await expect(page.locator("#e6ss-slideshow")).toHaveAttribute("href", "https://e621.cumdump.dog/?tags=wolf+solo");
});
