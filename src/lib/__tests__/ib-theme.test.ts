import { describe, expect, it } from "vitest";
import { parseRoute } from "@/nav/routes";
import { themeFor, type ThemeInputs } from "@/nav/theme";

const NONE: ThemeInputs = { chips: { following: null, favorites: null }, searchSite: "e6", mode: 5 };
const at = (url: string, inputs: Partial<ThemeInputs> = {}) => {
  const [path, q = ""] = url.split("?");
  return themeFor(parseRoute(path, q ? `?${q}` : "", true), { ...NONE, ...inputs });
};

describe("the theme comes from the address and the saved chip (UX §14)", () => {
  it("every /ib-* screen and Inkbunny post page is Inkbunny, whatever its overlay", () => {
    for (const u of ["/ib-artist/x", "/ib-post/1", "/ib-post/1/3", "/ib-comic/1", "/ib-artist/x?play=ib1.0", "/ib-comic/1?view=ib1.2"]) expect(at(u), u).toBe("ib");
  });

  it("Search, Popular and Results with the site switch on Inkbunny", () => {
    expect(at("/search?site=ib&text=fox")).toBe("ib");
    expect(at("/search?tags=fox")).toBe("e6");
    expect(at("/search?tags=fox&site=ib&text=x")).toBe("e6");
    expect(at("/search", { searchSite: "ib" })).toBe("ib");
    // Inkbunny turned off after Search was on it: e621 (UX §1; S1b round 2, #1)
    expect(at("/search", { searchSite: "ib", mode: 4 })).toBe("e6");
    expect(at("/search", { searchSite: "ib", mode: 1 })).toBe("e6");
    expect(at("/search")).toBe("e6");
  });

  it("Following and Favorites with the chip on Inkbunny, or Inkbunny the only one signed in", () => {
    expect(at("/favorites", { chips: { following: null, favorites: "ib" } })).toBe("ib");
    expect(at("/favorites", { chips: { following: null, favorites: "both" }, mode: 6 })).toBe("e6");
    expect(at("/following", { chips: { following: "ib", favorites: null }, mode: 6 })).toBe("ib");
    // §16 row 3: Inkbunny the only one signed in, no chip saved
    expect(at("/following", { mode: 3 })).toBe("ib");
    // `/` boots into Following, so it wears Following's colours from the first paint (S1b round 3, #1)
    expect(at("/", { mode: 3 })).toBe("ib");
    expect(at("/", { mode: 5 })).toBe("e6");
    expect(at("/favorites", { mode: 3 })).toBe("ib");
    // a saved chip that's no longer possible falls back (§16): Inkbunny turned off
    expect(at("/favorites", { chips: { following: null, favorites: "ib" }, mode: 4 })).toBe("e6");
    // Following has no chip in row 5: a saved Inkbunny one doesn't hold
    expect(at("/following", { chips: { following: "ib", favorites: null }, mode: 5 })).toBe("e6");
  });

  it("the player wears the feed's colours, and so does what it opens", () => {
    expect(at("/favorites?play=5", { chips: { following: null, favorites: "ib" } })).toBe("ib");
    // a Both slideshow never flips, not even on an Inkbunny slide or the viewer opened from it
    const both = { chips: { following: "both" as const, favorites: null }, mode: 6 as const };
    expect(at("/following?play=ib1.0", both)).toBe("e6");
    expect(at("/following?play=ib1.0&view=ib1.0", both)).toBe("e6");
    expect(at("/comic/7?play=5&read=7-5")).toBe("e6");
  });

  it("a picture viewed on its own wears its post's site", () => {
    const both = { chips: { following: "both" as const, favorites: null }, mode: 6 as const };
    expect(at("/following?view=ib1.0", both)).toBe("ib");
    expect(at("/following?view=5", both)).toBe("e6");
  });

  it("For You, Artists, Settings (Sources included) and the other e621 screens are e621", () => {
    for (const u of ["/for-you", "/for-you/tune", "/artists", "/settings", "/settings/content", "/features", "/post/5", "/comic/7", "/artist/x", "/?tags=x", "/nope"])
      expect(at(u, { mode: 3, searchSite: "ib", chips: { following: "ib", favorites: "ib" } }), u).toBe("e6");
  });
});
