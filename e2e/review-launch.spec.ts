import { expect, test, type Page } from "@playwright/test";
import { mockE621, type MockPostSpec } from "./mock";

/**
 * Review of 22e0bdd ("A launch asks e621 for the posts first…"): regressions it brings, each shown
 * failing here and passing on its parent (c0e21c1).
 */

const signIn = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "e6ss:v1:creds",
      JSON.stringify({ username: "tester", apiKey: "goodkey" }),
    );
  });

function specs(): MockPostSpec[] {
  return Array.from({ length: 150 }, (_, i) => {
    const id = 1150 - i;
    return {
      id,
      artist: id <= 1149 && id >= 1143 ? "otter_artist" : "fox_artist",
    };
  });
}

async function followingSignedIn(page: Page) {
  const mock = await mockE621(page, specs());
  mock.subscriptions = ["fox_artist", "otter_artist"];
  mock.lastSeen = 1140;
  await signIn(page);
  return mock;
}

const status = (page: Page) => page.getByTestId("following-status");

/** Like e621: a key it refuses is refused on every request, not only /users/me. */
async function refuseBadKeys(page: Page) {
  await page.route("https://e621.net/**", async (route) => {
    const req = route.request();
    const auth = req.headers()["authorization"];
    if (req.method() !== "OPTIONS" && auth) {
      const key = Buffer.from(auth.replace("Basic ", ""), "base64")
        .toString()
        .split(":")[1];
      if (key !== "goodkey")
        return route.fulfill({
          status: 401,
          headers: {
            "access-control-allow-origin": "*",
            "content-type": "application/json",
          },
          body: JSON.stringify({ success: false, message: "Invalid API key" }),
        });
    }
    return route.fallback();
  });
}

/** Every feed error panel the page ever shows, from its first moment. */
async function watchErrors(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __alerts: string[]; __shownMs: number };
    w.__alerts = [];
    w.__shownMs = 0;
    let since: number | null = null;
    new MutationObserver(() => {
      const els = document.querySelectorAll('[data-testid="feed-error"]');
      for (const el of els) {
        const t = el.textContent ?? "";
        if (!w.__alerts.includes(t)) w.__alerts.push(t);
      }
      if (els.length && since === null) since = performance.now();
      if (!els.length && since !== null) {
        w.__shownMs += performance.now() - since;
        since = null;
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

/** A later launch: the saved first posts and the marker are older than their 10 min / 12 h. */
async function age(page: Page) {
  await page.evaluate(() => {
    const age = (key: string, ms: number) => {
      const v = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...v, at: v.at - ms }));
    };
    age("e6ss:v1:feedHead:tester", 2 * 3600_000);
    age("e6ss:v1:marker:tester", 13 * 3600_000);
  });
}

test("a key e621 refuses, on a launch with no first posts kept: Following never shows e621's refusal", async ({
  page,
}) => {
  const mock = await followingSignedIn(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("10 new since your last visit");
  await expect(page.locator('[data-post-id="1150"]')).toBeVisible();
  await page.waitForTimeout(300);
  await age(page);
  // more than a day on: the saved first posts are gone; the key was revoked on e621 meanwhile
  await page.evaluate(() => {
    localStorage.removeItem("e6ss:v1:feedHead:tester");
    localStorage.setItem(
      "e6ss:v1:creds",
      JSON.stringify({ username: "tester", apiKey: "revoked" }),
    );
  });
  // e621 takes a while over the sign-in check (4.5 s in the commit's live check; 3 s here)
  mock.meDelay = 3000;
  await refuseBadKeys(page);
  await watchErrors(page);
  await page.reload();
  await expect(page.getByTestId("following-signed-out")).toBeVisible({
    timeout: 15_000,
  });
  const { alerts, ms } = await page.evaluate(() => {
    const w = window as unknown as { __alerts: string[]; __shownMs: number };
    return { alerts: w.__alerts, ms: Math.round(w.__shownMs) };
  });
  test.info().annotations.push({ type: "error panel shown (ms)", description: String(ms) });
  expect(alerts).toEqual([]);
});

for (const kept of [true, false])
  test(`a tag blacklisted on e621 since the last launch never shows on Following (${kept ? "first posts kept 2 h ago" : "no first posts kept"})`, async ({
    page,
  }) => {
    await followingSignedIn(page);
    await page.goto("/following");
    await expect(status(page)).toHaveText("10 new since your last visit");
    await expect(page.locator('[data-post-id="1149"]')).toBeVisible();
    await page.waitForTimeout(300);
    await age(page);
    if (!kept)
      await page.evaluate(() =>
        localStorage.removeItem("e6ss:v1:feedHead:tester"),
      );
    // on e621.net meanwhile: otter_artist goes on the account's blacklist
    await page.route("https://e621.net/users/me.json*", (route) =>
      route.fulfill({
        headers: {
          "access-control-allow-origin": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: 42,
          name: "tester",
          blacklisted_tags: "account_rule\nsecond_rule other\notter_artist",
          tag_query_limit: 40,
        }),
      }),
    );
    await page.addInitScript(() => {
      const w = window as unknown as { __otters: number[] };
      w.__otters = [];
      new MutationObserver(() => {
        for (const el of document.querySelectorAll("[data-post-id]")) {
          const id = Number(el.getAttribute("data-post-id"));
          if (id >= 1143 && id <= 1149 && !w.__otters.includes(id))
            w.__otters.push(id);
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      });
    });
    await page.reload();
    await expect(page.locator('[data-post-id="1150"]')).toBeVisible();
    await page.waitForTimeout(4000);
    await expect(page.locator('[data-post-id="1149"]')).toHaveCount(0);
    expect(
      await page.evaluate(
        () => (window as unknown as { __otters: number[] }).__otters,
      ),
    ).toEqual([]);
  });

test("a key e621 refuses, launched on a search: the results never show e621's refusal", async ({
  page,
}) => {
  await followingSignedIn(page);
  await page.goto("/following");
  await expect(status(page)).toHaveText("10 new since your last visit");
  await page.evaluate(() =>
    localStorage.setItem(
      "e6ss:v1:creds",
      JSON.stringify({ username: "tester", apiKey: "revoked" }),
    ),
  );
  await refuseBadKeys(page);
  await watchErrors(page);
  await page.goto("/search?tags=wolf");
  await expect(page.getByText(/e621 sign-in failed/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.locator("[data-post-id]").first()).toBeVisible();
  const { alerts, ms } = await page.evaluate(() => {
    const w = window as unknown as { __alerts: string[]; __shownMs: number };
    return { alerts: w.__alerts, ms: Math.round(w.__shownMs) };
  });
  test.info().annotations.push({ type: "error panel shown (ms)", description: String(ms) });
  expect(alerts).toEqual([]);
});
