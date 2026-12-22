import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it } from "vitest";
import config from "../../../next.config";

/** Opening /post/<number> in a browser runs no function and asks e621 nothing (audit 2026-12-21, slice 4); a chat app still gets its preview. */
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";

describe("a post link's page", async () => {
  const all = await config.rewrites!();
  const rule = !Array.isArray(all) ? all.beforeFiles!.find((r) => r.source === "/post/:id")! : null!;
  const ready = (headers: Record<string, string>) => !!matchHas({ headers } as never, {}, rule.has, rule.missing);

  it("is the page made at build time for a browser", () => {
    for (const ua of [CHROME, IPHONE]) expect(ready({ "user-agent": ua, "sec-fetch-dest": "document" })).toBe(true);
  });

  it("is made for the asker for a chat app, a crawler (one that drives a browser too), and anything else that isn't a browser", () => {
    expect(ready({ "user-agent": "curl/8.7.1" })).toBe(false);
    // each by its name alone, whatever headers it sends, in any case
    const bots = ["Discordbot/2.0", "TelegramBot (like TwitterBot)", "WhatsApp/2.23", "Bluesky Cardyb/1.1", "http.rb/5.1 (Mastodon/4.2)", "Synapse (bot; +https://matrix.org)", "Signal/7.0", "Embedly/0.2", "kakaotalk-scrap/1.0 facebookexternalhit/1.1", "SkypeUriPreview Preview/0.5"];
    for (const ua of [...bots, ...bots.map((b) => b.toLowerCase()), `${CHROME} (compatible; Applebot/0.1)`, `${IPHONE} facebookexternalhit/1.1 Facebot Twitterbot/1.0`, "Mozilla/5.0 (compatible; YandexBot/3.0)"])
      expect(ready({ "user-agent": ua, "sec-fetch-dest": "document" }), ua).toBe(false);
  });

  it("e621's files pass through for this site's own pages alone", () => {
    const media = !Array.isArray(all) ? all.afterFiles!.find((r) => r.source.startsWith("/media/"))! : null!;
    const passes = (site?: string) => !!matchHas({ headers: site ? { "sec-fetch-site": site } : {} } as never, {}, media.has, media.missing);
    expect(passes("same-origin")).toBe(true);
    for (const site of ["cross-site", "same-site", "none", undefined]) expect(passes(site), String(site)).toBe(false);
  });

  it("nothing resizes this site's pictures (/_next/image is off)", () => {
    expect(config.images?.unoptimized).toBe(true);
  });
});
