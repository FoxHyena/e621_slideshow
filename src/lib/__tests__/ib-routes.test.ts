import { describe, expect, it } from "vitest";
import { e6Id, ibKey } from "@/lib/ib/ids";
import { isIbResults, paramId, parseRoute, postParam, routeUrl, screenPath } from "@/nav/routes";

const ib = (path: string, search = "") => parseRoute(path, search, true);
const off = (path: string, search = "") => parseRoute(path, search, false);

describe("Inkbunny routes (ENGINEERING §5, O6.4)", () => {
  it("parses the /ib-* screens and prints them back", () => {
    expect(ib("/ib-artist/Some_Artist-2").screen).toEqual({ kind: "ibArtist", name: "Some_Artist-2" });
    expect(ib("/ib-artist/x", "?media=video").screen).toEqual({ kind: "ibArtist", name: "x", params: "media=video" });
    expect(ib("/ib-post/123").screen).toEqual({ kind: "ibPost", sub: 123, page: 0 });
    expect(ib("/ib-post/123/3").screen).toEqual({ kind: "ibPost", sub: 123, page: 2 });
    expect(ib("/ib-comic/123/").screen).toEqual({ kind: "ibComic", sub: 123 });
    for (const p of ["/ib-artist/x", "/ib-artist/x?media=video", "/ib-post/123", "/ib-post/123/3", "/ib-comic/123"]) {
      const [path, q = ""] = p.split("?");
      expect(screenPath(ib(path, q).screen)).toBe(p);
    }
    // page 1 is the submission's own address
    expect(screenPath(ib("/ib-post/123/1").screen)).toBe("/ib-post/123");
  });

  it("refuses what isn't one", () => {
    for (const p of ["/ib-artist", "/ib-artist/a.b", "/ib-artist/%2e%2e", "/ib-artist/x/y", "/ib-post", "/ib-post/0", "/ib-post/012", "/ib-post/1/0", "/ib-post/1/10001", "/ib-post/1/2/3", "/ib-post/x", "/ib-comic/1/2", "/ib-comic/-1"])
      expect(ib(p).screen.kind, p).toBe("notFound");
  });

  it("a build without Inkbunny keeps only its three links (the shell says it is not there yet, UX §13) and none of the rest", () => {
    expect(off("/ib-post/123").screen).toEqual({ kind: "ibPost", sub: 123, page: 0 });
    expect(off("/ib-comic/123").screen).toEqual({ kind: "ibComic", sub: 123 });
    expect(off("/ib-artist/x").screen).toEqual({ kind: "ibArtist", name: "x" });
    expect(off("/search", "?site=ib&text=fox").screen).toEqual({ kind: "search" });
    expect(off("/following", "?view=ib1.0")).toEqual({ screen: { kind: "tab", tab: "following" }, play: null });
  });

  it("/settings/sources is a section of a build with Inkbunny, and isn't there without it (S2a, UX §1)", () => {
    expect(ib("/settings/sources").screen).toEqual({ kind: "settings", section: "sources" });
    expect(screenPath(ib("/settings/sources").screen)).toBe("/settings/sources");
    expect(off("/settings/sources").screen.kind).toBe("notFound");
    // e621's own sections parse alike with and without it
    for (const s of ["account", "content", "slideshow", "for-you", "app"]) {
      expect(off(`/settings/${s}`).screen).toEqual(ib(`/settings/${s}`).screen);
    }
  });

  it("Inkbunny search results: site=ib and text", () => {
    expect(ib("/search", "?site=ib&text=fox").screen).toEqual({ kind: "results", params: "site=ib&text=fox" });
    // with no words it is Inkbunny's Search, opened from one of its pages (DECISIONS 2026-12-21)
    expect(ib("/search", "?site=ib").screen).toEqual({ kind: "search", site: "ib" });
    expect(screenPath({ kind: "search", site: "ib" })).toBe("/search?site=ib");
    expect(off("/search", "?site=ib").screen).toEqual({ kind: "search" });
    expect(ib("/search", "?text=fox").screen).toEqual({ kind: "search" });
    // tags= is e621's, whatever else is there (S1b round 1, #2)
    expect(isIbResults("site=ib&text=fox")).toBe(true);
    expect(isIbResults("site=ib&text=fox&tags=wolf")).toBe(false);
    expect(isIbResults("tags=wolf")).toBe(false);
  });

  it("Popular has its own address, and only in a build with Inkbunny", () => {
    expect(ib("/popular").screen).toEqual({ kind: "tab", tab: "popular" });
    expect(screenPath({ kind: "tab", tab: "popular" })).toBe("/popular");
    expect(ib("/popular/x").screen.kind).toBe("notFound");
    expect(off("/popular").screen.kind).toBe("notFound");
  });

  it("view= opens the viewer only for a value paramId reads back (S1b round 1, #5)", () => {
    for (const v of ["007", "0", "12345678901", "ib1.01"]) expect(ib("/following", `?view=${v}`).view, v).toBeUndefined();
    expect(ib("/following", "?view=7").view).toBe("7");
    expect(off("/following", "?view=7").view).toBe("7");
  });

  it("e621's own patterns parse the same with Inkbunny in the build", () => {
    for (const [p, q] of [
      ["/post/5", ""],
      ["/comic/7", ""],
      ["/artist/x", "?a=1"],
      ["/search", "?tags=fox"],
      ["/following", "?play=5"],
      ["/following", "?view=5"],
      ["/comic/7", "?read=7-5"],
      ["/following", "?play=first"],
    ])
      expect(ib(p, q)).toEqual(off(p, q));
  });

  it("play= and view= carry an Inkbunny post as ib<sub>.<page>", () => {
    expect(postParam(e6Id(5))).toBe("5");
    expect(postParam(ibKey(123, 0))).toBe("ib123.0");
    expect(postParam(ibKey(123, 51))).toBe("ib123.51");
    expect(paramId("5")).toBe(e6Id(5));
    expect(paramId("ib123.51")).toBe(ibKey(123, 51));
    for (const v of [null, undefined, "", "first", "0", "05", "-5", "ib0.0", "ib1", "ib1.01", "ib1.10000", "ib-1.0", "5.0"]) expect(paramId(v), String(v)).toBeNull();
    expect(ib("/ib-post/9", "?view=ib9.2")).toEqual({ screen: { kind: "ibPost", sub: 9, page: 0 }, play: null, view: "ib9.2" });
    expect(routeUrl({ screen: { kind: "ibPost", sub: 9, page: 0 }, play: postParam(ibKey(9, 2)) })).toBe("/ib-post/9?play=ib9.2");
    expect(ib("/ib-post/9", "?play=ib9.2").play).toBe("ib9.2");
  });
});
