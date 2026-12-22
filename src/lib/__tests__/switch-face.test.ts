import { describe, expect, it } from "vitest";
import { parseRoute, TABS, type Tab } from "@/nav/routes";
import { barTabs, ownSite, switchFace } from "@/nav/theme";
import { SWITCH_SITES } from "@/state/sources";

/** The switch never shows the other site's name over a page (docs/inkbunny/DECISIONS.md 2026-12-21). */
const at = (url: string) => {
  const u = new URL(url, "https://x.test");
  return parseRoute(u.pathname, u.search, true).screen;
};
const faces = (url: string) => SWITCH_SITES.map((s) => switchFace(at(url), s)).join(" ");

describe("what the switch shows over a page", () => {
  it.each(["/following", "/artists", "/favorites", "/search", "/settings", "/settings/content", "/features", "/"])("%s follows the pick", (url) => {
    expect(ownSite(at(url))).toBeNull();
    expect(faces(url)).toBe("e6 ib both");
  });
  it.each(["/for-you", "/artist/fox", "/post/12", "/comic/3", "/for-you/tune"])("%s is e621's: never stInkBunny, and part of Both", (url) => expect(faces(url)).toBe("e6 e6 both"));
  it.each(["/ib-artist/Fox", "/ib-post/12/2", "/ib-comic/12"])("%s is Inkbunny's: never eLicks21, and part of Both", (url) => expect(faces(url)).toBe("ib ib both"));
  it("Results are of the side they were searched on, whatever the pick", () => {
    expect(faces("/search?tags=wolf")).toBe("e6 e6 e6");
    expect(faces("/search?site=ib&text=wolf")).toBe("ib ib ib");
    expect(faces("/search?site=both&text=wolf")).toBe("both both both");
    expect(faces("/?tags=wolf")).toBe("e6 e6 e6");
    // Inkbunny's Search opened from one of its pages
    expect(faces("/search?site=ib")).toBe("ib ib ib");
  });
  it("Popular is stInkBunny's tab alone: Both has For You in its place", () => expect(faces("/popular")).toBe("ib ib ib"));
});

describe("the four tabs in the bar", () => {
  const second = (lit: Tab) => SWITCH_SITES.map((s) => barTabs(lit, s)[1]).join(" ");
  it("the second is Popular on stInkBunny, For You on eLicks21 and Both", () => {
    for (const lit of ["following", "artists", "settings"] as const) expect(second(lit), lit).toBe("for-you popular for-you");
  });
  it("on one of the two it is that one, whatever is picked: the lit tab is always in the bar", () => {
    expect(second("popular")).toBe("popular popular popular");
    expect(second("for-you")).toBe("for-you for-you for-you");
    for (const lit of TABS) for (const s of SWITCH_SITES) expect(barTabs(lit, s)).toContain(lit);
  });
});
