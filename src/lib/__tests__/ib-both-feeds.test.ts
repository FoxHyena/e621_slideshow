import { describe, expect, it } from "vitest";
import { bothFeedKey, timeKey, type BothEnv } from "@/lib/ib/bothFeeds";
import { ibFeedKey, searchFields } from "@/lib/ib/feeds";
import { chipSites, feedSite, sourcesMode } from "@/state/sources";

/** What Both's feeds are made of (S4a: PLAN P8's favorites key, UX §8, §16). */

const ratings = { s: true, q: true, e: false };
const env = (over: Partial<BothEnv> = {}): BothEnv => ({
  ratings,
  media: { image: true, gif: true, video: true },
  e6: { creds: { username: "tester", apiKey: "k" }, user: { name: "tester" } },
  ib: { user: "Some_One" },
  ...over,
});

describe("Both's feed key names everything that changes its posts", () => {
  it("the same accounts, ratings and media are one feed; Inkbunny's name is case-blind", () => {
    expect(bothFeedKey("favorites", env())).toBe(bothFeedKey("favorites", env({ ib: { user: "some_one" } })));
  });

  it("another account on either site, other ratings or media is another feed (and one starting `both:` is dropped on an Inkbunny sign-in change)", () => {
    const base = bothFeedKey("favorites", env());
    expect(base.startsWith("both:")).toBe(true);
    expect(bothFeedKey("favorites", env({ ib: { user: "someone_else" } }))).not.toBe(base);
    expect(bothFeedKey("favorites", env({ e6: { creds: { username: "other", apiKey: "k" }, user: { name: "other" } } }))).not.toBe(base);
    expect(bothFeedKey("favorites", env({ ratings: { s: true, q: true, e: true } }))).not.toBe(base);
    expect(bothFeedKey("favorites", env({ media: { image: true, gif: false, video: true } }))).not.toBe(base);
  });

  it("no credential is in the key", () => {
    expect(bothFeedKey("favorites", env())).not.toContain("apiKey");
    expect(bothFeedKey("favorites", env({ e6: { creds: { username: "tester", apiKey: "secret-key" }, user: { name: "tester" } } }))).not.toContain("secret-key");
  });
});

describe("favorites are listed by upload date in Both (PLAN P8)", () => {
  it("Inkbunny's favorites ask for create_datetime, not the order they were favorited; alone they still ask for fav_datetime", async () => {
    const call = async () => ({ results: [{ id: "77", value: "Some_One" }] }) as never;
    const both = await searchFields({ kind: "favs", name: "Some_One", uploaded: true }, call)({ lane: "user" });
    const alone = await searchFields({ kind: "favs", name: "Some_One" }, call)({ lane: "user" });
    expect(both).toMatchObject({ favs_user_id: "77", orderby: "create_datetime" });
    expect(alone).toMatchObject({ orderby: "fav_datetime" });
  });

  it("the uploaded order is its own Inkbunny feed key", () => {
    const e = { ratings, media: { image: true, gif: true, video: true }, user: "x" };
    expect(ibFeedKey({ kind: "favs", name: "x", uploaded: true }, e)).not.toBe(ibFeedKey({ kind: "favs", name: "x" }, e));
  });

  it("both sites' times compare as one string: e621's ISO with an offset, Inkbunny's with microseconds", () => {
    // 12:00 at -04:00 is 16:00 UTC; Inkbunny's 15:59:59.9 is earlier, its 16:00:00.000001 is later
    const e6 = timeKey("2026-11-29T12:00:00.000-04:00");
    expect(timeKey("2026-11-29 15:59:59.9+00") < e6).toBe(true);
    expect(timeKey("2026-11-29 16:00:00.000001+00") > e6).toBe(true);
    expect(timeKey("not a time")).toBe("");
    expect(timeKey(undefined)).toBe("");
  });
});

describe("the chip's choices (UX §16)", () => {
  it("Both is offered only when both are signed in, on Following and on Favorites", () => {
    const m = (e6: boolean, ibOn: boolean, ibSignedIn: boolean) => sourcesMode({ e6, ibOn, ibSignedIn });
    expect(chipSites("following", m(true, true, true))).toEqual(["e6", "ib", "both"]);
    expect(chipSites("favorites", m(true, true, true))).toEqual(["e6", "ib", "both"]);
    expect(chipSites("favorites", m(true, true, false))).toEqual(["e6", "ib"]);
    expect(chipSites("favorites", m(false, true, true))).toEqual(["e6", "ib"]);
    expect(chipSites("following", m(true, true, false))).toBeNull();
  });

  it("default Both when both are signed in; a saved Both falls back when a side signs out", () => {
    const both = sourcesMode({ e6: true, ibOn: true, ibSignedIn: true });
    expect(feedSite("favorites", both, null)).toBe("both");
    expect(feedSite("favorites", both, "e6")).toBe("e6");
    expect(feedSite("favorites", sourcesMode({ e6: true, ibOn: true, ibSignedIn: false }), "both")).toBe("e6");
    expect(feedSite("favorites", sourcesMode({ e6: false, ibOn: true, ibSignedIn: true }), "both")).toBe("ib");
  });
});
