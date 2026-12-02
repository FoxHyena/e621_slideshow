import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QueueCause } from "@/lib/slideshow/queue";

/**
 * What an Inkbunny feed says for each cause, and that e621's panels still say what they did (UX §12,
 * ENGINEERING §7: `cause` and `site` on the queue pick the words; "Try now" and the cap).
 */
const CAUSES: QueueCause[] = ["busy", "unreachable", "off", "cap", "bug", "signed-out"];

describe("the words by cause", () => {
  it("each cause has its own headline and way out (UX §12)", async () => {
    const { ibStateWords } = await import("@/components/StatePanels");
    expect(ibStateWords("busy")).toMatchObject({ head: "Inkbunny asked us to slow down", text: null, action: "now" });
    expect(ibStateWords("unreachable")).toMatchObject({ head: "Couldn't reach Inkbunny", action: "again" });
    // UX §12: just the headline, no button
    expect(ibStateWords("off")).toMatchObject({ head: "Inkbunny isn't available right now", text: "", action: null });
    expect(ibStateWords("cap")).toMatchObject({ head: "You've seen a lot from Inkbunny this hour", text: "More soon.", action: null });
    // the hour's limit says when: whole minutes, rounded up, 1 at the end
    const at = 1_000_000_000_000;
    expect(ibStateWords("cap", at + 12 * 60_000, at).text).toBe("More in 12 min.");
    expect(ibStateWords("cap", at + 12 * 60_000 - 1, at).text).toBe("More in 12 min.");
    expect(ibStateWords("cap", at + 61_000, at).text).toBe("More in 2 min.");
    expect(ibStateWords("cap", at + 1, at).text).toBe("More in 1 min.");
    // the time has come, and the screen has yet to ask again
    expect(ibStateWords("cap", at - 5000, at).text).toBe("More in a moment.");
    expect(ibStateWords("bug")).toMatchObject({ head: "Something went wrong", action: "again" });
    // a guest is never signed out; S2's own words come with sign-in
    expect(ibStateWords("signed-out").head).toBe("Something went wrong");
    for (const c of CAUSES) expect(ibStateWords(c).head, c).not.toMatch(/e621/);
  });

  const panel = async (cause: QueueCause, row = false) => {
    const { SitePanel } = await import("@/components/StatePanels");
    return renderToStaticMarkup(createElement(SitePanel, { cause, waitMs: 30_000, onNow: () => {}, onRetry: () => {}, row }));
  };

  it("busy counts down from 30 s with Try now", async () => {
    const html = await panel("busy");
    expect(html).toContain("Inkbunny asked us to slow down");
    expect(html).toContain("Trying again in 30 s.");
    expect(html).toMatch(/Try now/);
    expect(html).toContain('data-testid="ib-state-busy"');
    expect(html).not.toContain("e621");
  });

  it("unreachable and a bug have Try again; off and the cap have no button at all", async () => {
    expect(await panel("unreachable")).toMatch(/Try again/);
    expect(await panel("bug")).toMatch(/Try again/);
    for (const c of ["off", "cap"] as const) expect(await panel(c), c).not.toContain("<button");
  });

  it("an extra way out sits in the panel's own actions, 4 under the main one, or alone where there's none; the unreachable sentence doesn't claim the feed is fine", async () => {
    const { SitePanel } = await import("@/components/StatePanels");
    const withExtra = (cause: QueueCause) =>
      renderToStaticMarkup(createElement(SitePanel, { cause, waitMs: 30_000, onNow: () => {}, onRetry: () => {}, row: false, extra: createElement("a", { id: "out" }, "Out") }));
    const again = await withExtra("unreachable");
    expect(again).toMatch(/<div class="state-acts"><button[^>]*>.*Try again.*<\/button><a id="out">Out<\/a><\/div>/);
    expect(again).toContain("Inkbunny didn&#x27;t answer.");
    expect(again).not.toContain("Your feed is fine");
    expect(await withExtra("off")).toMatch(/<div class="state-acts"><a id="out">Out<\/a><\/div>/);
  });

  it("only busy ticks: its countdown runs to the lane's own end of pause", async () => {
    const { SitePanel } = await import("@/components/StatePanels");
    const at = (until: number) => renderToStaticMarkup(createElement(SitePanel, { cause: "busy", waitMs: 30_000, until, onNow: () => {}, onRetry: () => {}, row: false }));
    expect(at(Date.now() + 12_400)).toMatch(/Trying again in 1[23] s\./);
    expect(at(Date.now() + 200)).toContain("Trying again in 1 s.");
  });

  it("the hour's limit counts in minutes on the panel and on Both's row (it lifts by itself)", async () => {
    const { SitePanel } = await import("@/components/StatePanels");
    const { bothRowWords } = await import("@/screens/ib/BothRow");
    const html = renderToStaticMarkup(createElement(SitePanel, { cause: "cap", waitMs: 30_000, until: Date.now() + 7 * 60_000 - 5000, onNow: () => {}, onRetry: () => {}, row: false }));
    expect(html).toContain("You&#x27;ve seen a lot from Inkbunny this hour");
    expect(html).toMatch(/More in [67] min\./);
    expect(html).not.toContain("<button");
    const at = 1_000_000_000_000;
    expect(bothRowWords({ site: "ib", cause: "cap", message: "", resumeAt: at + 90_000 }, at)).toEqual({ text: "You've seen a lot from Inkbunny this hour. More in 2 min.", action: null });
  });

  it("the same words as a row under the posts shown; the cap's is the end of the feed", async () => {
    const cap = await panel("cap", true);
    expect(cap).toContain("You&#x27;ve seen a lot from Inkbunny this hour. More soon.");
    expect(cap).toContain("feed-more-row");
    expect(cap).not.toContain("<button");
    const busy = await panel("busy", true);
    expect(busy.replace(/<[^>]+>/g, "")).toContain("Inkbunny asked us to slow down. Trying again in 30 s.");
    expect(busy).toContain("Try now");
    expect((await panel("off", true)).replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'")).toBe("Inkbunny isn't available right now.");
  });
});

describe("e621's panels are exactly what they were", () => {
  it("the slow-down panel and row, and the error panel", async () => {
    const { SlowDownPanel, SlowDownRow, ErrorPanel } = await import("@/components/StatePanels");
    const slow = renderToStaticMarkup(createElement(SlowDownPanel, { waitMs: 5000, onNow: () => {} }));
    expect(slow).toContain('data-testid="state-slow"');
    expect(slow).toContain("e621 asked us to slow down");
    expect(slow).toContain("Trying again in 5 s.");
    const row = renderToStaticMarkup(createElement(SlowDownRow, { waitMs: 5000, onNow: () => {} }));
    expect(row).toContain('data-testid="feed-more-failed"');
    expect(row).toContain("e621 asked us to slow down.");
    const err = renderToStaticMarkup(createElement(ErrorPanel, { error: "HTTP 500", onRetry: () => {}, testId: "feed-error" }));
    expect(err).toContain("e621 didn&#x27;t answer");
    expect(err).toContain('data-testid="feed-error"');
  });
});

describe("Try now reaches Inkbunny's lane, not e621's (UX §12)", () => {
  it("the queue offers retryNow; e621's queues don't, so FeedView falls back to e621's own back-off", async () => {
    const { PostQueue } = await import("@/lib/slideshow/queue");
    expect((PostQueue.prototype as { retryNow?: unknown }).retryNow).toBeUndefined();
  });
});
