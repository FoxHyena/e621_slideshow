import { expect, test, type Page } from "@playwright/test";
import { ibOn, mockInkbunny } from "./ib-mock";
import { mockE621 } from "./mock";

/**
 * OR.1 (docs/inkbunny/GOAL.md §2, ENGINEERING §3): with Inkbunny off, neither the cold load nor the
 * idle prefetch fetches the Inkbunny core (its scripts carry the marker "ib-chunk-v1"), and nothing is
 * asked of /ib. With it on, the idle prefetch brings the core.
 */
const MARKER = "ib-chunk-v1";

async function scriptsWithMarker(page: Page): Promise<{ withMarker: string[]; ib: string[] }> {
  const withMarker: string[] = [];
  const ib: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/ib/")) ib.push(r.url());
  });
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script") return;
    const body = await r.text().catch(() => "");
    if (body.includes(MARKER)) withMarker.push(r.url());
  });
  return { withMarker, ib };
}

test("Inkbunny off: no Inkbunny chunk on a cold load or the idle prefetch, nothing asked of /ib (OR.1)", async ({ page }) => {
  await mockE621(page);
  const seen = await scriptsWithMarker(page);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  // the idle prefetch runs within 3 s of boot (lazy.ts)
  await page.waitForTimeout(4500);
  await page.waitForLoadState("networkidle");
  expect(seen.withMarker).toEqual([]);
  expect(seen.ib).toEqual([]);
});

test("Inkbunny on: the idle prefetch brings the core, and still nothing is asked of /ib until a screen needs it", async ({ page }) => {
  await mockE621(page);
  const mock = await mockInkbunny(page);
  await ibOn(page);
  const seen = await scriptsWithMarker(page);
  await page.goto("/following");
  await expect(page.getByTestId("post-card").first()).toBeVisible();
  await expect.poll(() => seen.withMarker.length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(mock.calls).toEqual([]);
});
