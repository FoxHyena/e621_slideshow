import { describe, expect, it } from "vitest";
import { parseRoute } from "@/nav/routes";
import { themeFor, type ThemeInputs } from "@/nav/theme";

const NONE: ThemeInputs = { site: null, mode: 5 };
const at = (url: string, inputs: Partial<ThemeInputs> = {}) => {
  const [path, q = ""] = url.split("?");
  return themeFor(parseRoute(path, q ? `?${q}` : "", true), { ...NONE, ...inputs });
};

describe("the colours follow the switch; a link keeps its own site's (UX §14, S5)", () => {
  it("every /ib-* screen and Inkbunny post page is Inkbunny, whatever its overlay and the switch", () => {
    for (const u of ["/ib-artist/x", "/ib-post/1", "/ib-post/1/3", "/ib-comic/1", "/ib-artist/x?play=ib1.0", "/ib-comic/1?view=ib1.2"]) {
      expect(at(u), u).toBe("ib");
      expect(at(u, { site: "e6" }), u).toBe("ib");
    }
  });

  it("Inkbunny's results are Inkbunny's, e621's are e621's, whatever the switch", () => {
    expect(at("/search?site=ib&text=fox")).toBe("ib");
    expect(at("/search?site=ib&text=fox", { site: "e6" })).toBe("ib");
    expect(at("/search?tags=fox", { site: "ib", mode: 6 })).toBe("e6");
    expect(at("/search?tags=fox&site=ib&text=x")).toBe("e6");
  });

  it("every screen of the app wears the switch's colours: stInkBunny is Inkbunny's, eLicks21 and Both are navy and gold", () => {
    const screens = ["/following", "/for-you", "/artists", "/settings", "/settings/content", "/features", "/search", "/favorites", "/"];
    for (const u of screens) {
      expect(at(u, { site: "ib", mode: 6 }), u).toBe("ib");
      expect(at(u, { site: "e6", mode: 6 }), u).toBe("e6");
      expect(at(u, { site: "both", mode: 6 }), u).toBe("e6");
    }
  });

  it("with no pick yet the default decides: Inkbunny the only one signed in is stInkBunny (§16 row 3), both signed in is Both", () => {
    expect(at("/following", { mode: 3 })).toBe("ib");
    expect(at("/", { mode: 3 })).toBe("ib");
    expect(at("/favorites", { mode: 3 })).toBe("ib");
    expect(at("/following", { mode: 6 })).toBe("e6");
    expect(at("/following", { mode: 5 })).toBe("e6");
    expect(at("/following", { mode: 2 })).toBe("e6");
  });

  it("with Inkbunny off there is no switch: a saved stInkBunny is e621's colours (UX §1)", () => {
    for (const mode of [1, 4] as const) expect(at("/following", { site: "ib", mode })).toBe("e6");
    expect(at("/search", { site: "ib", mode: 4 })).toBe("e6");
  });

  it("e621's own pages keep e621's colours under stInkBunny", () => {
    for (const u of ["/for-you/tune", "/post/5", "/comic/7", "/artist/x", "/?tags=x"]) expect(at(u, { site: "ib", mode: 6 }), u).toBe("e6");
  });

  it("the player wears the feed's colours, and so does what it opens", () => {
    expect(at("/favorites?play=5", { site: "ib", mode: 6 })).toBe("ib");
    // a Both slideshow never flips, not even on an Inkbunny slide or the viewer opened from it
    const both = { site: "both" as const, mode: 6 as const };
    expect(at("/following?play=ib1.0", both)).toBe("e6");
    expect(at("/following?play=ib1.0&view=ib1.0", both)).toBe("e6");
    expect(at("/comic/7?play=5&read=7-5")).toBe("e6");
  });

  it("a picture viewed on its own wears its post's site", () => {
    const both = { site: "both" as const, mode: 6 as const };
    expect(at("/following?view=ib1.0", both)).toBe("ib");
    expect(at("/following?view=5", both)).toBe("e6");
    expect(at("/following?view=5", { site: "ib", mode: 6 })).toBe("e6");
  });
});
