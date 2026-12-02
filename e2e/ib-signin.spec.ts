import type { Page } from "@playwright/test";
import { expect, IB_TEST_PASSWORD, IB_TEST_USER, ibOn, mockInkbunny, test, type IbMockSub, memberSid } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Inkbunny sign-in, sessions and sign-out (S2a; docs/inkbunny/UX.md §1, §2, §11; ENGINEERING §2, §7; OD.3,
 * O3.2, O3.3, OR.1). A made-up member against ib-mock; the password in these tests is a made-up string and
 * no request goes anywhere but the mocks (`test` is ib-mock's: it fails on any stray host).
 */
const subs = (): IbMockSub[] => [
  { id: 9000, artist: "Fox_Painter" },
  { id: 9001, artist: "Fox_Painter" },
  { id: 8000, artist: "Shy_Artist", blocked: "guest" },
  { id: 8001, artist: "Shy_Artist", blocked: "guest" },
];
const KEPT = "e6ss:v1:ib-creds";

async function setup(page: Page, on = true) {
  await mockE621(page);
  const mock = await mockInkbunny(page, subs());
  if (on) await ibOn(page);
  return mock;
}

/** Every request the page makes, with where the made-up password could be: its URL and its body. */
function watchPassword(page: Page) {
  const seen: { url: string; method: string; body: string }[] = [];
  page.on("request", (r) => void seen.push({ url: r.url(), method: r.method(), body: r.postData() ?? "" }));
  return {
    seen,
    inUrls: () => seen.filter((r) => r.url.includes(IB_TEST_PASSWORD) || r.url.includes(encodeURIComponent(IB_TEST_PASSWORD))),
    inBodies: () => seen.filter((r) => r.body.includes(IB_TEST_PASSWORD)).map((r) => `${r.method} ${new URL(r.url).pathname}`),
  };
}

async function openSheet(page: Page) {
  await page.goto("/settings/account");
  await page.getByTestId("account-ib-signin").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  await page.waitForTimeout(350); // the sheet's rise
}
async function fill(page: Page, user = IB_TEST_USER, password = IB_TEST_PASSWORD) {
  await page.getByTestId("ib-sign-in-username").fill(user);
  await page.getByTestId("ib-sign-in-password").fill(password);
}

test("on a computer, Settings shows Sources among its groups, between Content and Slideshow (UX §1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, false);
  await page.goto("/settings");
  await expect(page.getByTestId("settings-all")).toBeVisible();
  const heads = await page.locator(".settings-section-title").allTextContents();
  expect(heads.slice(0, 4)).toEqual(["Account", "Content", "Sources", "Slideshow"]);
  await expect(page.getByTestId("sources-ib-switch")).toBeVisible();
});

test("on a phone, Settings has a Sources row, and its page is where Inkbunny turns on and signs in (UX §1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, false);
  await page.goto("/settings");
  const row = page.getByRole("link", { name: /Sources/ });
  await expect(row).toContainText("e621");
  await row.click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  await expect(page.getByTestId("sources-e6")).toContainText("Always on");
  // Inkbunny is off: no sign-in row at all
  await expect(page.getByTestId("sources-ib-account")).toHaveCount(0);
  await page.getByTestId("sources-ib-switch").check();
  await expect(page.getByTestId("sources-ib-switch")).toBeChecked();
  // the sign-in is on Account (owner, 2026-12-01): Sources has one row that says who and goes there
  await expect(page.getByTestId("sources-ib-account")).toContainText("Inkbunny sign-in");
  await expect(page.getByTestId("sources-ib-account")).toContainText("Not signed in");
  await page.getByTestId("sources-ib-account").click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
});

test("signing in: the sheet, both sessions, the one toast, the account row (UX §2; OD.3)", async ({ page }) => {
  const mock = await setup(page);
  const pw = watchPassword(page);
  await openSheet(page);
  // Inkbunny's own colours and the site in the title, wherever it opens
  await expect(page.getByTestId("sheet-ib-sign-in")).toHaveAttribute("data-site", "ib");
  await expect(page.getByRole("dialog", { name: "Sign in to Inkbunny" })).toBeVisible();
  await expect(page.getByTestId("ib-sign-in-password")).toHaveAttribute("type", "password");
  await expect(page.getByTestId("ib-sign-in-settings")).toHaveAttribute("href", "https://inkbunny.net/account.php");
  await expect(page.getByTestId("ib-sign-in-remember")).toBeChecked();
  await expect(page.getByTestId("sheet-ib-sign-in")).toContainText(/goes to Inkbunny through this app.s server, once, and isn.t kept/);
  await expect(page.getByTestId("ib-sign-in-submit")).toBeDisabled();

  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toHaveCount(0);
  await expect(page.getByText(`Signed in to Inkbunny as ${IB_TEST_USER}`)).toBeVisible();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  await expect(page.getByTestId("account-ib")).toContainText("Inkbunny");

  // the API sign-in, then the website's, each with the name and password once, in a POST body
  expect(mock.calls.filter((c) => c.script === "login").map((c) => c.fields)).toEqual([{ username: IB_TEST_USER, password: IB_TEST_PASSWORD }]);
  expect(mock.webCalls).toEqual([{ path: "login", fields: { username: IB_TEST_USER, password: IB_TEST_PASSWORD } }]);
  expect(pw.inUrls()).toEqual([]);
  expect(pw.inBodies().sort()).toEqual(["POST /ib/api/login.php", "POST /ib/web/login"]);
  // Remember is on: the name, sid and sealed session are kept; the password isn't anywhere in storage
  const kept = await page.evaluate((k) => localStorage.getItem(k), KEPT);
  expect(JSON.parse(kept!)).toEqual({ username: IB_TEST_USER, sid: memberSid(1), session: "sealed-session-1", userId: "4242" });
  const everything = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(everything).not.toContain(IB_TEST_PASSWORD);
  expect(pw.seen.every((r) => !r.url.includes("password"))).toBe(true);
});

test("a kept sign-in is still there after a reload; without Remember, a reload signs you out (UX §2)", async ({ page }) => {
  await setup(page);
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  await page.reload();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);

  // another: Remember off
  await page.evaluate((k) => localStorage.removeItem(k), KEPT);
  await page.reload();
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
  await page.getByTestId("account-ib-signin").click();
  await page.waitForTimeout(350);
  await fill(page);
  await page.getByTestId("ib-sign-in-remember").uncheck();
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
  await page.reload();
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
  await expect(page.getByTestId("account-ib-name")).toHaveCount(0);
});

test("Inkbunny didn't accept it: the three causes by name, the password cleared, nothing kept, the website never asked (O3.3)", async ({ page }) => {
  const mock = await setup(page);
  await openSheet(page);
  await fill(page, IB_TEST_USER, "wrong-password");
  await page.getByTestId("ib-sign-in-submit").click();
  const err = page.getByTestId("ib-sign-in-error");
  await expect(err).toContainText("Check the password");
  await expect(err).toContainText("Enable API Access");
  await expect(err).toContainText("Allowed IP Range");
  await expect(page.getByTestId("ib-sign-in-password")).toHaveValue("");
  await expect(page.getByTestId("ib-sign-in-username")).toHaveValue(IB_TEST_USER);
  expect(mock.webCalls).toEqual([]);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
  // the guest isn't a member
  await page.getByTestId("ib-sign-in-username").fill("guest");
  await page.getByTestId("ib-sign-in-password").fill("x");
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(err).toContainText("Check the username and password");
  expect(mock.calls.filter((c) => c.script === "login").map((c) => c.fields.username)).toEqual([IB_TEST_USER]);
});

test("unreachable and busy keep what you typed and offer Try again", async ({ page }) => {
  const mock = await setup(page);
  await openSheet(page);
  await fill(page);
  // an Inkbunny error other than "not accepted" says its code, so a live failure can be told apart (before
  // busy, whose back-off would hold the next try)
  mock.override = (s) => (s === "login" ? { status: 200, body: { error_code: 9, error_message: "x" } } : null);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("ib-sign-in-error")).toHaveText("Something went wrong (Inkbunny error 9). Try again.");
  await expect(page.getByTestId("ib-sign-in-password")).toHaveValue(IB_TEST_PASSWORD);
  mock.override = (s) => (s === "login" ? { status: 502, body: { result: "upstream" } } : null);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("ib-sign-in-error")).toHaveText("Can't reach Inkbunny right now.");
  await expect(page.getByTestId("ib-sign-in-password")).toHaveValue(IB_TEST_PASSWORD);
  await expect(page.getByTestId("ib-sign-in-submit")).toHaveText("Try again");
  mock.override = (s) => (s === "login" ? { status: 429, body: { result: "busy" } } : null);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("ib-sign-in-error")).toHaveText("Inkbunny asked us to slow down. Try again in a minute.");
  await expect(page.getByTestId("ib-sign-in-password")).toHaveValue(IB_TEST_PASSWORD);
  expect(mock.webCalls).toEqual([]);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
});

test("the website busy after the API said yes: no half sign-in, the API session just made is ended", async ({ page }) => {
  const mock = await setup(page);
  mock.web = "busy";
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("ib-sign-in-error")).toHaveText("Inkbunny asked us to slow down. Try again in a minute.");
  await expect.poll(() => mock.calls.filter((c) => c.script === "logout").map((c) => c.fields.sid)).toEqual([memberSid(1)]);
  expect(mock.live.size).toBe(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
});

test("the website's refusal: signed in for reading, one toast, and the heart's way out is Sources (UX §2, §9)", async ({ page }) => {
  const mock = await setup(page);
  mock.web = "robot";
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByText("Signed in. Inkbunny asked for a robot check, which this app doesn't get past, so hearts open Inkbunny until you sign in again.")).toBeVisible();
  await expect(page.getByTestId("account-ib")).toContainText("Reading only");
  const kept = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEPT))!);
  expect(kept).toMatchObject({ username: IB_TEST_USER, session: null });
  // it lasts: a reload is still Reading only, and the row under it signs in again
  await page.reload();
  await expect(page.getByTestId("account-ib")).toContainText("Reading only");
  mock.web = "ok";
  await page.getByTestId("account-ib-reading").click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId("ib-sign-in-username")).toHaveValue(IB_TEST_USER);
  await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib")).not.toContainText("Reading only");
  await expect(page.getByTestId("account-ib-reading")).toHaveCount(0);
  // the sign-in it replaced is ended on Inkbunny
  await expect.poll(() => mock.calls.filter((c) => c.script === "logout").map((c) => c.fields.sid)).toEqual([memberSid(1)]);
});

test("the sheet can't be dismissed while it signs in, and says so when Inkbunny is slow (UX §2)", async ({ page }) => {
  const mock = await setup(page);
  mock.loginDelay = 6500;
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("ib-sign-in-submit")).toHaveText("Signing in…");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  await expect(page.getByTestId("sheet-close")).toBeDisabled();
  await expect(page.getByTestId("ib-sign-in-slow")).toHaveText("Inkbunny can take a little while to sign in.", { timeout: 6000 });
  await expect(page.getByTestId("sheet-ib-sign-in")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
});

test("signing out asks first, forgets at once, and ends both sessions on Inkbunny (UX §1; O7)", async ({ page }) => {
  const mock = await setup(page);
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);

  await page.getByTestId("account-ib-signout").click();
  // e621 is signed out here, so there is nothing that "stays"
  await expect(page.getByRole("dialog", { name: "Sign out of Inkbunny?" })).toContainText("You can sign in again at any time.");
  await page.getByTestId("sheet-close").click();
  await expect(page.getByTestId("sheet-sign-out-ib")).toHaveCount(0);
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  expect(mock.calls.filter((c) => c.script === "logout")).toEqual([]);

  await page.getByTestId("account-ib-signout").click();
  await page.getByTestId("sign-out-confirm-ib").click();
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
  await expect.poll(() => mock.webCalls.filter((c) => c.path === "logout").map((c) => c.fields)).toEqual([{ session: "sealed-session-1" }]);
  await expect.poll(() => mock.calls.filter((c) => c.script === "logout").map((c) => c.fields)).toEqual([{ sid: memberSid(1) }]);
  expect(mock.live.size).toBe(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
  // the question is about that sign-in: the next one doesn't open on it
  await page.getByTestId("account-ib-signin").click();
  await page.waitForTimeout(350);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  await expect(page.getByTestId("sheet-sign-out-ib")).toHaveCount(0);
});

test("Inkbunny off but still signed in: the account row stays, and Sign out loads the chunk it needs (UX §1)", async ({ page }) => {
  const mock = await setup(page, false);
  await page.addInitScript(
    ([k, v]) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem(k, v);
        sessionStorage.setItem("seeded", "1");
      }
    },
    [KEPT, JSON.stringify({ username: IB_TEST_USER, sid: "member-sid-9", session: "sealed-session-1", userId: "4242" })] as const,
  );
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-foot")).toBeVisible();
  await expect(page.getByText(/Turning Inkbunny off doesn.t sign you out\./)).toBeVisible();
  await expect(page.getByTestId("sources-ib-switch")).not.toBeChecked();
  await expect(page.getByTestId("sources-ib-account")).toContainText(IB_TEST_USER); // still signed in: the way to Account stays
  await page.goto("/settings/account");
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  await expect(page.getByTestId("account-ib-line")).toHaveText("Inkbunny is off \u00b7 still signed in");
  await page.getByTestId("account-ib-signout").click();
  await page.getByTestId("sign-out-confirm-ib").click();
  // Inkbunny is off, so with the sign-in gone there is no account group at all
  await expect(page.getByTestId("account-ib")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
  await expect.poll(() => mock.calls.filter((c) => c.script === "logout").length).toBe(1);
  expect(mock.webCalls.map((c) => c.path)).toEqual(["logout"]);
});

test("a session that dies: 'Inkbunny signed you out' once, with the way back in (O3.2)", async ({ page }) => {
  const mock = await setup(page);
  await openSheet(page);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  // Inkbunny drops the session; the next thing the app asks finds out
  mock.live.clear();
  await page.goto("/ib-artist/Fox_Painter");
  await expect(page.getByText("Inkbunny signed you out")).toHaveCount(1);
  await page.getByRole("button", { name: "Sign in again" }).click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), KEPT)).toBeNull();
  // signed out: the page reads as the guest from here (Sources offers Sign in)
  await page.keyboard.press("Escape");
  await page.goto("/settings/account");
  await expect(page.getByTestId("account-ib-signin")).toBeVisible();
});

test("the compact Sign in on a guest-blocked post and artist opens the sheet; signed in, the post shows (UX §11)", async ({ page }) => {
  await setup(page);
  await page.goto("/ib-post/8000");
  await expect(page.getByTestId("post-gate")).toContainText("Sign in to Inkbunny to see this post");
  await page.getByTestId("post-gate-ib-sign-in").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
  await page.waitForTimeout(350);
  await fill(page);
  await page.getByTestId("ib-sign-in-submit").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toHaveCount(0);
  // the member is asked as the member: the post is theirs to see
  await expect(page.getByTestId("post-gate")).toHaveCount(0);
  await expect(page.getByTestId("post-card")).toBeVisible();

  // the artist page that hides everything from guests offers it too, and not once you're signed in
  await page.evaluate((k) => localStorage.removeItem(k), KEPT);
  await page.goto("/ib-artist/Shy_Artist");
  await expect(page.getByTestId("ib-artist-guests")).toBeVisible();
  await page.getByTestId("ib-artist-sign-in").click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
});

test("the sheet opens over an e621 screen in Inkbunny's colours and leaves e621's own sheet alone (UX §14)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page);
  await page.goto("/settings/account");
  await page.getByTestId("account-ib-signin").click();
  const sheet = page.getByTestId("sheet-ib-sign-in");
  await expect(sheet).toHaveAttribute("data-site", "ib");
  await page.waitForTimeout(350);
  const ib = await sheet.locator(".sheet").evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.keyboard.press("Escape");
  await page.goto("/settings/account");
  await page.getByTestId("account-sign-in").click();
  const e6 = page.getByTestId("sheet-sign-in");
  await expect(e6).toHaveAttribute("data-site", "e6");
  await page.waitForTimeout(350);
  const e6Colour = await e6.locator(".sheet").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(ib).not.toBe(e6Colour);
});

test("Inkbunny never turned on: the Sources page loads no Inkbunny code, and a build's sign-in isn't asked of /ib (OR.1)", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, false);
  const withMarker: string[] = [];
  const ib: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/ib/")) ib.push(r.url());
  });
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script") return;
    if ((await r.text().catch(() => "")).includes("ib-chunk-v1")) withMarker.push(r.url());
  });
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-ib-switch")).toBeVisible();
  await page.waitForTimeout(4500);
  await page.waitForLoadState("networkidle");
  expect(withMarker).toEqual([]);
  expect(ib).toEqual([]);
});

// Screenshots for the UX and design review rounds (docs/inkbunny/GOAL.md §4). Not a test: only with E6_SHOTS=<folder>.
for (const [tag, viewport] of [
  ["375", { width: 375, height: 812 }],
  ["1280", { width: 1280, height: 800 }],
] as const) {
  test(`screenshots at ${tag}`, async ({ page, hosts }) => {
    test.skip(!process.env.E6_SHOTS, "set E6_SHOTS to a folder to take the screenshots");
    hosts.allowE621();
    const out = process.env.E6_SHOTS!;
    await page.setViewportSize(viewport);
    const mock = await setup(page);
    const shot = (name: string) => page.screenshot({ path: `${out}/${tag}-${name}.png` });
    await page.goto("/settings/account");
    await expect(page.getByTestId("account-ib-signin")).toBeVisible();
    await shot("sources-signed-out");
    await page.getByTestId("account-ib-signin").click();
    await page.waitForTimeout(450);
    await shot("sheet");
    await fill(page, IB_TEST_USER, "wrong-password");
    await page.getByTestId("ib-sign-in-submit").click();
    await expect(page.getByTestId("ib-sign-in-error")).toBeVisible();
    await shot("sheet-denied");
    await fill(page);
    mock.web = "robot";
    await page.getByTestId("ib-sign-in-submit").click();
    await expect(page.getByTestId("account-ib-reading")).toBeVisible();
    await page.waitForTimeout(300);
    await shot("sources-reading-only");
    await page.getByTestId("account-ib-signout").click();
    await shot("sources-sign-out-question");
  });
}
