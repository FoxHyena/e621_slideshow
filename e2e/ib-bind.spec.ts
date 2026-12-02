import type { Page } from "@playwright/test";
import { expect, ibSignedIn, mockInkbunny, test } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * A link that opens the show over a feed (`/favorites?play=…`) on Inkbunny: the show is its own chunk and the screen under it
 * is in the Inkbunny core, and they come in either order. When the show came first it found no feed and said "1 / 0" for good:
 * the screen bound its feed afterwards and nothing told the show (found by e2e at 4 workers, a cold load failing about half the time).
 * Here the order is forced: the Inkbunny core is held back until the show is up.
 */
const MARKER = "ib-chunk-v1";

/** Hold back every script that carries the Inkbunny core's marker until `release()`, so the screen under the show binds its feed late. */
async function holdIbCore(page: Page): Promise<{ release: () => void; held: () => number }> {
  let held = 0;
  let release = () => {};
  const released = new Promise<void>((r) => (release = r));
  await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, async (route) => {
    try {
      // (a busy dev server now and then drops a connection: ask again)
      let res = await route.fetch().catch(() => null);
      for (let n = 0; !res && n < 4; n++) res = await route.fetch().catch(() => null);
      if (!res) return await route.continue();
      const body = await res.text();
      if (body.includes(MARKER)) {
        held++;
        await released;
      }
      await route.fulfill({ response: res, body });
    } catch {
      // the page went away while a script was held
    }
  });
  return { release, held: () => held };
}

test("a cold /favorites?play= on Inkbunny: the show opened before the screen bound its feed still gets it", async ({ page, hosts }) => {
  hosts.allowE621();
  await mockE621(page);
  const mock = await mockInkbunny(page, [{ id: 9002 }, { id: 9001 }, { id: 9000 }]);
  mock.favorites["4242"] = [9002, 9001, 9000];
  await ibSignedIn(page, mock);
  const { release, held } = await holdIbCore(page);
  void page.goto("/favorites?play=ib9001.0").catch(() => {});
  // the show is up with no feed under it yet; only then does the screen come
  await expect(page.getByTestId("player")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("counter")).toHaveText("1 / 0");
  // the order this test is about only exists if the core was really held (a change in how the chunks are cut would void it)
  expect(held(), "no script carrying the Inkbunny core marker was held: the test no longer forces the order").toBeGreaterThan(0);
  release();
  await expect(page.getByTestId("counter")).toHaveText(/^\d+ \/ 3/, { timeout: 15_000 });
  await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(-(9001 * 10_000)));
});
