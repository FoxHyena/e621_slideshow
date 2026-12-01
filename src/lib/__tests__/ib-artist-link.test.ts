import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import { artistCacheIdle, resetArtistBridge, type ArtistRow, type ArtistSearch } from "@/lib/ib/artistBridge";
import { artistLinkFor, confirmArtist, declineArtist, LINKS_MAX, resetArtistLinks } from "@/lib/ib/artistLink";

/**
 * What the screens show of an Inkbunny artist's e621 side (UX §17, O11.1's UI): a link e621 holds, a question
 * for a guess by name, the user's yes and no kept on the device. Fakes only: no request leaves the process.
 */

let ls: Map<string, string>;
let searches: string[];
let rows: ArtistRow[];
const search: ArtistSearch = async (pattern) => {
  searches.push(pattern);
  return rows;
};
const linked = (id: number, name: string, ib: string): ArtistRow => ({ id, name, urls: [{ url: `https://inkbunny.net/${ib}`, normalized_url: `https://inkbunny.net/${ib}`, is_active: true }] });
const tags = (...t: { name: string; post_count: number; category: number }[]) => vi.spyOn(client, "getTags").mockResolvedValue(t);

beforeEach(async () => {
  await artistCacheIdle();
  resetArtistBridge();
  searches = [];
  rows = [];
  ls = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
  });
  resetArtistLinks();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("an artist e621 links", () => {
  it("is 'Also on e621 as x' with no question (O-S3a.5)", async () => {
    rows = [linked(1, "fox_painter", "Fox_Painter")];
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "match", name: "fox_painter" });
  });
});

describe("a guess by name asks first, and only when e621 has such an artist", () => {
  it("asks about the same name when e621 has it as an artist tag with posts (O-S3a.6)", async () => {
    const spy = tags({ name: "fox_painter", post_count: 40, category: 1 });
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "ask", names: ["fox_painter"] });
    expect(spy).toHaveBeenCalledWith(["fox_painter"], null, "bg", true);
  });

  it("says nothing when e621 has no such artist (a tag of another kind, or none with posts)", async () => {
    tags({ name: "fox_painter", post_count: 40, category: 0 });
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "none" });
    resetArtistLinks();
    resetArtistBridge();
    tags({ name: "fox_painter", post_count: 0, category: 1 });
    const alias = vi.spyOn(client, "getAlias").mockResolvedValue(null);
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "none" });
    expect(alias).toHaveBeenCalledWith("fox_painter", null, "bg");
  });

  it("a name e621 has aliased away (its own tag kept at 0 posts) asks about the artist the alias points to", async () => {
    vi.spyOn(client, "getTags").mockImplementation(async ([n]) =>
      n === "foxpainter" ? [{ name: "foxpainter", post_count: 0, category: 1 }] : n === "fox_painter" ? [{ name: "fox_painter", post_count: 567, category: 1 }] : [],
    );
    vi.spyOn(client, "getAlias").mockResolvedValue("fox_painter");
    expect(await artistLinkFor("FoxPainter", search)).toEqual({ kind: "ask", names: ["fox_painter"] });
  });

  it("an alias to a tag that isn't an artist, or one with no posts, is nothing to show; a failed alias lookup is asked again", async () => {
    let to: [string, number, number] = ["fox_painter", 0, 1];
    vi.spyOn(client, "getTags").mockImplementation(async ([n]) => (n === "foxpainter" ? [{ name: "foxpainter", post_count: 0, category: 1 }] : n === to[0] ? [{ name: to[0], post_count: to[1], category: to[2] }] : []));
    const alias = vi.spyOn(client, "getAlias").mockResolvedValue("fox_painter");
    expect(await artistLinkFor("FoxPainter", search)).toEqual({ kind: "none" });
    resetArtistLinks();
    resetArtistBridge();
    to = ["fox_painter", 40, 4];
    expect(await artistLinkFor("FoxPainter", search)).toEqual({ kind: "none" });
    resetArtistLinks();
    resetArtistBridge();
    alias.mockRejectedValueOnce(new Error("e621 is busy"));
    to = ["fox_painter", 40, 1];
    expect(await artistLinkFor("FoxPainter", search)).toEqual({ kind: "none" });
    resetArtistBridge();
    expect(await artistLinkFor("FoxPainter", search)).toEqual({ kind: "ask", names: ["fox_painter"] });
  });

  it("offers the e621 artists that link this name when several do", async () => {
    rows = [linked(1, "alpha", "Fox_Painter"), linked(2, "beta", "Fox_Painter")];
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "ask", names: ["alpha", "beta"] });
  });

  it("yes is kept: 'Also on e621 as x' from then on, with no more requests", async () => {
    tags({ name: "fox_painter", post_count: 40, category: 1 });
    confirmArtist("Fox_Painter", "fox_painter");
    searches = [];
    expect(await artistLinkFor("fox_painter", search)).toEqual({ kind: "match", name: "fox_painter" });
    expect(searches).toEqual([]);
  });

  it("no is kept: not asked again", async () => {
    declineArtist("Fox_Painter");
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "none" });
    expect(searches).toEqual([]);
  });

  it("an answer survives a reload (it is on the device) and a bad stored value is ignored", async () => {
    confirmArtist("Fox_Painter", "fox_painter");
    ls.set("e6ss:v1:ib-artist-links", JSON.stringify({ fox_painter: "fox_painter", other: "bad name,with comma", third: 7 }));
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "match", name: "fox_painter" });
    resetArtistBridge();
    tags();
    expect(await artistLinkFor("other", search)).toEqual({ kind: "none" });
    expect(await artistLinkFor("third", search)).toEqual({ kind: "none" });
  });

  it("a name that is a key of every object is just a name (an inherited value is not an answer)", async () => {
    tags();
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      resetArtistBridge();
      expect(await artistLinkFor(name, search)).toEqual({ kind: "none" });
    }
    confirmArtist("constructor", "ctor_artist");
    expect(await artistLinkFor("constructor", search)).toEqual({ kind: "match", name: "ctor_artist" });
  });

  it("a tag lookup that failed is asked again next time, not remembered as 'no such artist'", async () => {
    const spy = vi.spyOn(client, "getTags").mockRejectedValueOnce(new Error("e621 down"));
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "none" });
    resetArtistBridge();
    spy.mockResolvedValue([{ name: "fox_painter", post_count: 3, category: 1 }]);
    expect(await artistLinkFor("Fox_Painter", search)).toEqual({ kind: "ask", names: ["fox_painter"] });
  });

  it("an answer written after storage came back isn't shadowed by one held in memory", () => {
    const full = () => {
      throw new Error("full");
    };
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: full, removeItem: () => {} });
    confirmArtist("a", "tag_a");
    vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: () => {} });
    confirmArtist("a", "tag_b");
    expect(JSON.parse(ls.get("e6ss:v1:ib-artist-links")!)).toEqual({ a: "tag_b" });
  });

  it("an e621 name that could break a query is never kept", () => {
    confirmArtist("Fox_Painter", "a b");
    confirmArtist("Fox_Painter", "-x");
    expect(ls.get("e6ss:v1:ib-artist-links")).toBeUndefined();
  });

  it("keeps at most LINKS_MAX answers, the oldest out", () => {
    for (let i = 0; i < LINKS_MAX + 5; i++) confirmArtist(`artist${i}`, `tag${i}`);
    const kept = JSON.parse(ls.get("e6ss:v1:ib-artist-links")!) as Record<string, string>;
    expect(Object.keys(kept)).toHaveLength(LINKS_MAX);
    expect(kept.artist0).toBeUndefined();
    expect(kept[`artist${LINKS_MAX + 4}`]).toBe(`tag${LINKS_MAX + 4}`);
  });
});

describe("e621 not answering", () => {
  it("is nothing to show, never an error", async () => {
    const failing: ArtistSearch = async () => {
      throw new Error("e621 down");
    };
    expect(await artistLinkFor("Fox_Painter", failing)).toEqual({ kind: "none" });
  });

  it("a name Inkbunny wouldn't allow sends nothing", async () => {
    expect(await artistLinkFor("a*b", search)).toEqual({ kind: "none" });
    expect(searches).toEqual([]);
  });

  it("the caller leaving is an abort, not 'none'", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(artistLinkFor("Fox_Painter", search, { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
