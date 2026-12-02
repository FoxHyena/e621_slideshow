import type { Page } from "@playwright/test";
import { expect, IB_TEST_USER, ibOn, ibSignedIn, mockInkbunny, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * Both sign-ins on Settings › Account (owner, 2026-12-01: "A. One list", "yes lock a"; DESIGN.md "Account holds both
 * sign-ins", INKBUNNY-SWITCH §8c). A made-up member and a made-up e621 account against the mocks; no request goes
 * anywhere else.
 */
const KEY = "e6ss:v1:creds";

async function setup(page: Page, o: { e6?: boolean; ib?: "member" | "reading" | "guest" | "off" | "off-in" } = {}) {
  const e6 = await mockE621(page);
  e6.subscriptions = ["a", "b", "c"];
  const mock = await mockInkbunny(page);
  if (o.e6) await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ username: "tester", apiKey: "goodkey" })), KEY);
  if (o.ib === "member") await ibSignedIn(page, mock);
  else if (o.ib === "reading") await ibSignedIn(page, mock, IB_TEST_USER, null);
  else if (o.ib === "guest") await ibOn(page);
  else if (o.ib === "off-in") {
    await ibSignedIn(page, mock);
    await page.addInitScript(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: false })));
  }
  return mock;
}
const kept = (page: Page, k: string) => page.evaluate((x) => localStorage.getItem(x), k);

test("both signed in: one row for each site with its mark, name and line, then Your favorites, then e621's own rows", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "member" });
  await page.goto("/settings/account");
  const e6 = page.getByTestId("account-e6");
  const ib = page.getByTestId("account-ib");
  await expect(e6.getByTestId("account-name")).toHaveText("tester");
  await expect(e6).toContainText("e621 · 3 follows");
  await expect(ib.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  await expect(ib.getByTestId("account-ib-line")).toHaveText("Inkbunny");
  // each row has its side's mark, 20, in the 32 well; 60 tall; e621 first
  for (const r of [e6, ib]) {
    await expect(r.locator(".row-well .sitemark")).toHaveCount(1);
    const m = await r.locator(".sitemark").boundingBox();
    expect(Math.round(m!.width)).toBe(20);
    const well = await r.locator(".row-well").boundingBox();
    expect(Math.round(well!.width)).toBe(32);
    expect(Math.round((await r.boundingBox())!.height)).toBeGreaterThanOrEqual(60);
  }
  const [a, b] = await Promise.all([e6.boundingBox(), ib.boundingBox()]);
  expect(a!.y).toBeLessThan(b!.y);
  await expect(page.getByTestId("account-favorites-line")).toHaveText("On e621 and Inkbunny");
  // e621's own rows say whose they are
  await expect(page.getByTestId("share-sign-in").locator("xpath=ancestor::*[contains(@class,'list-row')][1]")).toContainText("Sign-in links");
  await expect(page.getByText("Links can sign in to e621 as you")).toBeVisible();
  await expect(page.getByTestId("share-sign-in-warning")).toContainText("Anyone with such a link");
  await expect(page.getByTestId("account-key")).toContainText("e621 API key");
  await expect(page.getByTestId("account-key")).toContainText("Saved on this device");
  // no wide Sign out at the page's foot
  await expect(page.locator(".settings-wide")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sign out/ })).toHaveCount(2);
});

test("Inkbunny's sign-out asks in the titled sheet; Close keeps it, Sign out signs out Inkbunny only", async ({ page, hosts }) => {
  hosts.allowE621();
  const mock = await setup(page, { e6: true, ib: "member" });
  await page.goto("/settings/account");
  await page.getByTestId("account-ib-signout").click();
  const sheet = page.getByTestId("sheet-sign-out-ib");
  await expect(page.getByRole("dialog", { name: "Sign out of Inkbunny?" })).toBeVisible();
  await expect(sheet).toContainText("Your e621 sign-in stays.");
  await expect(page.getByTestId("sign-out-confirm-ib")).toHaveClass(/sheet-wide/);
  await page.getByTestId("sheet-close").click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  expect(mock.calls.filter((c) => c.script === "logout")).toEqual([]);
  // asked again, and meant
  await page.getByTestId("account-ib-signout").click();
  await page.getByTestId("sign-out-confirm-ib").click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("account-ib-out")).toContainText("Sign in to Inkbunny");
  await expect(page.getByTestId("account-name")).toHaveText("tester");
  expect(await kept(page, KEY)).not.toBeNull();
  expect(await kept(page, "e6ss:v1:ib-creds")).toBeNull();
  await expect.poll(() => mock.calls.filter((c) => c.script === "logout").length).toBe(1);
});

test("e621's sign-out asks the same way; Close keeps it, Sign out signs out e621 only", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "member" });
  await page.goto("/settings/account");
  await page.getByTestId("sign-out").click();
  await expect(page.getByRole("dialog", { name: "Sign out of e621?" })).toBeVisible();
  await expect(page.getByTestId("sheet-sign-out-e6")).toContainText("Your Inkbunny sign-in stays.");
  await page.getByTestId("sheet-close").click();
  await expect(page.getByTestId("sheet-sign-out-e6")).toHaveCount(0);
  await expect(page.getByTestId("account-name")).toHaveText("tester");
  expect(await kept(page, KEY)).not.toBeNull();
  await page.getByTestId("sign-out").click();
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect(page.getByTestId("account-e6-out")).toContainText("Sign in to e621");
  await expect(page.getByTestId("account-e6-out")).toContainText("Favorites, Following and For You");
  expect(await kept(page, KEY)).toBeNull();
  await expect(page.getByTestId("account-ib-name")).toHaveText(IB_TEST_USER);
  // e621's own rows are for an e621 sign-in only
  await expect(page.getByTestId("share-sign-in")).toHaveCount(0);
  await expect(page.getByTestId("account-key")).toHaveCount(0);
});

test("with the other site signed out, the sheet says you can sign in again at any time", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "guest" });
  await page.goto("/settings/account");
  await page.getByTestId("sign-out").click();
  await expect(page.getByTestId("sheet-sign-out-e6")).toContainText("You can sign in again at any time.");
});

test("a signed-out site is a row with its mark and a small Sign in that is not gold", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { ib: "guest" });
  await page.goto("/settings/account");
  const e6 = page.getByTestId("account-e6-out");
  const ib = page.getByTestId("account-ib-out");
  await expect(e6).toContainText("Sign in to e621");
  await expect(e6).toContainText("Favorites, Following and For You");
  await expect(ib).toContainText("Sign in to Inkbunny");
  await expect(ib).toContainText("Inbox, favorites and hearts");
  for (const r of [e6, ib]) {
    await expect(r.locator(".sitemark")).toHaveCount(1);
    await expect(r.getByRole("button", { name: "Sign in" })).toHaveClass(/btn-tonal/);
    await expect(r.getByRole("button", { name: "Sign in" })).not.toHaveClass(/btn-gold/);
  }
  await expect(page.getByTestId("account-favorites")).toHaveCount(0);
  await ib.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
});

test("Inkbunny off and signed out: no Inkbunny row; both signed out too, today's block with the gold sign-in", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true });
  await page.goto("/settings/account");
  await expect(page.getByTestId("account-e6")).toBeVisible();
  await expect(page.getByTestId("account-ib")).toHaveCount(0);
  await expect(page.getByTestId("account-ib-out")).toHaveCount(0);
  await page.getByTestId("sign-out").click();
  await expect(page.getByTestId("sheet-sign-out-e6")).toContainText("You can sign in again at any time.");
  await page.getByTestId("sign-out-confirm-e6").click();
  await expect(page.getByTestId("account-signed-out")).toContainText("Not signed in");
  await expect(page.getByTestId("account-sign-in")).toHaveClass(/btn-gold/);
});

test("Inkbunny off but still signed in: the row stays, 'Inkbunny is off · still signed in', and can be signed out", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "off-in" });
  await page.goto("/settings/account");
  await expect(page.getByTestId("account-ib-line")).toHaveText("Inkbunny is off · still signed in");
  await page.getByTestId("account-ib-signout").click();
  await page.getByTestId("sign-out-confirm-ib").click();
  await expect(page.getByTestId("account-ib")).toHaveCount(0);
  await expect(page.getByTestId("account-ib-out")).toHaveCount(0);
});

test("Reading only: 'Inkbunny · Reading only', and a row to sign in again", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "reading" });
  await page.goto("/settings/account");
  await expect(page.getByTestId("account-ib-line")).toHaveText("Inkbunny · Reading only");
  const again = page.getByTestId("account-ib-reading");
  await expect(again).toContainText("Sign in to Inkbunny again");
  await expect(again).toContainText("Until then, hearts open Inkbunny");
  await again.click();
  await expect(page.getByTestId("sheet-ib-sign-in")).toBeVisible();
});

test("Sources keeps the switch and the sites' marks, and its 'Inkbunny sign-in' row opens Account", async ({ page, hosts }) => {
  hosts.allowE621();
  await setup(page, { e6: true, ib: "member" });
  await page.goto("/settings/sources");
  await expect(page.getByTestId("sources-e6").locator(".sitemark")).toHaveCount(1);
  await expect(page.getByTestId("sources-ib-switch").locator("xpath=ancestor::li[1]").locator(".sitemark")).toHaveCount(1);
  await expect(page.getByTestId("sources-e6")).toContainText("Always on");
  await expect(page.getByText("Inkbunny is a separate art site.")).toBeVisible();
  // no sign-in or sign-out here any more
  await expect(page.getByTestId("account-ib-signout")).toHaveCount(0);
  await expect(page.getByTestId("account-ib-signin")).toHaveCount(0);
  const row = page.getByTestId("sources-ib-account");
  await expect(row).toContainText("Inkbunny sign-in");
  await expect(row).toContainText(IB_TEST_USER);
  await expect(row).toContainText("Account");
  await row.click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByTestId("account-ib")).toBeVisible();
  // off: the row goes, the switch stays
  await page.goto("/settings/sources");
  await page.getByTestId("sources-ib-switch").uncheck();
  await expect(page.getByTestId("sources-ib-account")).toHaveCount(0);
});

test("Settings: the account row says both are signed in; the Sources row says whether Inkbunny is on", async ({ page, hosts }) => {
  hosts.allowE621();
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { e6: true, ib: "member" });
  await page.goto("/settings");
  await expect(page.getByTestId("settings-account-line")).toHaveText("Signed in to e621 and Inkbunny");
  await expect(page.getByTestId("settings-line-sources")).toHaveText("Inkbunny is on");
  // e621 alone
  await page.evaluate(() => localStorage.removeItem("e6ss:v1:ib-creds"));
  await page.reload();
  await expect(page.getByTestId("settings-account-line")).toContainText("Signed in to e621");
  await expect(page.getByTestId("settings-account-line")).not.toContainText("Inkbunny");
});
