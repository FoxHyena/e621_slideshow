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
    // the hour's limit says when: whole minutes, rounded up, and "under a minute" for the last one
    const at = 1_000_000_000_000;
    expect(ibStateWords("cap", at + 12 * 60_000, at).text).toBe("More in 12 min.");
    expect(ibStateWords("cap", at + 12 * 60_000 - 1, at).text).toBe("More in 12 min.");
    expect(ibStateWords("cap", at + 61_000, at).text).toBe("More in 2 min.");
    expect(ibStateWords("cap", at + 60_001, at).text).toBe("More in 2 min.");
    expect(ibStateWords("cap", at + 60_000, at).text).toBe("More in under a minute.");
    expect(ibStateWords("cap", at + 1, at).text).toBe("More in under a minute.");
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

  it("the hour's limit counts in minutes on the panel (it lifts by itself)", async () => {
    const { SitePanel } = await import("@/components/StatePanels");
    const html = renderToStaticMarkup(createElement(SitePanel, { cause: "cap", waitMs: 30_000, until: Date.now() + 7 * 60_000 - 5000, onNow: () => {}, onRetry: () => {}, row: false }));
    expect(html).toContain("You&#x27;ve seen a lot from Inkbunny this hour");
    expect(html).toMatch(/More in [67] min\./);
    expect(html).not.toContain("<button");
  });

  it("the minutes are redrawn once a minute: at the edge of the minute shown, and at the end of the wait", async () => {
    const { nextCapRedraw, capMore } = await import("@/components/StatePanels");
    const at = 1_000_000_000_000;
    // 42 min 30 s left shows 43; the shown minute ends 30 s from now, where it reads 42
    expect(nextCapRedraw(at + 42.5 * 60_000, at)).toBe(30_000);
    expect(capMore(at + 42.5 * 60_000 - 30_000, at)).toBe("More in 42 min.");
    // exactly on a minute: the next change is a whole minute away
    expect(nextCapRedraw(at + 5 * 60_000, at)).toBe(60_000);
    // 90 s left shows 2; at 60 s it says under a minute; then nothing changes until zero
    expect(nextCapRedraw(at + 90_000, at)).toBe(30_000);
    expect(nextCapRedraw(at + 40_000, at)).toBe(40_000);
    // no wait, or a wait over: nothing to redraw
    expect(nextCapRedraw(null, at)).toBeNull();
    expect(nextCapRedraw(at, at)).toBeNull();
  });

  it("the hour's limit at the foot of the posts shown is the end-of-feed block with a clock, no button; the minutes are in it", async () => {
    const cap = (await panel("cap", true)).replaceAll("&#x27;", "'");
    expect(cap).toContain("feed-limit");
    expect(cap).toContain('data-testid="ib-state-cap"');
    expect(cap.replace(/<[^>]+>/g, "")).toBe("You've seen a lot from Inkbunny this hourMore soon.");
    expect(cap).not.toContain("<button");
    expect(cap).not.toContain("feed-more-row");
  });

  it("the same words as a row under the posts shown for the others", async () => {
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
