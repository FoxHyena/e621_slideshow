import { beforeEach, describe, expect, it, vi } from "vitest";

/** Inkbunny artist → e621 artist (PLAN P11, O11.1). bigStorage is an in-memory fake; no request leaves the process. */
const store = new Map<string, unknown>();
vi.mock("@/lib/bigStorage", () => ({
  bigStorage: {
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => (store.set(k, v), true),
    del: async (k: string) => void store.delete(k),
  },
}));

import { ARTIST_TTL_MS, bridgeArtist, urlPattern, validIbName, type ArtistRow, type ArtistSearch } from "@/lib/ib/artistBridge";

const DAY = 24 * 60 * 60 * 1000;
const shouk: ArtistRow = { id: 12, name: "shouk", urls: [{ url: "http://www.inkbunny.net/shouk", normalized_url: "http://inkbunny.net/shouk/" }] };
let t = 1_700_000_000_000;
const now = () => t;
const finder = (rows: ArtistRow[]) => vi.fn<ArtistSearch>(async () => rows);

beforeEach(() => {
  store.clear();
  t = 1_700_000_000_000;
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});

describe("O11.1: the artist bridge", () => {
  it("O11.1 · finds the e621 artist by the link, ignoring case (www.inkbunny.net/shouk for \"Shouk\")", async () => {
    const search = finder([shouk]);
    expect(await bridgeArtist("Shouk", search, { now })).toEqual({ kind: "match", name: "shouk", id: 12 });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toBe("*inkbunny.net/Shouk*");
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

  it("a row that only looks alike (inkbunny.net/shouk2, another host) is a miss", async () => {
    const lookalike: ArtistRow = { id: 1, name: "shouk2", urls: [{ url: "https://inkbunny.net/shouk2" }, { url: "https://example.com/inkbunny.net/shouk" }] };
    expect((await bridgeArtist("shouk", finder([lookalike]), { now })).kind).toBe("guess");
  });

  it("picks the right row among several, from either shape of its links", async () => {
    const other: ArtistRow = { id: 2, name: "other", urls: [{ url: "https://inkbunny.net/shouker" }] };
    const viaString: ArtistRow = { id: 3, name: "shouk_x", url_string: "https://x.invalid/a\nhttps://inkbunny.net/Shouk" };
    expect(await bridgeArtist("shouk", finder([other, viaString]), { now })).toEqual({ kind: "match", name: "shouk_x", id: 3 });
  });

  it("an e621 error is not cached and says unavailable; an abort throws", async () => {
    const down = vi.fn<ArtistSearch>(async () => {
      throw new Error("e621 returned HTTP 500");
    });
    expect(await bridgeArtist("Shouk", down, { now })).toEqual({ kind: "unavailable" });
    expect(store.size).toBe(0);
    const gone = vi.fn<ArtistSearch>(async () => {
      throw new DOMException("The request was cancelled", "AbortError");
    });
    await expect(bridgeArtist("Shouk", gone, { now })).rejects.toMatchObject({ name: "AbortError" });
    expect(store.size).toBe(0);
    expect(await bridgeArtist("Shouk", finder([shouk]), { now })).toMatchObject({ kind: "match" });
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
