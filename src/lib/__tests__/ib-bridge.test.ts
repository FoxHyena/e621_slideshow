import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import * as client from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { bridgePost, bridgePosts, forYouIdsFromIbFavorites, lookupHashes, lookupOnE621, MD5_BATCH } from "@/lib/ib/bridge";
import { e6Id, ibKey, siteOf } from "@/lib/ib/ids";
import { blacklistedBy, parseBlacklist } from "@/lib/query/blacklist";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

/** The e621 hash lookup and what a match brings (PLAN P10, S3; O10.1). Fakes only: no request leaves the process. */

const posts = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ibPost(from + i));
const md5Of = (tags: string) => tags.replace(/^md5:/, "").split(",");

let search: MockInstance | undefined;
beforeEach(() => {
  // the e621 client's lane is the only way out; a raw fetch would fail the test
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch: the lookup must use the e621 client"))));
});
afterEach(() => {
  search?.mockRestore();
  search = undefined;
  client.resetLane();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** e621 holds a post for every hash `has` accepts (post id = 9000 + the hash's own number). */
function e621Has(has: (md5: string) => boolean) {
  const spy = vi.spyOn(client, "searchPosts").mockImplementation(async (tags) =>
    md5Of(tags)
      .filter(has)
      .map((h) => e6Post(9000 + Number.parseInt(h.slice(-6), 16), h)),
  );
  search = spy;
  return spy;
}

describe("O10.1: md5: lookup, ≤ 100 hashes a request, in the e621 lane", () => {
  it("O10.1 · 250 hashes go out as 3 requests of at most 100", async () => {
    const spy = e621Has(() => false);
    await lookupOnE621(posts(250), { creds: null });
    expect(spy).toHaveBeenCalledTimes(3);
    const sizes = spy.mock.calls.map((c) => md5Of(c[0]).length);
    expect(sizes).toEqual([100, 100, 50]);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MD5_BATCH);
    // every hash once, every request is an md5: query for page 1
    expect(new Set(spy.mock.calls.flatMap((c) => md5Of(c[0]))).size).toBe(250);
    expect(spy.mock.calls.every((c) => c[0].startsWith("md5:") && c[1] === 1)).toBe(true);
  });

  it("O10.1 · initial_file_md5 is added only where it differs from the full one", () => {
    const same = ibPost(1);
    const differs = ibPost(2, 1, { initial_file_md5: hex(777, "i") });
    expect(lookupHashes([same, differs])).toEqual([hex(100), hex(200), hex(777, "i")]);
    // a page of 100 with 10 differing initials: 110 hashes, so two requests
    const page = [...posts(90, 10), ...Array.from({ length: 10 }, (_, i) => ibPost(500 + i, 1, { initial_file_md5: hex(i, "i") }))];
    expect(lookupHashes(page)).toHaveLength(110);
  });

  it("O10.1 · a page of 100 whose initials differ takes two requests", async () => {
    const spy = e621Has(() => false);
    const page = Array.from({ length: 100 }, (_, i) => ibPost(1 + i, 1, i < 10 ? { initial_file_md5: hex(i, "i") } : {}));
    await lookupOnE621(page, { creds: null });
    expect(spy.mock.calls.map((c) => md5Of(c[0]).length)).toEqual([100, 10]);
  });

  it("O10.1 · large and small are left out unless asked, and then only where they differ", () => {
    const p = ibPost(1, 1, { large_file_md5: hex(1, "l"), small_file_md5: hex(1, "s") });
    expect(lookupHashes([p])).toEqual([hex(100)]);
    expect(lookupHashes([p], true)).toEqual([hex(100), hex(1, "l"), hex(1, "s")]);
    expect(lookupHashes([ibPost(2)], true)).toEqual([hex(200)]);
  });

  it("a match on large or small is found only when asked for", async () => {
    const p = ibPost(1, 1, { large_file_md5: hex(1, "l") });
    e621Has((h) => h === hex(1, "l"));
    expect((await lookupOnE621([p], { creds: null })).matches.size).toBe(0);
    expect((await lookupOnE621([p], { creds: null, withLargeSmall: true })).matches.size).toBe(1);
  });

  it("uses the e621 client's lane, never a raw fetch", async () => {
    const spy = e621Has(() => false);
    await lookupOnE621(posts(3), { creds: null, lane: "bg" });
    await lookupOnE621(posts(3), { creds: null });
    expect(spy.mock.calls.map((c) => c[5])).toEqual(["bg", "page"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("through the real client the request is posts.json?tags=md5:… in the lane's pace", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    client.resetLane();
    const starts: number[] = [];
    const fake = vi.fn(async () => {
      starts.push(Date.now());
      return new Response("[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fake);
    const done = lookupOnE621(posts(150), { creds: null });
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    const urls = fake.mock.calls.map((c) => new URL(String((c as unknown[])[0])));
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => u.origin === "https://e621.net" && u.pathname === "/posts.json")).toBe(true);
    expect(urls[0].searchParams.get("tags")).toMatch(/^md5:[0-9a-f]{32}(,[0-9a-f]{32}){99}$/);
    expect(urls[0].searchParams.get("limit")).toBe("320");
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(550); // e621's ≤ 2 req/s
  });

  it("maps each Inkbunny post id to its e621 post; the unmatched are absent", async () => {
    const [a, b, c] = posts(3);
    e621Has((h) => h === hex(100) || h === hex(300));
    const m = (await lookupOnE621([a, b, c], { creds: null })).matches;
    expect([...m.keys()]).toEqual([a.id, c.id]);
    expect(siteOf(m.get(a.id)!)).toBe("e6");
    expect(m.get(b.id)).toBeUndefined();
  });

  it("a page (PostId per page) of a multi-page submission is keyed by its own id", async () => {
    const p = ibPost(5, 3);
    const page2 = p.ib!.pages![2];
    e621Has((h) => h === hex(502));
    const m = (await lookupOnE621([page2], { creds: null })).matches;
    expect(m.get(ibKey(5, 2))).toBeDefined();
    expect(m.get(ibKey(5, 0))).toBeUndefined();
  });

  it("an e621 error leaves those posts unmatched and throws nothing; later batches still run", async () => {
    let n = 0;
    search = vi.spyOn(client, "searchPosts").mockImplementation(async (tags) => {
      if (++n === 1) throw new client.E621Error("Rate limited by e621, slow down", 429);
      return md5Of(tags).map((h, i) => e6Post(7000 + i, h));
    });
    const list = posts(150);
    const { matches: m, failed } = await lookupOnE621(list, { creds: null });
    expect(m.size).toBe(50);
    expect(list.slice(0, 100).some((p) => m.has(p.id))).toBe(false);
    expect(list.slice(100).every((p) => m.has(p.id))).toBe(true);
    // told apart from "e621 has none": the failed batch's posts are listed, the matched ones are not
    expect(list.slice(0, 100).every((p) => failed.has(p.id))).toBe(true);
    expect(list.slice(100).some((p) => failed.has(p.id))).toBe(false);
  });

  it("an abort throws an AbortError, before and during a request", async () => {
    const spy = e621Has(() => false);
    const ctl = new AbortController();
    ctl.abort();
    await expect(lookupOnE621(posts(5), { creds: null, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(spy).not.toHaveBeenCalled();

    search?.mockRestore();
    search = vi.spyOn(client, "searchPosts").mockRejectedValue(new DOMException("The request was cancelled", "AbortError"));
    await expect(lookupOnE621(posts(5), { creds: null })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("two Inkbunny posts with the same hash are asked once and both match", async () => {
    const a = ibPost(1);
    const b = ibPost(2, 1, { full_file_md5: hex(100), initial_file_md5: hex(100) });
    const spy = e621Has((h) => h === hex(100));
    const m = (await lookupOnE621([a, b], { creds: null })).matches;
    expect(spy.mock.calls.flatMap((c) => md5Of(c[0]))).toEqual([hex(100)]);
    expect(m.get(a.id)?.id).toBe(m.get(b.id)?.id);
  });

  it("two e621 posts for one file: the full-hash match wins, then the lower id", async () => {
    const p = ibPost(1, 1, { initial_file_md5: hex(9, "i") });
    search = vi.spyOn(client, "searchPosts").mockResolvedValue([e6Post(50, hex(9, "i")), e6Post(90, hex(100)), e6Post(80, hex(100))]);
    expect((await lookupOnE621([p], { creds: null })).matches.get(p.id)?.id).toBe(e6Id(80));
  });

  it("asks for up to 320 posts a request, so a duplicate md5 isn't cut off, while hashes stay at 100", async () => {
    const spy = e621Has(() => false);
    await lookupOnE621(posts(150), { creds: null });
    expect(spy.mock.calls.every((c) => c[2] === 320 && md5Of(c[0]).length <= 100)).toBe(true);
  });

  it("item 5 · a reply cut off at 320 doesn't count its unmatched hashes as 'not on e621'", async () => {
    const list = posts(5);
    search = vi.spyOn(client, "searchPosts").mockResolvedValue(Array.from({ length: 320 }, (_, i) => e6Post(1000 + i, hex(50000 + i))));
    const { matches, failed } = await lookupOnE621(list, { creds: null });
    expect(matches.size).toBe(0);
    expect(list.every((p) => failed.has(p.id))).toBe(true);
    search.mockResolvedValue([]);
    expect((await lookupOnE621(list, { creds: null })).failed.size).toBe(0);
  });

  it("an aborted signal throws even when there is nothing to ask", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(lookupOnE621([], { creds: null, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("a malformed e621 post is skipped and nothing throws out of the lookup", async () => {
    const p = ibPost(1);
    const bad = (id: number) => ({ ...e6Post(1, hex(100)), id } as never as Post);
    search = vi.spyOn(client, "searchPosts").mockResolvedValue([bad(-5), { id: "x", files: null } as never, bad(0), e6Post(60, hex(100))]);
    expect((await lookupOnE621([p], { creds: null })).matches.get(p.id)?.id).toBe(e6Id(60));
    search.mockResolvedValue([bad(Number.NaN)]);
    expect((await lookupOnE621([p], { creds: null })).matches.size).toBe(0);
  });

  it("asks for nothing when there is nothing to ask, and ignores e621 posts it was handed", async () => {
    const spy = e621Has(() => true);
    expect((await lookupOnE621([], { creds: null })).matches.size).toBe(0);
    expect((await lookupOnE621([e6Post(1, hex(1))], { creds: null })).matches.size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("matched posts gain e621 tags and the e621 heart (S3)", () => {
  const ib = ibPost(1);
  const e6 = e6Post(4242, hex(100), { artist: ["some_artist"], general: ["fox", "gore"], species: ["canine"] });

  it("keeps the Inkbunny post's id and shape; adds e621's tags and the id the heart acts on", () => {
    const b = bridgePost(ib, e6)!;
    expect(b.e6Id).toBe(e6Id(4242));
    expect(b.post.id).toBe(ib.id);
    expect(siteOf(b.post)).toBe("ib");
    expect(b.post.ib).toMatchObject({ ...ib.ib, e6Id: e6Id(4242) });
    expect(b.post.files).toBe(ib.files);
    expect(b.post.tags.general).toEqual(expect.arrayContaining(["red_fox", "digital_art", "fox", "gore"]));
    expect(b.post.tags.species).toEqual(["canine"]);
    expect(b.post.tags.artist).toEqual(["some_artist"]); // Inkbunny's own artist and e621's agree: once
    expect(ib.tags.general).toEqual(["red_fox", "digital_art"]); // the input is not changed
  });

  it("a blacklisted e621 tag hides the matched Inkbunny post, and only once it is matched", () => {
    const rules = parseBlacklist("gore\nspecies_that_isnt_there");
    expect(blacklistedBy(rules, ib)).toBeNull();
    expect(blacklistedBy(rules, bridgePost(ib, e6)!.post)?.line).toBe("gore");
    // a species tag from e621 is matched too, and an exclusion still spares it
    expect(blacklistedBy(parseBlacklist("canine"), bridgePost(ib, e6)!.post)).not.toBeNull();
    expect(blacklistedBy(parseBlacklist("gore -canine"), bridgePost(ib, e6)!.post)).toBeNull();
  });

  it("Inkbunny's own facts still apply after matching: the ib: artist rule and e621-only metatags", () => {
    const b = bridgePost(ib, e6)!.post;
    expect(blacklistedBy(parseBlacklist("ib:some_artist"), b)).not.toBeNull();
    expect(blacklistedBy(parseBlacklist("id:4242"), b)).toBeNull(); // the heart's id is not the post's id
    expect(blacklistedBy(parseBlacklist("score:>0"), b)).toBeNull();
  });

  it("B1 · takes the stricter rating, so rating:e hides an Inkbunny copy that e621 rates explicit", () => {
    const explicit = e6Post(4242, hex(100), { general: ["fox"] }, { rating: "e" });
    expect(ib.rating).toBe("s");
    const b = bridgePost(ib, explicit)!.post;
    expect(b.rating).toBe("e");
    expect(blacklistedBy(parseBlacklist("rating:e"), ib)).toBeNull();
    expect(blacklistedBy(parseBlacklist("rating:e"), b)?.line).toBe("rating:e");
    // never softer: an Inkbunny post rated e stays e when e621 says s
    const hard = ibPost(2, 1);
    hard.rating = "e";
    expect(bridgePost(hard, e6Post(1, hex(1), {}, { rating: "s" }))!.post.rating).toBe("e");
    expect(bridgePost(ib, e6Post(1, hex(1), {}, { rating: "q" }))!.post.rating).toBe("q");
  });

  it("B2 · the e621 id is kept on the post (ib.e6Id), so it survives JSON", () => {
    const b = bridgePost(ib, e6)!;
    expect(b.post.ib!.e6Id).toBe(e6Id(4242));
    expect(JSON.parse(JSON.stringify(b.post)).ib.e6Id).toBe(4242);
    expect(ib.ib!.e6Id).toBeUndefined();
  });

  it("B2 · every page carries e621's tags, rating and id where it matched; the others stay as they were", () => {
    const comic = ibPost(7, 3);
    const m0 = e6Post(10, hex(700), { general: ["gore"] }, { rating: "e" });
    const m2 = e6Post(30, hex(702), { species: ["canine"] });
    const matches = new Map<Post["id"], Post>([
      [comic.ib!.pages![0].id, m0],
      [comic.ib!.pages![2].id, m2],
    ]);
    const out = bridgePosts([comic], matches)[0];
    const [p0, p1, p2] = out.ib!.pages!;
    expect(out.tags.general).toContain("gore");
    expect(p0.tags.general).toContain("gore");
    expect(p0.ib!.e6Id).toBe(e6Id(10));
    expect(p0.rating).toBe("e");
    expect(p1).toBe(comic.ib!.pages![1]);
    expect(p2.tags.species).toEqual(["canine"]);
    expect(p2.ib!.e6Id).toBe(e6Id(30));
    expect(blacklistedBy(parseBlacklist("canine"), p2)).not.toBeNull();
    expect(comic.ib!.pages![0].tags.general).not.toContain("gore");
  });

  it("refuses a pairing that isn't an Inkbunny post with an e621 one", () => {
    expect(bridgePost(e6, e6)).toBeNull();
    expect(bridgePost(ib, ib)).toBeNull();
  });

  it("bridgePosts swaps in only the matched ones, keeping order", () => {
    const [a, b] = posts(2);
    const out = bridgePosts([a, b], new Map<Post["id"], Post>([[b.id, e6]]));
    expect(out[0]).toBe(a);
    expect(out[1].tags.general).toContain("gore");
    expect(out.map((p) => p.id)).toEqual([a.id, b.id]);
  });
});

describe("Inkbunny favorites into For You, through matched e621 posts only (S3)", () => {
  it("gives the matched e621 ids, once each, in the favorites' order; the unmatched give nothing", () => {
    const [a, b, c, d] = posts(4);
    const matches = new Map<Post["id"], Post>([
      [a.id, e6Post(30, hex(100))],
      [c.id, e6Post(10, hex(300))],
      [d.id, e6Post(30, hex(100))], // the same e621 post twice
    ]);
    expect(forYouIdsFromIbFavorites([a, b, c, d], matches)).toEqual([e6Id(30), e6Id(10)]);
    expect(forYouIdsFromIbFavorites([b], matches)).toEqual([]);
    expect(forYouIdsFromIbFavorites([a], new Map())).toEqual([]);
  });

  it("item 7 · an e621 post whose id isn't a positive whole number gives nothing", () => {
    const [a] = posts(1);
    const odd = (id: number) => ({ ...e6Post(1, hex(100)), id }) as never as Post;
    for (const id of [0, -4, 1.5, Number.NaN]) expect(forYouIdsFromIbFavorites([a], new Map<Post["id"], Post>([[a.id, odd(id)]]))).toEqual([]);
    expect(bridgePost(a, odd(2.5))).toBeNull();
  });

  it("never lets an Inkbunny id through, whatever the map holds", () => {
    const [a] = posts(1);
    expect(forYouIdsFromIbFavorites([a], new Map<Post["id"], Post>([[a.id, a]]))).toEqual([]);
    expect(forYouIdsFromIbFavorites([e6Post(5, hex(5))], new Map())).toEqual([]);
  });
});
