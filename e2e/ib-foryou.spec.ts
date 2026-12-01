import type { Page } from "@playwright/test";
import { expect, ibOn, ibSignedIn, mockInkbunny, test, type IbMock, type IbMockSub } from "./ib-mock";
import { defaultSpecs, mockE621, type E621Mock, type MockPostSpec } from "./mock";

/**
 * Inkbunny favorites into For You (S3b; docs/inkbunny/UX.md §17, PLAN P10; O-S3b.*): your Inkbunny favorites that e621 holds
 * (found by file hash) count in For You's profile like e621 favorites, are not recommended back, and change nothing when
 * Inkbunny is off or you are a guest. Synthetic data: made-up hashes, e621 and Inkbunny are mocks.
 */
const H = (n: number) => n.toString(16).padStart(32, "0");
/** the e621 twins of the five Inkbunny favorites (ids 9101 to 9105) */
const TWINS = [1, 2, 3, 4, 5].map((n) => 4512000 + n);
const FAVS = [9101, 9102, 9103, 9104, 9105];
const RANK = /^(~?(pawpads|plushies) ){1,2}date:>=7_days_ago order:score$/;

const cardIds = (page: Page) => page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id"))));
const firstRanked = (page: Page) => expect(page.getByTestId("post-card").first()).toBeVisible({ timeout: 15_000 });
const ranks = (m: E621Mock) => m.searches.filter((s) => RANK.test(s.tags));
const lookups = (m: E621Mock) => m.searches.filter((s) => s.tags.startsWith("md5:"));

/** The keys the device keeps in IndexedDB (bigStorage: database `e6ss`, store `kv`). */
const keptKeys = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open("e6ss");
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("kv")) return resolve([]);
          const req = db.transaction("kv").objectStore("kv").getAllKeys();
          req.onsuccess = () => resolve(req.result.map(String));
          req.onerror = () => resolve([]);
        };
      }),
  );

/**
 * Until a ranking has searched the seeds' tag. The first ranking waits for a first-ever sync, so the favorites may land
 * before it (it has them) or after (For You offers Update ranking, as for any change of profile): both end here.
 */
const seeded = (page: Page, e6: E621Mock) =>
  expect
    .poll(
      async () => {
        const pill = page.getByTestId("update-ranking");
        if (await pill.isVisible()) await pill.click();
        return ranks(e6).some((s) => s.tags.includes("plushies"));
      },
      { timeout: 25_000 },
    )
    .toBe(true);

interface Opts {
  /** Inkbunny: off (default), `guest` (on, signed out) or `member` */
  ib?: "guest" | "member";
}

/** 10 e621 favorites tagged `pawpads`; five Inkbunny favorites whose e621 twins are tagged `plushies`; e621 has more posts of each. */
async function setup(page: Page, o: Opts = {}): Promise<{ e6: E621Mock; ib: IbMock }> {
  const specs: MockPostSpec[] = [
    ...defaultSpecs(20),
    ...TWINS.map((id, i) => ({ id, md5: H(i + 1), tags: ["plushies", "solo"], favs: 9 })),
    { id: 3001, tags: ["plushies", "solo"], favs: 8 },
    { id: 3002, tags: ["plushies", "solo"], favs: 7 },
    { id: 3003, tags: ["pawpads", "solo"], favs: 6 },
  ];
  const e6 = await mockE621(page, specs);
  e6.filterPositive = true;
  e6.setFavorites(Array.from({ length: 10 }, (_, i) => ({ id: 2000 + i, tags: ["pawpads", "solo"] })));
  e6.tagCounts = { pawpads: 5, plushies: 5 };
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
  });
  const subs: IbMockSub[] = FAVS.map((id, i) => ({ id, artist: "Fox_Painter", md5: [H(i + 1)] }));
  const ib = await mockInkbunny(page, subs);
  ib.favorites["4242"] = [...FAVS];
  if (o.ib === "member") await ibSignedIn(page, ib);
  else if (o.ib === "guest") await ibOn(page);
  return { e6, ib };
}
const favoritesReads = (ib: IbMock) => ib.calls.filter((c) => c.script === "search" && c.fields.favs_user_id);

test("signed in on both sites, the Inkbunny favorites e621 holds count in For You: its tags are searched, the twins are looked up in one request, and none is recommended back (O-S3b.1, 3, 4)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6, ib } = await setup(page, { ib: "member" });
  await page.goto("/for-you");
  await firstRanked(page);
  // the seeds' tag is in the ranking's searches: it came from the Inkbunny favorites alone
  await seeded(page, e6);
  expect(ranks(e6).some((s) => s.tags.includes("pawpads"))).toBe(true);
  // read as a member's favorites, 100 at a time, with one details call; found on e621 by their hashes in one request
  expect(favoritesReads(ib)).toHaveLength(1);
  expect(favoritesReads(ib)[0].fields).toMatchObject({ favs_user_id: "4242", orderby: "fav_datetime", submissions_per_page: "100" });
  expect(lookups(e6)).toHaveLength(1);
  expect(lookups(e6)[0].tags.replace(/^md5:/, "").split(",").sort()).toEqual([1, 2, 3, 4, 5].map(H).sort());
  // the e621 posts they matched are not recommended back; the rest of what the tag brings is
  await expect.poll(async () => (await cardIds(page)).includes(3001)).toBe(true);
  const shown = await cardIds(page);
  expect(shown.filter((id) => TWINS.includes(id))).toEqual([]);
  expect(shown).toEqual(expect.arrayContaining([3001, 3002]));
});

test("Inkbunny off: For You is as it was: no Inkbunny request of any kind, no md5 lookup, and the seeds' tag is never searched (O-S3b.6, OR.1)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6, ib } = await setup(page);
  await page.goto("/for-you");
  await firstRanked(page);
  expect(ranks(e6).length).toBeGreaterThan(0);
  expect(e6.searches.some((s) => s.tags.includes("plushies"))).toBe(false);
  expect(lookups(e6)).toHaveLength(0);
  expect(ib.calls).toEqual([]);
  expect(await cardIds(page)).toEqual(expect.arrayContaining([3003]));
});

test("on but signed out of Inkbunny, a guest's For You is as it was too: nothing of their favorites is read (O-S3b.6)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6, ib } = await setup(page, { ib: "guest" });
  await page.goto("/for-you");
  await firstRanked(page);
  expect(e6.searches.some((s) => s.tags.includes("plushies"))).toBe(false);
  expect(lookups(e6)).toHaveLength(0);
  expect(favoritesReads(ib)).toHaveLength(0);
});

test("a reload within the day uses what the device kept: no second read of the favorites, no second lookup, and the seeds count at once (O-S3b.7)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6, ib } = await setup(page, { ib: "member" });
  await page.goto("/for-you");
  await firstRanked(page);
  await seeded(page, e6);
  await expect.poll(() => keptKeys(page)).toContain("ib-seeds:some_one");
  const reads = favoritesReads(ib).length;
  const asked = lookups(e6).length;
  await page.reload();
  await firstRanked(page);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-synced")).toContainText("5 more from Inkbunny", { timeout: 15_000 });
  expect(favoritesReads(ib)).toHaveLength(reads);
  expect(lookups(e6)).toHaveLength(asked);
});

test("Tune counts only e621's favorites as read, and says how many more came from Inkbunny (O-S3b.3)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ib: "member" });
  await page.goto("/for-you");
  await firstRanked(page);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-status")).toContainText("10 favorites read", { timeout: 15_000 });
  await expect(page.getByTestId("rec-synced")).toContainText("5 more from Inkbunny", { timeout: 15_000 });
});

test("signing out of Inkbunny takes the seeds out of the profile and forgets what the device kept (O-S3b.8)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ib: "member" });
  await page.goto("/for-you");
  await firstRanked(page);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-synced")).toContainText("5 more from Inkbunny", { timeout: 15_000 });
  await expect.poll(() => keptKeys(page)).toContain("ib-seeds:some_one");
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-signout").click();
  await page.getByTestId("sources-ib-signout-confirm").click();
  await expect(page.getByTestId("sources-ib-account")).toHaveCount(0);
  await page.goto("/for-you");
  await firstRanked(page);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-status")).toContainText("10 favorites read", { timeout: 15_000 });
  await expect(page.getByTestId("rec-synced")).not.toContainText("Inkbunny");
  expect(await keptKeys(page)).not.toContain("ib-seeds:some_one");
});

test("Settings › Sources says the favorites help For You, only while Inkbunny is on and a member is signed in (UX §17, O-S3b.9)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ib: "member" });
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-foryou-note")).toHaveText("Your Inkbunny favorites that are also on e621 help For You.");
  await page.getByTestId("sources-ib-switch").uncheck();
  await expect(page.getByTestId("sources-foryou-note")).toHaveCount(0);
});

test("Sources for a guest, or with Inkbunny off, has no such line", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ib: "guest" });
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-ib-signin")).toBeVisible();
  await expect(page.getByTestId("sources-foryou-note")).toHaveCount(0);
});

test("e621 failing the lookup never breaks For You, and the failed read is not kept as 'no matches' (O-S3b.2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { e6, ib } = await setup(page, { ib: "member" });
  e6.searchFails = (tags) => tags.startsWith("md5:");
  await page.goto("/for-you");
  await firstRanked(page);
  expect(e6.searches.some((s) => s.tags.includes("plushies"))).toBe(false);
  await expect.poll(() => lookups(e6).length).toBeGreaterThan(0);
  // a later visit, with e621 well, reads again (nothing was kept)
  e6.searchFails = () => false;
  const reads = favoritesReads(ib).length;
  await page.reload();
  await expect.poll(() => favoritesReads(ib).length).toBeGreaterThan(reads);
  await page.getByTestId("open-tune").click();
  await expect(page.getByTestId("rec-synced")).toContainText("5 more from Inkbunny", { timeout: 20_000 });
});
