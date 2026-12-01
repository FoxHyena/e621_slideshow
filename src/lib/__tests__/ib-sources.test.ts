import { describe, expect, it } from "vitest";
import { chipSites, feedSite, ibShown, sourcesMode, type FeedSite, type SourcesMode } from "@/state/sources";

/** UX §16, row by row: e621 signed in, Inkbunny on, Inkbunny signed in → row; Following and Favorites. */
const ROWS: [boolean, boolean, boolean, SourcesMode, { following: FeedSite; favorites: FeedSite }, FeedSite[] | null, FeedSite[] | null][] = [
  // e6 in, ib on, ib in, row, default sites, Following chips, Favorites chips
  [false, false, false, 1, { following: "e6", favorites: "e6" }, null, null],
  [false, true, false, 2, { following: "e6", favorites: "e6" }, null, ["e6", "ib"]],
  [false, true, true, 3, { following: "ib", favorites: "ib" }, null, ["e6", "ib"]],
  [true, false, false, 4, { following: "e6", favorites: "e6" }, null, null],
  [true, true, false, 5, { following: "e6", favorites: "e6" }, null, ["e6", "ib"]],
  [true, true, true, 6, { following: "both", favorites: "both" }, ["e6", "ib", "both"], ["e6", "ib", "both"]],
];

describe("which feeds show, by sign-in (UX §16)", () => {
  it.each(ROWS)("e621 %s, Inkbunny on %s, signed in %s → row %i", (e6, ibOn, ibSignedIn, row, sites, following, favorites) => {
    const mode = sourcesMode({ e6, ibOn, ibSignedIn });
    expect(mode).toBe(row);
    expect(chipSites("following", mode)).toEqual(following);
    expect(chipSites("favorites", mode)).toEqual(favorites);
    expect(feedSite("following", mode, null)).toBe(sites.following);
    expect(feedSite("favorites", mode, null)).toBe(sites.favorites);
    expect(ibShown(mode)).toBe(ibOn);
  });

  it("Inkbunny off but still signed in counts as off (UX §1)", () => {
    expect(sourcesMode({ e6: false, ibOn: false, ibSignedIn: true })).toBe(1);
    expect(sourcesMode({ e6: true, ibOn: false, ibSignedIn: true })).toBe(4);
  });

  it("a share link's e621 account is never half of Both: Inkbunny shows as a choice, e621 by default (S4 merge review)", () => {
    const mode = sourcesMode({ e6: true, ibOn: true, ibSignedIn: true, link: true });
    expect(mode).toBe(5);
    expect(chipSites("favorites", mode)).toEqual(["e6", "ib"]);
    expect(feedSite("favorites", mode, "both")).toBe("e6");
    expect(sourcesMode({ e6: true, ibOn: true, ibSignedIn: true })).toBe(6);
    expect(sourcesMode({ e6: false, ibOn: true, ibSignedIn: true, link: true })).toBe(3);
  });

  it("a saved chip holds while it's a choice", () => {
    expect(feedSite("following", 6, "e6")).toBe("e6");
    expect(feedSite("following", 6, "ib")).toBe("ib");
    expect(feedSite("favorites", 5, "ib")).toBe("ib");
    expect(feedSite("favorites", 2, "ib")).toBe("ib");
    expect(feedSite("favorites", 3, "e6")).toBe("e6");
  });

  it("a saved chip that's no longer possible falls back like the default", () => {
    // Both after Inkbunny signs out → the remaining signed-in side
    expect(feedSite("following", 5, "both")).toBe("e6");
    expect(feedSite("favorites", 5, "both")).toBe("e6");
    // Both after e621 signs out → Inkbunny
    expect(feedSite("following", 3, "both")).toBe("ib");
    expect(feedSite("favorites", 3, "both")).toBe("ib");
    // Inkbunny after it's turned off → e621
    expect(feedSite("favorites", 4, "ib")).toBe("e6");
    expect(feedSite("following", 1, "ib")).toBe("e6");
    // Following has no chip but in row 6: a saved Inkbunny chip in row 5 doesn't hold
    expect(feedSite("following", 5, "ib")).toBe("e6");
  });
});
