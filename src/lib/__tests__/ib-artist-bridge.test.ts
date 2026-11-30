import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Inkbunny artist → e621 artist (PLAN P11, O11.1). bigStorage is an in-memory fake; no request leaves the process. */
const store = new Map<string, unknown>();
vi.mock("@/lib/bigStorage", () => ({
  bigStorage: {
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => (store.set(k, v), true),
    del: async (k: string) => void store.delete(k),
  },
}));

import {
  ARTIST_CACHE_CAP,
  ARTIST_PAGE,
  ARTIST_TTL_MS,
  bridgeArtist,
  resetArtistBridge,
  UNAVAILABLE_MS,
  urlPattern,
  validE6TagName,
  validIbName,
  type ArtistRow,
  type ArtistSearch,
} from "@/lib/ib/artistBridge";

const DAY = 24 * 60 * 60 * 1000;
const KEY = (n: string) => `e6ss:v1:ib-artist-bridge:${n}`;
const shouk: ArtistRow = { id: 12, name: "shouk", is_active: true, urls: [{ url: "http://www.inkbunny.net/shouk", normalized_url: "http://inkbunny.net/shouk/", is_active: true }] };
let t = 1_700_000_000_000;
const now = () => t;
const finder = (rows: ArtistRow[]) => vi.fn<ArtistSearch>(async () => rows);
const link = (id: number, name: string, url: string): ArtistRow => ({ id, name, urls: [{ url }] });
const artistKeys = () => [...store.keys()].filter((k) => k.startsWith("e6ss:v1:ib-artist-bridge:"));

beforeEach(() => {
  store.clear();
  resetArtistBridge();
  t = 1_700_000_000_000;
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled(); // the e621 client's call is the only way out, and it is a fake here
  vi.unstubAllGlobals();
});

describe("O11.1: the artist bridge", () => {
  it("O11.1 · finds the e621 artist by the link, ignoring case (www.inkbunny.net/shouk for \"Shouk\")", async () => {
    const search = finder([shouk]);
    expect(await bridgeArtist("Shouk", search, { now })).toEqual({ kind: "match", name: "shouk", id: 12 });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toBe("*inkbunny.net/Shouk*");
    expect(search.mock.calls[0][1].limit).toBe(ARTIST_PAGE);
  });

  it("O11.1 · cached a week in bigStorage: a second ask inside the week sends nothing", async () => {
    const search = finder([shouk]);
    await bridgeArtist("Shouk", search, { now });
    t += 7 * DAY - 1;
    expect(await bridgeArtist("shouk", search, { now })).toEqual({ kind: "match", name: "shouk", id: 12 }); // the name's case doesn't split the cache
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("O11.1 · after a week it asks again", async () => {
    const search = finder([shouk]);
    await bridgeArtist("Shouk", search, { now });
    t += ARTIST_TTL_MS;
    await bridgeArtist("Shouk", search, { now });
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("O11.1 · a miss is cached too, so it isn't asked again inside the week", async () => {
    const search = finder([]);
    expect((await bridgeArtist("Nobody", search, { now })).kind).toBe("guess");
    t += 6 * DAY;
    expect((await bridgeArtist("Nobody", search, { now })).kind).toBe("guess");
    expect(search).toHaveBeenCalledTimes(1);
    t += 2 * DAY;
    await bridgeArtist("Nobody", search, { now });
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("O11.1 · a miss is a same-name suggestion that needs the user's confirmation, never a match", async () => {
    const r = await bridgeArtist("Some_Fan", finder([]), { now });
    expect(r).toEqual({ kind: "guess", name: "some_fan", needsConfirm: true });
    expect(r).not.toHaveProperty("id");
  });
});

describe("what counts as a match (fails closed)", () => {
  it("A1 · a row with no readable links is never a match", async () => {
    for (const row of [{ id: 1, name: "shouk" }, { id: 1, name: "shouk", urls: [] }, { id: 1, name: "shouk", urls: [{}] }] as ArtistRow[]) {
      resetArtistBridge();
      store.clear();
      expect(await bridgeArtist("shouk", finder([row]), { now }), JSON.stringify(row)).toEqual({ kind: "guess", name: "shouk", needsConfirm: true });
    }
  });

  it("a row that only looks alike (inkbunny.net/shouk2, another host) is a miss", async () => {
    const lookalike: ArtistRow = { id: 1, name: "shouk2", urls: [{ url: "https://inkbunny.net/shouk2" }, { url: "https://example.com/inkbunny.net/shouk" }] };
    expect((await bridgeArtist("shouk", finder([lookalike]), { now })).kind).toBe("guess");
  });

  it("reads the normalized link when there is one (e621 lowercases the host, one trailing slash), else the raw one", async () => {
    const viaNormal: ArtistRow = { id: 3, name: "shouk_x", urls: [{ url: "https://x.invalid/a" }, { url: "inkbunny.net/x", normalized_url: "http://inkbunny.net/shouk/" }] };
    const other: ArtistRow = link(2, "other", "https://inkbunny.net/shouker");
    expect(await bridgeArtist("shouk", finder([other, viaNormal]), { now })).toEqual({ kind: "match", name: "shouk_x", id: 3 });
  });

  it("A7 · several rows linking to the name: the one named like the artist wins; none named so is a guess", async () => {
    const a = link(1, "shouk_old", "https://inkbunny.net/shouk");
    const b = link(2, "SHOUK", "https://inkbunny.net/shouk/");
    expect(await bridgeArtist("Shouk", finder([a, b]), { now })).toEqual({ kind: "match", name: "SHOUK", id: 2 });
    resetArtistBridge();
    store.clear();
    expect((await bridgeArtist("Shouk", finder([a, link(3, "shouk_new", "https://inkbunny.net/shouk")]), { now })).kind).toBe("guess");
  });

  it("A6 · an e621 name that isn't a valid tag name is a miss", async () => {
    for (const name of ["-shouk", "~shouk", ":shouk", "sh ouk", "sh,ouk", "sh*ouk", ""]) {
      resetArtistBridge();
      store.clear();
      expect((await bridgeArtist("shouk", finder([link(1, name, "https://inkbunny.net/shouk")]), { now })).kind, JSON.stringify(name)).toBe("guess");
    }
    expect(["shouk", "a_(artist)", "x-y"].every(validE6TagName)).toBe(true);
  });
});

describe("A2: a full page may hide the real artist", () => {
  const crowd = (n: number): ArtistRow[] => Array.from({ length: n }, (_, i) => link(100 + i, `sam${i}`, `https://inkbunny.net/sam${i}x`));

  it("asks again exactly before caching a miss, and finds the real one", async () => {
    const real = link(5, "sam", "https://inkbunny.net/sam");
    const search = vi.fn<ArtistSearch>(async (pattern) => (pattern === "*inkbunny.net/sam*" ? crowd(ARTIST_PAGE) : pattern === "*inkbunny.net/sam" ? [real] : []));
    expect(await bridgeArtist("sam", search, { now })).toEqual({ kind: "match", name: "sam", id: 5 });
    expect(search.mock.calls.map((c) => c[0])).toEqual(["*inkbunny.net/sam*", "*inkbunny.net/sam"]);
  });

  it("tries the trailing-slash form too, then caches the miss", async () => {
    const real = link(5, "sam", "https://inkbunny.net/sam/");
    const search = vi.fn<ArtistSearch>(async (pattern) => (pattern === "*inkbunny.net/sam*" ? crowd(ARTIST_PAGE) : pattern === "*inkbunny.net/sam/" ? [real] : []));
    expect((await bridgeArtist("sam", search, { now })).kind).toBe("match");
    expect(search).toHaveBeenCalledTimes(3);

    resetArtistBridge();
    store.clear();
    const none = vi.fn<ArtistSearch>(async (pattern) => (pattern === "*inkbunny.net/sam*" ? crowd(ARTIST_PAGE) : []));
    expect((await bridgeArtist("sam", none, { now })).kind).toBe("guess");
    expect(none).toHaveBeenCalledTimes(3);
    await bridgeArtist("sam", none, { now });
    expect(none).toHaveBeenCalledTimes(3); // the miss is cached
  });

  it("a page that isn't full is answered by the first search", async () => {
    const search = finder(crowd(ARTIST_PAGE - 1));
    expect((await bridgeArtist("sam", search, { now })).kind).toBe("guess");
    expect(search).toHaveBeenCalledTimes(1);
  });
});

describe("failures, and many cards asking at once", () => {
  it("A3 · 30 concurrent asks send one search", async () => {
    let release!: (r: ArtistRow[]) => void;
    const search = vi.fn<ArtistSearch>(() => new Promise<ArtistRow[]>((r) => (release = r)));
    const all = Promise.all(Array.from({ length: 30 }, () => bridgeArtist("Shouk", search, { now })));
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    release([shouk]);
    const out = await all;
    expect(search).toHaveBeenCalledTimes(1);
    expect(out.every((r) => r.kind === "match")).toBe(true);
  });

  it("A3 · after an error nothing is retried for a minute, then it is", async () => {
    const down = vi.fn<ArtistSearch>(async () => {
      throw new Error("e621 returned HTTP 429");
    });
    expect(await bridgeArtist("Shouk", down, { now })).toEqual({ kind: "unavailable" });
    t += UNAVAILABLE_MS - 1;
    expect(await bridgeArtist("Shouk", down, { now })).toEqual({ kind: "unavailable" });
    expect(down).toHaveBeenCalledTimes(1);
    t += 1;
    await bridgeArtist("Shouk", finder([shouk]), { now });
    expect(artistKeys().length).toBeGreaterThan(0);
  });

  it("an error is never cached; an abort throws and isn't remembered", async () => {
    const down = vi.fn<ArtistSearch>(async () => {
      throw new Error("e621 returned HTTP 500");
    });
    await bridgeArtist("Shouk", down, { now });
    expect(store.size).toBe(0);
    resetArtistBridge();
    const gone = vi.fn<ArtistSearch>(async () => {
      throw new DOMException("The request was cancelled", "AbortError");
    });
    await expect(bridgeArtist("Shouk", gone, { now })).rejects.toMatchObject({ name: "AbortError" });
    expect(store.size).toBe(0);
    expect(await bridgeArtist("Shouk", finder([shouk]), { now })).toMatchObject({ kind: "match" });
  });

  it("A5 · a reply that isn't a list is unavailable, and nothing throws", async () => {
    for (const bad of [undefined, null, { artists: [] }, "no"]) {
      resetArtistBridge();
      const search = vi.fn(async () => bad) as unknown as ArtistSearch;
      expect(await bridgeArtist("Shouk", search, { now })).toEqual({ kind: "unavailable" });
    }
    expect(store.size).toBe(0);
    // a row of the wrong shape inside a list is just not a match
    resetArtistBridge();
    expect((await bridgeArtist("Shouk", finder([null, 7, { id: "x" }] as never), { now })).kind).toBe("guess");
  });
});

describe("A4: the cache follows ENGINEERING §6", () => {
  it("stores {at, data} under e6ss:v1:ib-artist-bridge:<lowercased name>", async () => {
    await bridgeArtist("Shouk", finder([shouk]), { now });
    expect(store.get(KEY("shouk"))).toEqual({ at: t, data: { hit: { id: 12, name: "shouk" } } });
    await bridgeArtist("Nobody", finder([]), { now });
    expect(store.get(KEY("nobody"))).toEqual({ at: t, data: { hit: null } });
  });

  it("a cached value of the wrong shape is a miss and is fetched again", async () => {
    const bad: unknown[] = ["x", 5, {}, { at: "now", data: { hit: null } }, { at: t, data: {} }, { at: t, data: { hit: { id: "1", name: "a" } } }, { at: t, data: { hit: { id: 1, name: "a b" } } }, { at: t, data: { hit: 5 } }];
    for (const v of bad) {
      resetArtistBridge();
      store.set(KEY("shouk"), v);
      const search = finder([shouk]);
      expect(await bridgeArtist("shouk", search, { now }), JSON.stringify(v)).toMatchObject({ kind: "match", id: 12 });
      expect(search).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps 500 artists at most, the oldest out", async () => {
    const search = finder([]);
    for (let i = 0; i < ARTIST_CACHE_CAP + 3; i++) await bridgeArtist(`n${i}`, search, { now });
    expect(artistKeys().filter((k) => !k.endsWith("index"))).toHaveLength(ARTIST_CACHE_CAP);
    expect(store.has(KEY("n0"))).toBe(false);
    expect(store.has(KEY("n2"))).toBe(false);
    expect(store.has(KEY("n3"))).toBe(true);
    expect(store.has(KEY(`n${ARTIST_CACHE_CAP + 2}`))).toBe(true);
  });
});

describe("the name can't widen the search or break the URL", () => {
  it.each(["a*", "*", "a/b", "a?b", "a&b=c", "a b", "a%2Fb", "../x", "a\\b", "a#b", "", "x".repeat(41), "é", "a\nb"])("sends nothing for %j", async (name) => {
    const search = finder([shouk]);
    expect(await bridgeArtist(name, search, { now })).toEqual({ kind: "invalid" });
    expect(search).not.toHaveBeenCalled();
    expect(urlPattern(name)).toBeNull();
    expect(store.size).toBe(0);
  });

  it("allows what Inkbunny allows: letters, digits, _ and -", () => {
    expect(["Shouk", "some_fan", "a-b", "X9"].every(validIbName)).toBe(true);
    expect(urlPattern("a-b")).toBe("*inkbunny.net/a-b*");
  });
});
