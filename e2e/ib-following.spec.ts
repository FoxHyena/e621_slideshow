import type { Page } from "@playwright/test";
import { expect, ibSignedIn, mockInkbunny, pickSite, test, unreadTime, type IbMock, type IbMockSub, memberSid } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Following with Inkbunny's inbox (S2b; docs/inkbunny/UX.md §7, §16; PLAN P7, decision 5; O7.1 to O7.5, OR.1):
 * New is after the session's threshold T, the divider and the dots stay put, "Updated" is New again, marking seen
 * moves our own marker on this device, an expired search pages on without repeats. Everything against the mocks;
 * `test` is ib-mock's, which fails on a stray host (and on e621 asked for on an Inkbunny screen).
 */

/** Three in the last two days (one Updated), then 27 older ones: ten days back and more. */
const inbox = (): IbMockSub[] => [
  { id: 9100, artist: "Fox_Painter", unread: 0.1 },
  { id: 9101, artist: "Fox_Painter", unread: 0.5, updated: true },
  { id: 9102, artist: "Otter_Inks", unread: 1.5 },
  ...Array.from({ length: 27 }, (_, i): IbMockSub => ({ id: 9000 - i, artist: "Otter_Inks", unread: 10 + i * 0.1, ageDays: 10 })),
  // posted, but not in the inbox (read on Inkbunny, or from an artist not watched)
  { id: 7000, artist: "Stranger" },
];

const KEY = (name: string) => `e6ss:v1:${name}`;
const store = (page: Page, name: string) => page.evaluate((k) => localStorage.getItem(k), KEY(name));
const status = (page: Page) => page.getByTestId("following-status");
const subsOnShow = (page: Page) => page.getByTestId("post-card").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-post-id")) / -10_000));

/** Scroll until a windowed row is in the DOM, then bring it into view. */
async function reveal(page: Page, testId: string) {
  const el = page.getByTestId(testId).first();
  for (let i = 0; i < 40 && (await el.count()) === 0; i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(50);
  }
  await el.scrollIntoViewIfNeeded();
  return el;
}
const scrollPast = async (page: Page) => {
  await reveal(page, "caught-up");
  await page.evaluate(() => window.scrollBy(0, window.innerHeight + 200));
};

/** Inkbunny signed in, e621 signed out (UX §16 row 3): Following is the inbox. */
async function inboxOnly(page: Page, subs = inbox()): Promise<{ mock: IbMock; subs: IbMockSub[] }> {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs);
  await ibSignedIn(page, mock);
  return { mock, subs };
}
const searches = (mock: IbMock) => mock.calls.filter((c) => c.script === "search" && c.fields.unread_submissions === "yes");

test("signed in to Inkbunny only, Following is the inbox: unread submissions, newest added first (UX §16 row 3, PLAN P7)", async ({ page }) => {
  const { mock } = await inboxOnly(page);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  expect(searches(mock)[0].fields).toMatchObject({ unread_submissions: "yes", orderby: "unread_datetime", get_rid: "yes" });
  // the sid is the member's, so the account's own inbox is what is read
  expect(searches(mock)[0].fields.sid).toBe(memberSid(1));
  // in the inbox's order, and the submission that isn't unread isn't there
  const shown = await subsOnShow(page);
  expect(shown.slice(0, 3)).toEqual([9100, 9101, 9102]);
  expect(shown).not.toContain(7000);
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  // e621's side is one sign-in away
  await expect(page.getByTestId("following-e621-row")).toContainText("Sign in with e621 to add e621 posts");
});

test("a first sign-in: the last 7 days are New, older sits below the divider with the one-time footnote (decision 5, O7.5)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await expect(page.getByTestId("card-new")).toHaveCount(3);
  const divider = await reveal(page, "caught-up");
  await expect(divider).toContainText("You’re caught up");
  await expect(page.getByTestId("caught-note")).toHaveText("Older unread posts from Inkbunny are below.");
  // the footnote is a one-time thing: it is kept as shown
  expect(await store(page, "ib-older-note:some_one")).toBe("1");
  const t = JSON.parse((await store(page, "ib-threshold:some_one"))!);
  expect(t.first).toBe(true);
  // T is seven days back (a minute either way)
  const days = (Date.now() - Date.parse(t.t.replace(" ", "T") + "Z")) / 86_400_000;
  expect(days).toBeGreaterThan(6.99);
  expect(days).toBeLessThan(7.01);
});

test("an Updated submission is New again, with 'Updated' where 'New' sits (UX §7, O7.3)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  const cards = page.getByTestId("post-card");
  await expect(cards.first()).toBeVisible();
  await expect(cards.nth(0).getByTestId("card-new")).toHaveText("New");
  await expect(cards.nth(1).getByTestId("card-new")).toHaveText("Updated");
  await expect(cards.nth(1)).toHaveAttribute("aria-label", /^Updated post/);
  await expect(cards.nth(2).getByTestId("card-new")).toHaveText("New");
});

test("a reload keeps the same dots and divider: T is the session's (O7.1)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  const before = await store(page, "ib-threshold:some_one");
  await page.reload();
  await expect(status(page)).toHaveText("3 new since your last visit");
  await expect(page.getByTestId("card-new")).toHaveCount(3);
  expect(await store(page, "ib-threshold:some_one")).toBe(before);
});

test("a screen past the divider, at rest: the marker moves on this device, the counts and the dots clear (UX §7, O7.1; main's rule, 2026-12-01)", async ({ page }) => {
  const { subs } = await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await scrollPast(page);
  await expect(page.getByText("Marked as seen on this device")).toBeVisible({ timeout: 8000 });
  // M is the newest inbox time Inkbunny sent, as the fixed-width string
  const top = unreadTime(subs[0]).replace("+00", "").padEnd(26, "0");
  expect(JSON.parse((await store(page, "ib-seen:some_one"))!)).toBe(top);
  await expect(status(page)).toHaveText("All caught up");
  await expect(page.getByTestId("caught-note")).toHaveText("Inkbunny still shows them as unread");
  // marked posts lose their dots, while the divider stays where the feed started (T did not move)
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("card-new")).toHaveCount(0);
  await expect(page.getByTestId("caught-note")).toBeVisible();
  // and a reload in the session starts from the mark: nothing unseen
  await page.reload();
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect(page.getByTestId("card-new")).toHaveCount(0);
  await expect(status(page)).toHaveText("All caught up");
});

test("the next session starts from the marker: nothing is New once it was marked (O7.1)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  await scrollPast(page);
  await expect(page.getByText("Marked as seen on this device")).toBeVisible({ timeout: 8000 });
  // twelve hours on: the session's record has aged out
  await page.evaluate((k) => {
    const t = JSON.parse(localStorage.getItem(k)!);
    localStorage.setItem(k, JSON.stringify({ ...t, at: Date.now() - 13 * 3_600_000 }));
  }, KEY("ib-threshold:some_one"));
  await page.reload();
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect(page.getByTestId("card-new")).toHaveCount(0);
  await expect(status(page)).toHaveText("All caught up");
});

test("a post one microsecond after T is New, and one at T is not (O7.2, through the screen)", async ({ page }) => {
  const T = "2026-11-29 12:00:00.000000";
  await inboxOnly(page, [
    { id: 9200, artist: "Fox_Painter", unread: "2026-11-29 12:00:00.000001+00" },
    { id: 9199, artist: "Fox_Painter", unread: "2026-11-29 12:00:00.0000+00" },
    { id: 9198, artist: "Fox_Painter", unread: "2026-11-29 11:59:59.99+00" },
  ]);
  // the account's marker is T already (kept from an earlier session, still within its 12 hours)
  await page.addInitScript(
    ([seen, thr, t]) => {
      localStorage.setItem(seen, JSON.stringify(t));
      localStorage.setItem(thr, JSON.stringify({ t, at: Date.now(), first: false, note: false, marked: false }));
    },
    [KEY("ib-seen:some_one"), KEY("ib-threshold:some_one"), T],
  );
  await page.goto("/following");
  await expect(page.getByTestId("post-card")).toHaveCount(3);
  await expect(page.getByTestId("card-new")).toHaveCount(1);
  await expect(page.getByTestId("post-card").first().getByTestId("card-new")).toBeVisible();
});

test("newer posts in the inbox: what was shown is marked, the pill offers the newer ones, and tapping it starts over (UX §4; main's rule, 2026-12-01)", async ({ page }) => {
  const { subs } = await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  // a post lands in the inbox after the feed loaded
  subs.unshift({ id: 9300, artist: "Fox_Painter", unread: 0 });
  await scrollPast(page);
  await expect(page.getByTestId("new-posts-pill")).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId("new-posts-pill")).toContainText("new post");
  // the three that were shown are marked (the marker is ours alone), and it says newer ones are waiting
  await expect(page.getByText("Marked as seen on this device. Newer posts are waiting.")).toBeVisible();
  expect(await store(page, "ib-seen:some_one")).not.toBeNull();
  await page.getByTestId("new-posts-pill").click();
  await expect(page.getByTestId("post-card").first()).toHaveAttribute("data-post-id", String(-9300 * 10_000));
  await expect(page.getByTestId("new-posts-pill")).toHaveCount(0);
  // the new feed starts from the mark: only the one that came in since is New
  await expect(status(page)).toHaveText("1 new since your last visit");
});

test("⋯ › Mark all as seen asks first, says where it lands, and does it (UX §7)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-mark-all").click();
  await expect(page.getByTestId("sheet-mark-all")).toContainText("Mark 3 new posts as seen on this device?");
  await page.getByTestId("mark-all-confirm").click();
  await expect(page.getByText("Marked as seen on this device")).toBeVisible();
  expect(await store(page, "ib-seen:some_one")).not.toBeNull();
  await expect(status(page)).toHaveText("All caught up");
});

test("with a filter on, resting past the divider marks nothing (some new posts were never shown)", async ({ page }) => {
  await inboxOnly(page, [...inbox().map((s) => (s.id === 9100 ? { ...s, mime: "video/webm" } : s))]);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await page.getByTestId("chip-media").click();
  // Videos off: a filter is on
  await page.getByTestId("media-video").uncheck();
  await page.getByTestId("drop-outside").click({ position: { x: 5, y: 700 } });
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await scrollPast(page);
  await page.waitForTimeout(2500);
  expect(await store(page, "ib-seen:some_one")).toBeNull();
});

test("an expired search is searched again, and the long inbox pages on in order without repeats (O7.4)", async ({ page }) => {
  const long = Array.from({ length: 230 }, (_, i): IbMockSub => ({ id: 20_000 - i, artist: "Fox_Painter", unread: 0.01 + i * 0.01 }));
  const { mock } = await inboxOnly(page, long);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  mock.expireRids = 1;
  // reading on past the first hundred: the second page's search has expired
  const asked = () => mock.calls.filter((c) => c.script === "submissions").flatMap((c) => c.fields.submission_ids.split(",").map(Number));
  for (let i = 0; i < 60 && asked().length < 200; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);
  }
  await expect.poll(() => asked().length, { timeout: 20_000 }).toBeGreaterThanOrEqual(200);
  // searched again from the top once (a search without a rid after the expired one), and nothing was asked for twice
  const rids = mock.calls.filter((c) => c.script === "search").map((c) => c.fields.rid ?? "new");
  expect(rids[0]).toBe("new");
  expect(rids[1]).not.toBe("new"); // the second page, by the first search's rid: expired
  expect(rids[2]).toBe("new");
  const ids = asked();
  expect(new Set(ids).size).toBe(ids.length);
  // in the inbox's order: the ids fall (a later time is a lower id in this inbox)
  expect(ids).toEqual([...ids].sort((a, b) => b - a));
});

test("the player plays the inbox, and playing past the last new post marks it seen (UX §7)", async ({ page }) => {
  await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await page.getByTestId("play-fab").click();
  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(-9100 * 10_000));
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(-9000 * 10_000));
  await expect(page.getByText("Marked as seen on this device")).toBeVisible({ timeout: 8000 });
});

test("signed out of Inkbunny, with e621 signed in: e621's feed, plus a row that hides for 30 days with Not now (UX §16 row 5)", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  const mock = await mockInkbunny(page, inbox());
  await page.addInitScript(() => {
    localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true }));
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    }
  });
  await page.goto("/following");
  // e621's own screen, in e621's colours; this account follows no one, so it is e621's first run, and the row stays there too
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
  await expect(page.getByRole("heading", { name: "Find artists to follow" })).toBeVisible();
  const nag = page.getByTestId("ib-nag");
  await expect(nag).toContainText("Sign in to Inkbunny to see its new posts");
  await nag.getByTestId("ib-nag-sign-in").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("ib-nag-not-now").click();
  await expect(nag).toHaveCount(0);
  const until = Number(await store(page, "ib-nag-until"));
  expect(until - Date.now()).toBeGreaterThan(29 * 86_400_000);
  await page.reload();
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect(page.getByTestId("ib-nag")).toHaveCount(0);
  // no inbox was asked for, as a guest or otherwise
  expect(searches(mock)).toHaveLength(0);
});

test("signed out of both, with Inkbunny on: e621's landing and the row 'Or sign in to Inkbunny' (UX §16 row 2)", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  const mock = await mockInkbunny(page, inbox());
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true })));
  await page.goto("/following");
  await expect(page.getByTestId("following-signed-out")).toBeVisible();
  await expect(page.getByTestId("ib-nag")).toContainText("Or sign in to Inkbunny");
  // "Or" follows e621's own sign-in: the row is under the landing's card, above Popular (owner, 2026-11-30)
  const [card, nag, popular] = await Promise.all([
    page.getByTestId("following-signed-out").boundingBox(),
    page.getByTestId("ib-nag").boundingBox(),
    page.locator(".section-title", { hasText: "Popular" }).first().boundingBox(),
  ]);
  expect(nag!.y).toBeGreaterThanOrEqual(card!.y + card!.height - 1);
  expect(nag!.y + nag!.height).toBeLessThanOrEqual(popular!.y + 1);
  expect(searches(mock)).toHaveLength(0);
});

test("with Inkbunny off nothing about it is on Following (the row, the switch, the chunk)", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  await mockInkbunny(page, inbox());
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" })));
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect(page.getByTestId("ib-nag")).toHaveCount(0);
  await expect(page.getByTestId("site-switch")).toHaveCount(0);
});

test("signed in to both: the switch starts on Both; each site when picked, kept across a reload (UX §16 row 6, §10, §18)", async ({ page, hosts }) => {
  hosts.allowE621();
  const e6 = await mockE621(page);
  e6.subscriptions = ["fox_artist"];
  const mock = await mockInkbunny(page, inbox());
  await ibSignedIn(page, mock);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    }
  });
  await page.goto("/following");
  const sw = page.getByTestId("site-switch");
  await expect(sw).toBeVisible();
  // S4: Both is the default when both are signed in (it reads Inkbunny's inbox too)
  await expect(sw).toHaveAttribute("data-site-is", "both");
  await pickSite(page, "e6");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
  await expect(sw).toHaveAttribute("data-site-is", "e6");
  await pickSite(page, "ib");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await page.reload();
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "ib");
  await expect(status(page)).toHaveText("3 new since your last visit");
  // and back
  await pickSite(page, "e6");
  await expect(page.locator(".shell")).toHaveAttribute("data-site", "e6");
});

test("signing out of Inkbunny leaves the inbox: e621's landing and the row, no inbox calls after (UX §16, ENGINEERING §2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { mock } = await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await page.goto("/settings/account");
  await page.getByTestId("account-ib-signout").click();
  await page.getByTestId("sign-out-confirm-ib").click();
  // the sheet closes once Inkbunny's sign-out is done (its code may still be on its way: the idle prefetch waits for the first pictures)
  await expect(page.getByTestId("sign-out-confirm-ib")).toHaveCount(0, { timeout: 10_000 });
  const before = searches(mock).length;
  await page.goto("/following");
  await expect(page.getByTestId("following-signed-out")).toBeVisible();
  await expect(page.getByTestId("ib-nag")).toContainText("Or sign in to Inkbunny");
  expect(searches(mock)).toHaveLength(before);
  // the marker is the account's own and stays: signing back in doesn't make it a first sign-in
  expect(await store(page, "ib-threshold:some_one")).not.toBeNull();
});

test("a session that dies in the inbox: 'Inkbunny signed you out' with the way back in (UX §7, O3.2)", async ({ page, hosts }) => {
  hosts.allowE621();
  const { mock } = await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  // Inkbunny ends the session; the next call finds out
  // (a filter on, so the short list doesn't mark itself after 0.5 s at rest and find out before the menu is opened)
  await page.getByTestId("chip-hide-faved").click();
  await expect(status(page)).toHaveText("3 new since your last visit");
  mock.live.clear();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.getByTestId("following-more").click();
  await page.getByTestId("following-refresh").click();
  await expect(page.getByText("Inkbunny signed you out")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("following-signed-out")).toBeVisible();
});

test("on a computer, the sidebar's badge counts the inbox's new posts while another tab is open (UX §7)", async ({ page, hosts }) => {
  hosts.allowE621();
  await inboxOnly(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  await page.getByRole("link", { name: /Settings/ }).first().click();
  await expect(page.getByTestId("side-badge")).toHaveText("3");
});

test("an empty inbox says so (UX §7)", async ({ page }) => {
  await inboxOnly(page, [{ id: 7000, artist: "Stranger" }]);
  await page.goto("/following");
  await expect(page.getByTestId("following-empty")).toContainText("No new submissions");
});

test("Inkbunny asked us to slow down: the inbox says so, with Try now (UX §7, §12)", async ({ page }) => {
  const { mock } = await inboxOnly(page);
  mock.override = (script) => (script === "search" ? { status: 429, body: undefined } : null);
  await page.goto("/following");
  await expect(page.getByText("Inkbunny asked us to slow down")).toBeVisible({ timeout: 15_000 });
});

test("the inbox's requests stay within the lane: one call a second at most (O12.1)", async ({ page }) => {
  const { mock } = await inboxOnly(page);
  const at: number[] = [];
  page.on("request", (r) => {
    if (/\/ib\/api\/(search|submissions)\.php$/.test(r.url())) at.push(Date.now());
  });
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect.poll(() => mock.calls.filter((c) => c.script === "submissions").length).toBeGreaterThan(0);
  for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(850);
});

test("a post read on Inkbunny's website leaves the unread inbox, and Following still shows it, in its time order (remembered posts, 2026-12-01)", async ({ page }) => {
  const { mock, subs } = await inboxOnly(page);
  mock.watches = [{ id: "11", name: "Fox_Painter" }, { id: "12", name: "Otter_Inks" }];
  await page.goto("/following");
  await expect(status(page)).toHaveText("3 new since your last visit");
  expect((await subsOnShow(page)).slice(0, 3)).toEqual([9100, 9101, 9102]);
  expect(await page.evaluate(() => localStorage.getItem("e621.ib.inbox:some_one"))).toContain('"9101"');
  // read on the website: Inkbunny's unread list no longer has the middle one (the mock stops listing it)
  subs.find((s) => s.id === 9101)!.unread = undefined;
  await page.reload();
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // it is still there, between its neighbours, and its time is what it was
  expect((await subsOnShow(page)).slice(0, 4)).toEqual([9100, 9101, 9102, 9000]);
  // still New (its inbox time is after the threshold): the count didn't lose it
  await expect(page.getByTestId("card-new")).toHaveCount(3);
});
