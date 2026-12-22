import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { resetArtistBridge } from "@/lib/ib/artistBridge";
import { confirmArtist, declineArtist, resetArtistLinks } from "@/lib/ib/artistLink";
import { crossSearch, crossTo, ibNameIn, resetCrossing } from "@/lib/ib/cross";
import { resetSubmissions } from "@/lib/ib/submission";
import { carryWords, leftBehind } from "@/lib/query/carry";
import type { Screen } from "@/nav/routes";
import * as e621 from "@/lib/e621/client";
import * as artists from "@/lib/e621/artists";
import * as ib from "@/lib/ib/client";

/** The same page on the other site (docs/inkbunny/DECISIONS.md 2026-12-21). Fakes only: no request leaves the process. */
const H = "0123456789abcdef0123456789abcdef";
const H2 = "ffffffffffffffffffffffffffffffff";
const signal = new AbortController().signal;
const deps = { creds: null, signal };

let e6Posts: Post[];
let subs: { submission_id: string; [k: string]: unknown }[];
let ibCalls: { script: string; fields: Record<string, string> }[];
const e6 = (id: number, more: Partial<{ md5: string; sources: string[]; pools: number[] }> = {}) =>
  ({ id, rating: "s", tags: { artist: ["fox"] }, sources: more.sources ?? [], pools: more.pools, files: { meta: { md5: more.md5 ?? H2, ext: "png" }, original: {}, preview: {}, sample: {} }, stats: { score: {}, fav_count: 0 }, flags: {} }) as unknown as Post;
const sub = (id: number, md5: string[]) => ({
  submission_id: String(id), username: "Fox_Painter", title: "x", create_datetime: "2026-01-01 00:00:00+00", last_file_update_datetime: "2026-01-01 00:00:00+00", rating_id: "0", keywords: [], pagecount: String(md5.length),
  files: md5.map((h, n) => ({ submission_file_order: String(n), full_file_md5: h, file_url_screen: `https://x.test/${n}.png`, file_url_full: `https://x.test/${n}.png`, mimetype: "image/png" })),
});

beforeEach(() => {
  resetCrossing();
  resetSubmissions();
  resetArtistBridge();
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  resetArtistLinks();
  e6Posts = [];
  subs = [];
  ibCalls = [];
  vi.spyOn(e621, "searchPosts").mockImplementation(async (tags) => {
    const id = /^id:(\d+)$/.exec(tags);
    const md5 = /^md5:(.+)$/.exec(tags);
    const src = /^source:\*(.+)\*$/.exec(tags);
    return e6Posts.filter((p) => (id ? Number(p.id) === +id[1] : md5 ? md5[1].split(",").includes(p.files.meta.md5) : src ? p.sources!.some((s) => s.includes(src[1])) : false));
  });
  vi.spyOn(ib, "ibCall").mockImplementation((async (script: string, fields: Record<string, string>) => {
    ibCalls.push({ script, fields });
    if (script === "submissions") return { submissions: subs.filter((s) => s.submission_id === fields.submission_ids) };
    if (script === "search" && fields.md5 === "yes") return { submissions: subs.filter((s) => (s.files as { full_file_md5: string }[]).some((f) => f.full_file_md5 === fields.text)).map((s) => ({ submission_id: s.submission_id })) };
    return {};
  }) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const to = async (s: Screen, from: "e6" | "ib" | "both", next: "e6" | "ib" | "both") => crossTo(s, from, next, deps);

describe("a search's words", () => {
  it("Inkbunny gets the plain ones, an underscore as its space; the rest is named", () => {
    expect(carryWords("red_fox -gore score:>200 order:score ~a solo", "e6", "ib")).toBe("red fox solo");
    expect(leftBehind("red_fox -gore score:>200 order:score ~a solo", "e6", "ib")).toEqual(["-gore", "score:>200", "order:score", "~a"]);
  });
  it("everything else is carried as typed", () => {
    expect(carryWords(" red_fox  -gore score:>200", "e6", "both")).toBe("red_fox -gore score:>200");
    expect(carryWords("red fox", "ib", "e6")).toBe("red fox");
    expect(leftBehind("-gore", "e6", "both")).toEqual([]);
  });
});

describe("Results", () => {
  it("keep the words, the Media chip and Most favorited", () => {
    expect(crossSearch("tags=red_fox&m=iv&order=favcount", "ib")).toEqual({ kind: "to", screen: { kind: "results", params: "site=ib&text=red+fox&m=iv&o=pop" } });
    expect(crossSearch("site=ib&text=red+fox&m=v&o=pop", "e6")).toEqual({ kind: "to", screen: { kind: "results", params: "tags=red+fox&m=v&order=favcount" } });
    expect(crossSearch("tags=wolf+-gore", "both")).toEqual({ kind: "to", screen: { kind: "results", params: "site=both&text=wolf+-gore" } });
  });
  it("say what couldn't come: words, and e621's own filters", () => {
    expect(crossSearch("tags=wolf+-gore&order=score", "ib")).toMatchObject({ kind: "to", note: "Left out: \u2011gore, e621 filters" });
    // a phone's toast is two lines: the first two, and how many more
    expect(crossSearch("tags=wolf+-gore+-comic+-human+score%3A%3E5&order=score", "ib")).toMatchObject({ note: "Left out: \u2011gore, \u2011comic and 3 more" });
    expect(crossSearch("tags=wolf&order=score", "both")).toMatchObject({ kind: "to", note: "Left out: e621 filters" });
  });
  it("a share link's ratings don't come along, and that is said", () => {
    expect(crossSearch("tags=wolf&v=1&r=s", "ib")).toMatchObject({ kind: "to", note: "Left out: the link’s ratings" });
  });
  it("with no word for Inkbunny there is no version", () => {
    expect(crossSearch("tags=score%3A%3E200", "ib").kind).toBe("none");
    expect(crossSearch("tags=", "both").kind).toBe("none");
  });
  it("back again is the search you came from, whole; the third side is worked out from there too", async () => {
    const start: Screen = { kind: "results", params: "tags=wolf+score%3A%3E200&order=score" };
    const there = await to(start, "e6", "ib");
    if (there.kind !== "to") throw new Error("no version");
    expect(await to(there.screen, "ib", "e6")).toEqual({ kind: "to", screen: start });
    expect(await to(there.screen, "ib", "both")).toMatchObject({ kind: "to", screen: { params: "site=both&text=wolf+score%3A%3E200" } });
    // searched anew on Inkbunny: that search is what is carried now
    expect(await to({ kind: "results", params: "site=ib&text=cat" }, "ib", "e6")).toEqual({ kind: "to", screen: { kind: "results", params: "tags=cat" } });
  });
});

describe("an artist", () => {
  const row = (urls: string[], is_active = true) => ({ id: 1, name: "fox", urls: urls.map((url) => ({ url, is_active })) });
  it("by the link e621 keeps; not a submission, not one of Inkbunny's own pages, not a dead link", async () => {
    expect(ibNameIn(["https://x.com/fox", "https://inkbunny.net/s/12", "https://inkbunny.net/index.php", "https://inkbunny.net/Fox_Painter"])).toBe("Fox_Painter");
    const by = vi.spyOn(artists, "getArtistByName").mockResolvedValue(row(["https://inkbunny.net/Fox_Painter"]));
    expect(await to({ kind: "artist", name: "fox" }, "e6", "ib")).toEqual({ kind: "to", screen: { kind: "ibArtist", name: "Fox_Painter" } });
    by.mockResolvedValue(row(["https://inkbunny.net/Old"], false));
    expect((await to({ kind: "artist", name: "fox2" }, "e6", "ib")).kind).toBe("none");
  });
  it("by your own yes, asking nobody", async () => {
    const by = vi.spyOn(artists, "getArtistByName");
    confirmArtist("Painter", "fox");
    expect(await to({ kind: "artist", name: "fox" }, "e6", "ib")).toEqual({ kind: "to", screen: { kind: "ibArtist", name: "painter" } });
    expect(by).not.toHaveBeenCalled();
  });
  it("the same name alone is never taken for the same artist; e621 not answering is an error, asked again at once", async () => {
    const by = vi.spyOn(artists, "getArtistsByUrl").mockRejectedValue(new Error("busy"));
    await expect(to({ kind: "ibArtist", name: "Fox" }, "ib", "e6")).rejects.toThrow();
    by.mockResolvedValue([]);
    vi.spyOn(e621, "getTags").mockResolvedValue([{ name: "fox", post_count: 9, category: 1 }] as never);
    expect(await to({ kind: "ibArtist", name: "Fox" }, "ib", "e6")).toMatchObject({ kind: "none", why: "Answer the e621 question on this page first" });
    vi.mocked(artists.getArtistsByUrl).mockResolvedValue([]);
  });
});

describe("an artist, there and back", () => {
  it("a No on the page counts at once: the last answer isn't taken from memory", async () => {
    const page: Screen = { kind: "ibArtist", name: "Fox" };
    vi.spyOn(artists, "getArtistsByUrl").mockResolvedValue([{ id: 1, name: "fox", urls: [{ url: "https://inkbunny.net/Fox", normalized_url: "https://inkbunny.net/Fox", is_active: true }] }] as never);
    expect(await to(page, "ib", "e6")).toEqual({ kind: "to", screen: { kind: "artist", name: "fox" } });
    expect(await to({ kind: "artist", name: "fox" }, "e6", "ib")).toEqual({ kind: "to", screen: page });
    declineArtist("Fox");
    expect((await to(page, "ib", "e6")).kind).toBe("none");
    // and from the e621 side too, though e621 links the two
    vi.spyOn(artists, "getArtistByName").mockResolvedValue({ id: 1, name: "fox", urls: [{ url: "https://inkbunny.net/Fox", is_active: true }] });
    expect((await to({ kind: "artist", name: "fox" }, "e6", "ib")).kind).toBe("none");
  });
});

describe("a post and a comic", () => {
  it("e621 to Inkbunny by its source link, on the page it names; asks e621 nothing for a post already loaded", async () => {
    subs = [sub(77, [H2.replace(/^f/, "e"), H])];
    const p = e6(5, { md5: "a".repeat(32), sources: ["https://inkbunny.net/s/77-p2-"] });
    expect(await crossTo({ kind: "post", id: 5 }, "e6", "ib", { ...deps, loaded: () => p })).toEqual({ kind: "to", screen: { kind: "ibPost", sub: 77, page: 1 } });
    expect(e621.searchPosts).not.toHaveBeenCalled();
  });
  it("e621 to Inkbunny by the same file; an answer that doesn't hold the file isn't taken", async () => {
    subs = [sub(77, [H2, H])];
    e6Posts = [e6(5, { md5: H }), e6(6, { md5: "b".repeat(32) })];
    expect(await to({ kind: "post", id: 5 }, "e6", "ib")).toEqual({ kind: "to", screen: { kind: "ibPost", sub: 77, page: 1 } });
    vi.mocked(ib.ibCall).mockImplementation((async (script: string) => (script === "search" ? { submissions: [{ submission_id: "77" }] } : { submissions: subs })) as never);
    expect((await to({ kind: "post", id: 6 }, "e6", "ib")).kind).toBe("none");
  });
  it("Inkbunny to e621 by the page's file, else by a source naming that page", async () => {
    subs = [sub(77, [H, H2.replace(/^f/, "e")])];
    e6Posts = [e6(9, { sources: ["https://inkbunny.net/s/77-p2"] }), e6(5, { md5: H })];
    expect(await to({ kind: "ibPost", sub: 77, page: 0 }, "ib", "e6")).toEqual({ kind: "to", screen: { kind: "post", id: 5 } });
    expect(await to({ kind: "ibPost", sub: 77, page: 1 }, "ib", "e6")).toEqual({ kind: "to", screen: { kind: "post", id: 9 } });
    subs.push(sub(78, [H2.replace(/^f/, "d")]));
    expect((await to({ kind: "ibPost", sub: 78, page: 0 }, "ib", "e6")).kind).toBe("none");
  });
  it("a comic: the pool of its first page, never a collection; with none, the page itself, said", async () => {
    subs = [sub(77, [H, H2])];
    e6Posts = [e6(5, { md5: H, pools: [31, 32] })];
    const pools = vi.spyOn(e621, "getPools").mockResolvedValue([{ id: 31, name: "x", category: "collection", post_ids: [5] }, { id: 32, name: "y", category: "series", post_ids: [5] }]);
    expect(await to({ kind: "ibComic", sub: 77 }, "ib", "e6")).toEqual({ kind: "to", screen: { kind: "comic", id: 32 } });
    resetCrossing();
    pools.mockResolvedValue([]);
    expect(await to({ kind: "ibComic", sub: 77 }, "ib", "e6")).toMatchObject({ kind: "to", screen: { kind: "post", id: 5 }, note: expect.stringContaining("first page") });
    pools.mockResolvedValue([{ id: 40, name: "z", category: "series", post_ids: [5, 6] }]);
    expect(await to({ kind: "comic", id: 40 }, "e6", "ib")).toEqual({ kind: "to", screen: { kind: "ibComic", sub: 77 } });
  });
  it("a site that didn't answer is an error, never 'not there'", async () => {
    subs = [sub(77, [H])];
    vi.mocked(e621.searchPosts).mockRejectedValue(new Error("busy"));
    await expect(to({ kind: "ibPost", sub: 77, page: 0 }, "ib", "e6")).rejects.toThrow();
    await expect(to({ kind: "post", id: 5 }, "e6", "ib")).rejects.toThrow();
  });
  it("For You has no Inkbunny side, and offers Popular; Popular has no e621 side", async () => {
    expect(await to({ kind: "tab", tab: "for-you" }, "e6", "ib")).toMatchObject({ kind: "none", near: { screen: { kind: "popular" } } });
    expect((await to({ kind: "popular" }, "ib", "e6")).kind).toBe("none");
  });
  it("Inkbunny's own Search becomes the plain one, which follows the pick", async () => {
    for (const s of ["e6", "both"] as const) expect(await to({ kind: "search", site: "ib" }, "ib", s)).toEqual({ kind: "to", screen: { kind: "search" } });
  });
  it("Tune has no Inkbunny side", async () => expect((await to({ kind: "tune" }, "e6", "ib")).kind).toBe("none"));
});
