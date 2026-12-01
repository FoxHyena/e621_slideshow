import { describe, expect, it } from "vitest";
import { defaultSite, feedSite, ibShown, siteChoice, sourcesMode, SWITCH_SITES, type FeedSite, type SourcesMode } from "@/state/sources";

/** UX §16, row by row: e621 signed in, Inkbunny on, Inkbunny signed in → row; the switch's default and what a feed shows on Both. */
const ROWS: [boolean, boolean, boolean, SourcesMode, FeedSite, FeedSite][] = [
  // e6 in, ib on, ib in, row, the switch's default, what Following and Favorites show on Both
  [false, false, false, 1, "e6", "e6"],
  [false, true, false, 2, "e6", "e6"],
  [false, true, true, 3, "ib", "ib"],
  [true, false, false, 4, "e6", "e6"],
  [true, true, false, 5, "e6", "e6"],
  [true, true, true, 6, "both", "both"],
];

describe("which feeds show, by sign-in and the switch (UX §16, S5)", () => {
  it.each(ROWS)("e621 %s, Inkbunny on %s, signed in %s → row %i", (e6, ibOn, ibSignedIn, row, def, onBoth) => {
    const mode = sourcesMode({ e6, ibOn, ibSignedIn });
    expect(mode).toBe(row);
    expect(defaultSite(mode)).toBe(def);
    expect(siteChoice(mode, null)).toBe(def);
    expect(feedSite(mode, "both")).toBe(onBoth);
    expect(ibShown(mode)).toBe(ibOn);
  });

  it("the switch's order is eLicks21, stInkBunny, Both", () => {
    expect(SWITCH_SITES).toEqual(["e6", "ib", "both"]);
  });

  it("Inkbunny off but still signed in counts as off (UX §1)", () => {
    expect(sourcesMode({ e6: false, ibOn: false, ibSignedIn: true })).toBe(1);
    expect(sourcesMode({ e6: true, ibOn: false, ibSignedIn: true })).toBe(4);
  });

  it("a share link's e621 account is never half of Both: e621 by default, Inkbunny a choice (S4 merge review)", () => {
    const mode = sourcesMode({ e6: true, ibOn: true, ibSignedIn: true, link: true });
    expect(mode).toBe(5);
    expect(siteChoice(mode, null)).toBe("e6");
    expect(feedSite(mode, "both")).toBe("e6");
    expect(feedSite(mode, "ib")).toBe("ib");
    expect(sourcesMode({ e6: true, ibOn: true, ibSignedIn: true })).toBe(6);
    expect(sourcesMode({ e6: false, ibOn: true, ibSignedIn: true, link: true })).toBe(3);
  });

  it("a saved pick holds while Inkbunny is on, signed in or not", () => {
    expect(siteChoice(6, "e6")).toBe("e6");
    expect(siteChoice(6, "ib")).toBe("ib");
    expect(siteChoice(5, "ib")).toBe("ib");
    expect(siteChoice(2, "ib")).toBe("ib");
    expect(siteChoice(3, "e6")).toBe("e6");
    expect(siteChoice(5, "both")).toBe("both");
    // stInkBunny and eLicks21 are what they say, signed in or not; the feed answers a missing sign-in itself
    expect(feedSite(5, "ib")).toBe("ib");
    expect(feedSite(3, "e6")).toBe("e6");
  });

  it("with Inkbunny off there is no switch: every saved pick reads as eLicks21 (UX §1)", () => {
    for (const mode of [1, 4] as const) {
      for (const saved of ["e6", "ib", "both", null] as const) expect(siteChoice(mode, saved)).toBe("e6");
      expect(feedSite(mode, "ib")).toBe("e6");
      expect(feedSite(mode, "both")).toBe("e6");
    }
  });

  it("Both with one side signed in falls back to that side's feed", () => {
    expect(feedSite(5, "both")).toBe("e6");
    expect(feedSite(3, "both")).toBe("ib");
    expect(feedSite(2, "both")).toBe("e6");
  });
});
