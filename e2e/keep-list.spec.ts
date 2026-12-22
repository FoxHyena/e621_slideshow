import type { Page, Route } from "@playwright/test";
import { expect, ibSignedIn, mockInkbunny, pickSite, siteIs, test as ibTest, type IbMock, type IbMockSub } from "./ib-mock";
import { mockE621, mockPost, type E621Mock, type MockPostSpec } from "./mock";

/**
 * A list that has posts never goes away while it is read again (docs/path-a/ENGINEERING.md §3 `renew`): Following's refresh (the
 * pill, a pull, ⋯ › Refresh) and Favorites' read on coming back after a heart, on each of the three sides of the switch.
 * Slow, failed and empty replies, a double tap, leaving mid-load, and another site or account mid-load. Mocks only.
 */

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
type Site = "e6" | "ib" | "both";
const SITES: Site[] = ["e6", "ib", "both"];

const test = ibTest.extend<{ allowed: void }>({
  allowed: [
    async ({ hosts }, use) => {
      hosts.allowE621();
      await use();
    },
    { auto: true },
  ],
});

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

const e6Specs = (n = 60): MockPostSpec[] => Array.from({ length: n }, (_, i) => ({ id: 1150 - i, artist: i % 2 ? "otter_artist" : "fox_artist", created_at: ago(0.2 + i * 0.1) }));
const ibList = (n = 60): IbMockSub[] => Array.from({ length: n }, (_, i) => ({ id: 9100 - i, artist: i % 2 ? "Otter_Inks" : "Fox_Painter", unread: 0.25 + i * 0.1, ageDays: 0.25 + i * 0.1 }));

interface Net {
  e6: E621Mock;
  ib: IbMock;
  /** how long both sites take to answer a list */
  wait: number;
  /** which sites refuse */
  down: Site | null;
  /** lists asked for */
  asks: number;
}

async function setup(page: Page, site: Site, o: { e6?: MockPostSpec[]; ib?: IbMockSub[] } = {}): Promise<Net> {
  const e6 = await mockE621(page, o.e6 ?? e6Specs());
  e6.subscriptions = ["fox_artist", "otter_artist"];
  e6.lastSeen = 1145;
  e6.favSearch = (o.e6 ?? e6Specs()).map(mockPost);
  const subs = o.ib ?? ibList();
  const ib = await mockInkbunny(page, subs);
  ib.favorites["4242"] = subs.map((s) => s.id);
  subs.forEach((s) => ib.faved.add(s.id));
  ib.watches = [
    { id: "501", name: "Fox_Painter" },
    { id: "502", name: "Otter_Inks" },
  ];
  const net: Net = { e6, ib, wait: 0, down: null, asks: 0 };
  const gate = async (route: Route, mine: Site, fail: () => Promise<void>) => {
    net.asks++;
    const down = net.down === mine || net.down === "both";
    if (net.wait) await new Promise((r) => setTimeout(r, net.wait));
    await (down ? fail() : route.fallback()).catch(() => {});
  };
  await page.route("https://e621.net/posts.json**", (r) => {
    const tags = new URL(r.request().url()).searchParams.get("tags") ?? "";
    if (!/subscriptions|fav:/.test(tags)) return r.fallback();
    return gate(r, "e6", () => r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ success: false, message: "Mock search failure" }) }));
  });
  await page.route(/\/ib\/api\/search\.php$/, (r) => gate(r, "ib", () => r.fulfill({ status: 502, contentType: "application/json", body: "" })));
  if (site !== "e6") await ibSignedIn(page, ib);
  if (site !== "ib")
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    });
  if (site !== "e6") await siteIs(page, site);
  return net;
}

const cards = (page: Page) => page.locator("[data-testid=post-card]:visible");
const ids = (page: Page) => cards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
const status = (page: Page) => page.locator("[data-testid=following-status]:visible");
const toast = (page: Page) => page.locator("[data-sonner-toast]");

/** From now on, the fewest cards any painted frame showed. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { fewest: number; watching?: boolean };
    w.fewest = Infinity;
    if (w.watching) return;
    w.watching = true;
    const look = () => {
      const n = [...document.querySelectorAll("[data-testid=post-card]")].filter((e) => e.getClientRects().length > 0).length;
      w.fewest = Math.min(w.fewest, n);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const fewest = (page: Page) => page.evaluate(() => (window as unknown as { fewest: number }).fewest);

async function openFollowing(page: Page) {
  await page.goto("/following");
  await expect(cards(page).first()).toBeVisible();
  // (both sides of Both in, and the saved first page checked)
  await page.waitForTimeout(400);
}
async function refresh(page: Page) {
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-refresh").click();
}
/** Another tab, by its link. */
const go = (page: Page, name: "Artists" | "Following") => page.getByRole("link", { name, exact: true }).filter({ visible: true }).first().click();
/** One finger down from the top, past where it arms. */
async function pull(page: Page) {
  await page.evaluate(async () => {
    const t = (y: number) => new Touch({ identifier: 1, target: document.body, clientX: 180, clientY: y });
    const fire = (type: string, touches: Touch[]) => document.body.dispatchEvent(new TouchEvent(type, { touches, changedTouches: touches, bubbles: true, cancelable: true }));
    fire("touchstart", [t(200)]);
    for (let i = 1; i <= 10; i++) {
      fire("touchmove", [t(200 + 20 * i)]);
      await new Promise((r) => requestAnimationFrame(r));
    }
    fire("touchend", []);
  });
}
/** something newer on the site(s) in use */
function newer(net: Net, site: Site): number {
  if (site !== "ib") net.e6.setPosts([{ id: 1200, artist: "fox_artist", created_at: ago(0.01) }, ...e6Specs()]);
  return site === "ib" ? 0 : 1200;
}

for (const site of SITES) {
  test.describe(`Following, ${site}`, () => {
    test("⋯ › Refresh, slow: the posts stay until the new list is in, and it says so", async ({ page }) => {
      const net = await setup(page, site);
      await openFollowing(page);
      const top = newer(net, site);
      const asked = net.asks;
      net.wait = 700;
      await refresh(page);
      await watch(page);
      await page.waitForTimeout(300);
      expect(await fewest(page)).toBeGreaterThan(0);
      await expect(status(page)).toHaveText("Refreshing…");
      await expect(status(page)).not.toHaveText("Refreshing…", { timeout: 10_000 });
      expect(net.asks).toBeGreaterThan(asked);
      if (top) await expect.poll(async () => (await ids(page))[0]).toBe(top);
      expect(await fewest(page)).toBeGreaterThan(0);
    });

    test("the pill, then a pull: each brings the newer posts in without the list going away", async ({ page }) => {
      const subs = ibList();
      const net = await setup(page, site, { ib: subs });
      await openFollowing(page);
      const add = (n: number) => {
        if (site !== "ib") net.e6.setPosts([...Array.from({ length: n }, (_, i): MockPostSpec => ({ id: 1200 + n - i, artist: "fox_artist", created_at: ago(0.01 - n / 1000) })), ...e6Specs()]);
        if (site !== "e6") subs.unshift({ id: 9200 + n, artist: "Fox_Painter", unread: 0.02 - n / 1000, ageDays: 0.02 - n / 1000 });
      };
      const holds = (n: number) => async () => {
        const on = await ids(page);
        return (site === "ib" || on.includes(1200 + n)) && (site === "e6" || on.includes(-(9200 + n) * 10_000));
      };
      // (the dev server mounts twice, which spends Both's one check in 15 s for newer posts; a refresh starts it over)
      await refresh(page);
      await expect(status(page)).toHaveText(/new since/);
      await page.waitForTimeout(300);
      add(1);
      await go(page, "Artists");
      await go(page, "Following");
      const pill = page.locator("[data-testid=new-posts-pill]:visible");
      await expect(pill).toBeVisible();
      expect(await holds(1)()).toBe(false);
      net.wait = 500;
      await watch(page);
      await pill.click();
      await expect(pill).toHaveCount(0);
      await expect.poll(holds(1)).toBe(true);
      add(2);
      await expect(status(page)).not.toHaveText("Refreshing…");
      await pull(page);
      await expect(status(page)).toHaveText("Refreshing…");
      await expect.poll(holds(2)).toBe(true);
      expect(await fewest(page)).toBeGreaterThan(0);
    });

    test("a refresh that fails keeps the posts and says why; the next one works", async ({ page }) => {
      const net = await setup(page, site);
      await openFollowing(page);
      const before = await ids(page);
      net.down = site;
      await refresh(page);
      await watch(page);
      await expect(toast(page)).toContainText("Couldn't refresh");
      await expect(status(page)).not.toHaveText("Refreshing…");
      expect(await ids(page)).toEqual(before);
      expect(await fewest(page)).toBeGreaterThan(0);
      net.down = null;
      const top = newer(net, site);
      const asked = net.asks;
      await refresh(page);
      await expect.poll(() => net.asks).toBeGreaterThan(asked);
      if (top) await expect.poll(async () => (await ids(page))[0]).toBe(top);
    });

    test("asked for twice at once, it reads the list once", async ({ page }) => {
      const net = await setup(page, site);
      await openFollowing(page);
      let asked = net.asks;
      await refresh(page);
      await expect.poll(() => net.asks).toBeGreaterThan(asked);
      await page.waitForTimeout(800);
      const one = net.asks - asked;
      asked = net.asks;
      net.wait = 1200;
      await refresh(page);
      await refresh(page);
      await expect(status(page)).toHaveText("Refreshing…");
      await expect(status(page)).not.toHaveText("Refreshing…", { timeout: 10_000 });
      net.wait = 0;
      await page.waitForTimeout(500);
      expect(net.asks - asked).toBeLessThanOrEqual(one);
    });

    test("an empty answer is believed: the list says there is nothing", async ({ page }) => {
      const specs = e6Specs();
      const subs = ibList();
      const net = await setup(page, site, { e6: specs, ib: subs });
      await openFollowing(page);
      net.e6.setPosts([]);
      subs.length = 0;
      await refresh(page);
      await expect(cards(page)).toHaveCount(0);
      await expect(status(page)).not.toHaveText("Refreshing…");
      await expect(toast(page)).toHaveCount(0);
    });

    test("left while it loads: coming back has the posts, never an empty list", async ({ page }) => {
      const net = await setup(page, site);
      await openFollowing(page);
      net.wait = 1000;
      await refresh(page);
      await go(page, "Artists");
      await expect(page).toHaveURL(/\/artists/);
      await page.waitForTimeout(300);
      await go(page, "Following");
      await expect(cards(page).first()).toBeVisible();
      await watch(page);
      await page.waitForTimeout(1500);
      expect(await fewest(page)).toBeGreaterThan(0);
      await expect(status(page)).not.toHaveText("Refreshing…", { timeout: 10_000 });
    });
  });

  test.describe(`Favorites, ${site}`, () => {
    /** Down the list, then a favorite taken back or given on another screen, and Back. */
    async function leaveAndHeart(page: Page, net: Net) {
      await page.goto("/favorites");
      await expect(cards(page).first()).toBeVisible();
      await page.waitForTimeout(400);
      await page.mouse.wheel(0, 2500);
      await page.waitForTimeout(500);
      const at = await cards(page).evaluateAll((els) => {
        const c = els.find((e) => e.getBoundingClientRect().bottom > 120)!;
        return { id: Number(c.getAttribute("data-post-id")), top: Math.round(c.getBoundingClientRect().top) };
      });
      // open a post further down, heart it there
      const target = cards(page).nth((await ids(page)).indexOf(at.id) + 1);
      await target.getByTestId("card-menu").click();
      await page.getByTestId("sheet-post").getByTestId("open-post").click();
      await expect(page).toHaveURL(/\/(ib-)?post\//);
      await page.locator("[data-testid=card-fav]:visible").first().click();
      // the heart lands on its site before Back
      await expect.poll(() => net.e6.favorites.length + net.ib.webCalls.filter((c) => c.fields.action).length).toBeGreaterThan(0);
      await page.waitForTimeout(200);
      return at;
    }

    test("coming back after a heart: the list and the reader's place stay while it is read again", async ({ page }) => {
      const net = await setup(page, site);
      const at = await leaveAndHeart(page, net);
      const asked = net.asks;
      net.wait = 700;
      await page.goBack();
      await expect(cards(page).first()).toBeVisible();
      await watch(page);
      await expect.poll(() => net.asks).toBeGreaterThan(asked);
      await page.waitForTimeout(2500);
      expect(await fewest(page)).toBeGreaterThan(0);
      const card = page.locator(`[data-testid=post-card][data-post-id="${at.id}"]:visible`);
      await expect(card).toBeVisible();
      expect(Math.abs((await card.evaluate((e) => Math.round(e.getBoundingClientRect().top))) - at.top)).toBeLessThanOrEqual(2);
    });

    test("coming back after a heart with the site down: the list stays, quietly", async ({ page }) => {
      const net = await setup(page, site);
      const at = await leaveAndHeart(page, net);
      const asked = net.asks;
      net.down = site;
      await page.goBack();
      await expect(cards(page).first()).toBeVisible();
      await watch(page);
      await expect.poll(() => net.asks).toBeGreaterThan(asked);
      await page.waitForTimeout(1500);
      expect(await fewest(page)).toBeGreaterThan(0);
      expect(await ids(page)).toContain(at.id);
      await expect(page.getByText("Couldn't refresh")).toHaveCount(0);
    });
  });
}

test("the switch mid-refresh: the other site's Following shows, and the first one's comes back with its posts", async ({ page }) => {
  const net = await setup(page, "both");
  await openFollowing(page);
  net.wait = 1200;
  await refresh(page);
  await expect(status(page)).toHaveText("Refreshing…");
  await pickSite(page, "ib");
  await expect.poll(async () => (await ids(page)).length > 0 && (await ids(page)).every((n) => n < 0), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(1500);
  expect((await ids(page)).every((n) => n < 0)).toBe(true);
  net.wait = 0;
  await pickSite(page, "both");
  await expect.poll(async () => (await ids(page)).some((n) => n > 0)).toBe(true);
});

test("Favorites as a grid: favorites above taken back leave the reader's row where it was", async ({ page }) => {
  const net = await setup(page, "e6", { e6: e6Specs(150) });
  await page.goto("/favorites");
  await cards(page).first().getByTestId("card-fav").click();
  await expect.poll(() => net.e6.favorites.length).toBe(1);
  await page.getByRole("button", { name: "Show as grid" }).click();
  const tiles = page.locator("[data-testid=grid-tile]:visible");
  await expect(tiles.first()).toBeVisible();
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(500);
  const place = () =>
    tiles.evaluateAll((els) => {
      const e = els.find((x) => x.getBoundingClientRect().bottom > 120)!;
      return { id: e.getAttribute("data-post-id"), top: Math.round(e.getBoundingClientRect().top) };
    });
  const before = await place();
  // two rows' worth gone from the top of e621's list, taken back elsewhere
  net.e6.favSearch = e6Specs(150).slice(6).map(mockPost);
  const asked = net.asks;
  await page.locator(`[data-testid=grid-tile][data-post-id="${before.id}"]`).click({ button: "right" });
  await page.getByTestId("sheet-post").getByTestId("open-post").click();
  await expect(page).toHaveURL(/\/post\//);
  await page.goBack();
  await expect.poll(() => net.asks).toBeGreaterThan(asked);
  await page.waitForTimeout(1000);
  const after = await tiles.evaluateAll((els, id) => Math.round(els.find((x) => x.getAttribute("data-post-id") === id)!.getBoundingClientRect().top), before.id);
  expect(Math.abs(after - before.top)).toBeLessThanOrEqual(2);
});

test("Retry on Both's row: the side that answered stays on show while both are read again", async ({ page }) => {
  const net = await setup(page, "both");
  net.down = "ib";
  await page.goto("/favorites");
  await expect(page.getByTestId("both-row-ib")).toBeVisible();
  await expect(cards(page).first()).toBeVisible();
  net.down = null;
  net.wait = 700;
  await watch(page);
  await page.getByTestId("both-retry").click();
  await expect(page.getByTestId("both-row-ib")).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(async () => (await ids(page)).some((n) => n < 0)).toBe(true);
  expect(await fewest(page)).toBeGreaterThan(0);
});

for (const site of ["e6", "ib"] as const)
  test(`signed out of ${site} mid-refresh: that account's list doesn't come back`, async ({ page }) => {
    const net = await setup(page, site);
    await openFollowing(page);
    net.wait = 2500;
    await refresh(page);
    await expect(status(page)).toHaveText("Refreshing…");
    await page.evaluate(() => {
      history.pushState(null, "", "/settings/account");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.getByTestId(site === "e6" ? "sign-out" : "account-ib-signout").click();
    await page.getByTestId(`sign-out-confirm-${site}`).click();
    await expect(page.getByTestId(site === "e6" ? "sign-out" : "account-ib-signout")).toHaveCount(0);
    await page.waitForTimeout(3000);
    const asked = net.asks;
    await go(page, "Following");
    await page.waitForTimeout(800);
    // (signed out of e621 it shows what's popular; the followed artists' list and its count are gone)
    await expect(status(page)).toHaveCount(0);
    if (site === "ib") await expect(cards(page)).toHaveCount(0);
    expect(net.asks).toBe(asked);
    await expect(toast(page).filter({ hasText: "Couldn't refresh" })).toHaveCount(0);
  });

test("an artist snoozed mid-refresh is left out of the new list too", async ({ page }) => {
  const net = await setup(page, "e6");
  await openFollowing(page);
  net.wait = 2500;
  await refresh(page);
  await expect(status(page)).toHaveText("Refreshing…");
  await page.locator('[data-post-id="1150"]').getByTestId("card-menu").click();
  await page.getByTestId("sheet-post").getByTestId("artist-snooze").click();
  const evens = async () => (await ids(page)).filter((n) => n % 2 === 0).length;
  await expect.poll(evens).toBe(0);
  await expect(status(page)).not.toHaveText("Refreshing…", { timeout: 10_000 });
  expect((await ids(page)).length).toBeGreaterThan(0);
  expect(await evens()).toBe(0);
});
