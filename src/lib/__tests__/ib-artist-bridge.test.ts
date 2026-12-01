import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Inkbunny artist → e621 artist (PLAN P11, O11.1). bigStorage is an in-memory fake; no request leaves the process. */
const h = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  unreadableIndex: false,
  deleted: [] as string[],
  failSet: false,
  failIndexSet: false,
  hangGet: false,
  throwIndexRead: false,
  gate: null as Promise<void> | null,
  hangNextSet: false,
  afterGet: null as ((k: string) => void) | null,
  inside: false,
  /** was the index touched inside the lock? one entry per index read or write */
  indexLog: [] as boolean[],
}));
const store = h.store;
vi.mock("@/lib/bigStorage", () => ({
  bigStorage: {
    get: async (k: string) => {
      if (h.hangGet) return new Promise(() => undefined);
      const v = store.get(k);
      h.afterGet?.(k);
      return v;
    },
    getChecked: async (k: string) => {
      const index = k.endsWith("-index");
      if (index) h.indexLog.push(h.inside);
      if (index && h.throwIndexRead) throw new Error("index read blew up");
      return index && h.unreadableIndex ? { ok: false } : { ok: true, value: store.get(k) };
    },
    set: async (k: string, v: unknown) => {
      if (h.gate) await h.gate;
      if (h.hangNextSet) {
        h.hangNextSet = false;
        return new Promise<boolean>(() => undefined);
      }
      const index = k.endsWith("-index");
      if (index) h.indexLog.push(h.inside);
      if ((h.failSet && !index) || (h.failIndexSet && index)) return false;
      store.set(k, v);
      return true;
    },
    del: async (k: string) => {
      h.deleted.push(k);
      store.delete(k);
    },
  },
}));

import {
  ARTIST_CACHE_CAP,
  ARTIST_INDEX_KEY,
  ARTIST_LOCK,
  DISK_WAIT_MS,
  LOCK_WAIT_MS,
  artistCacheIdle,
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
const idle = artistCacheIdle;

beforeEach(async () => {
  await artistCacheIdle();
  store.clear();
  Object.assign(h, { unreadableIndex: false, failSet: false, failIndexSet: false, hangGet: false, throwIndexRead: false, gate: null, inside: false, hangNextSet: false, afterGet: null });
  h.deleted.length = 0;
  h.indexLog.length = 0;
  resetArtistBridge();
  t = 1_700_000_000_000;
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});
afterEach(() => {
  vi.useRealTimers();
  expect(fetch).not.toHaveBeenCalled(); // the e621 client's call is the only way out, and it is a fake here
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it("O11.1 · the cache is in bigStorage: a fresh page load (memory gone) still doesn't ask", async () => {
    const search = finder([shouk]);
    await bridgeArtist("Shouk", search, { now });
    await idle();
    resetArtistBridge();
    expect(await bridgeArtist("Shouk", search, { now })).toMatchObject({ kind: "match", id: 12 });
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
  });

  it("item 2 · a name that is the artist's but for a trailing _(artist) beats the others", async () => {
    const tagged = link(1, "sam_(artist)", "https://inkbunny.net/sam");
    const other = link(2, "sam_x", "https://inkbunny.net/sam/");
    expect(await bridgeArtist("Sam", finder([other, tagged]), { now })).toEqual({ kind: "match", name: "sam_(artist)", id: 1 });
  });

  it("item 2 · still ambiguous: a guess that needs confirming and lists the candidates; cached as ambiguous, not as a plain miss", async () => {
    const rows = [link(1, "shouk_old", "https://inkbunny.net/shouk"), link(3, "shouk_new", "https://inkbunny.net/shouk")];
    const search = finder(rows);
    const r = await bridgeArtist("Shouk", search, { now });
    expect(r).toEqual({ kind: "guess", name: "shouk", needsConfirm: true, candidates: [{ id: 1, name: "shouk_old" }, { id: 3, name: "shouk_new" }] });
    await idle();
    expect(store.get(KEY("shouk"))).toEqual({ at: t, data: { hit: null, candidates: [{ id: 1, name: "shouk_old" }, { id: 3, name: "shouk_new" }] } });
    resetArtistBridge();
    expect(await bridgeArtist("Shouk", search, { now })).toEqual(r); // from storage
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("item 4 · an inactive artist or an inactive link never counts", async () => {
    const deadArtist: ArtistRow = { ...link(1, "shouk", "https://inkbunny.net/shouk"), is_active: false };
    const deadLink: ArtistRow = { id: 2, name: "shouk2", urls: [{ url: "https://inkbunny.net/shouk", is_active: false }] };
    expect((await bridgeArtist("shouk", finder([deadArtist, deadLink]), { now })).kind).toBe("guess");
  });

  it("item 4 · a lone row named differently on a full page is checked with the exact patterns first", async () => {
    const odd = link(9, "odd_name", "https://inkbunny.net/sam");
    const real = link(5, "sam", "https://inkbunny.net/sam");
    const crowd = Array.from({ length: ARTIST_PAGE - 1 }, (_, i) => link(100 + i, `x${i}`, `https://inkbunny.net/sam${i}x`));
    const search = vi.fn<ArtistSearch>(async (p) => (p === "*inkbunny.net/sam*" ? [odd, ...crowd] : p === "*inkbunny.net/sam" ? [real] : []));
    expect(await bridgeArtist("sam", search, { now })).toMatchObject({ kind: "match", id: 5 });
    // on a short page the lone row is taken as it is
    resetArtistBridge();
    store.clear();
    const short = finder([odd]);
    expect(await bridgeArtist("sam", short, { now })).toMatchObject({ kind: "match", id: 9 });
    expect(short).toHaveBeenCalledTimes(1);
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

  it("item 6 · a lone row whose name is only the artist's name plus _(artist) still gets the exact searches on a full page", async () => {
    const tagged = link(9, "sam_(artist)", "https://inkbunny.net/sam");
    const crowd = Array.from({ length: ARTIST_PAGE - 1 }, (_, i) => link(100 + i, `x${i}`, `https://inkbunny.net/sam${i}x`));
    const search = vi.fn<ArtistSearch>(async (p) => (p === "*inkbunny.net/sam*" ? [tagged, ...crowd] : []));
    expect(await bridgeArtist("sam", search, { now })).toMatchObject({ kind: "match", id: 9 }); // nothing better found: kept
    expect(search.mock.calls.map((c) => c[0])).toEqual(["*inkbunny.net/sam*", "*inkbunny.net/sam", "*inkbunny.net/sam/"]);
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
    await idle();
    expect(artistKeys().length).toBeGreaterThan(0);
  });

  it("an error is never cached; an AbortError from the client itself is just unavailable", async () => {
    const down = vi.fn<ArtistSearch>(async () => {
      throw new Error("e621 returned HTTP 500");
    });
    await bridgeArtist("Shouk", down, { now });
    expect(store.size).toBe(0);
    resetArtistBridge();
    const gone = vi.fn<ArtistSearch>(async () => {
      throw new DOMException("The request was cancelled", "AbortError");
    });
    // the client's own timeout looks like an abort, but the caller didn't abort: e621 isn't answering
    expect(await bridgeArtist("Shouk", gone, { now })).toEqual({ kind: "unavailable" });
    expect(gone).toHaveBeenCalledTimes(1);
    expect(await bridgeArtist("Shouk", gone, { now })).toEqual({ kind: "unavailable" });
    expect(gone).toHaveBeenCalledTimes(1); // not retried for a minute
    expect(store.size).toBe(0);
    resetArtistBridge();
    expect(await bridgeArtist("Shouk", finder([shouk]), { now })).toMatchObject({ kind: "match" });
  });

  it("the 'couldn't ask' marks don't pile up: expired ones go when a new one is made", async () => {
    const down = vi.fn<ArtistSearch>(async () => {
      throw new Error("e621 returned HTTP 500");
    });
    for (let i = 0; i < 250; i++) await bridgeArtist(`u${i}`, down, { now });
    expect(down).toHaveBeenCalledTimes(250);
    // the oldest marks were let go (cap 200), so the first name is asked again; the latest is still held
    await bridgeArtist("u0", down, { now });
    await bridgeArtist("u249", down, { now });
    expect(down).toHaveBeenCalledTimes(251);
    t += UNAVAILABLE_MS + 1;
    await bridgeArtist("u249", down, { now });
    expect(down).toHaveBeenCalledTimes(252);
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
    await idle();
    expect(store.get(KEY("shouk"))).toEqual({ at: t, data: { hit: { id: 12, name: "shouk" } } });
    await bridgeArtist("Nobody", finder([]), { now });
    await idle();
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

  it("keeps 500 artists at most, the oldest out; the index is as long", async () => {
    const search = finder([]);
    for (let i = 0; i < ARTIST_CACHE_CAP + 3; i++) await bridgeArtist(`n${i}`, search, { now });
    await idle();
    expect(artistKeys()).toHaveLength(ARTIST_CACHE_CAP);
    expect((store.get(ARTIST_INDEX_KEY) as string[]).length).toBe(ARTIST_CACHE_CAP);
    expect(store.has(KEY("n0"))).toBe(false);
    expect(store.has(KEY("n2"))).toBe(false);
    expect(store.has(KEY("n3"))).toBe(true);
    expect(store.has(KEY(`n${ARTIST_CACHE_CAP + 2}`))).toBe(true);
  });

  it("item 3 · an index that can't be read evicts nothing and is left alone", async () => {
    const old = Array.from({ length: ARTIST_CACHE_CAP }, (_, i) => KEY(`old${i}`));
    for (const k of old) store.set(k, { at: t, data: { hit: null } });
    store.set(ARTIST_INDEX_KEY, old);
    h.unreadableIndex = true;
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(h.deleted).toEqual([]);
    expect(store.get(ARTIST_INDEX_KEY)).toEqual(old);
    expect(store.has(KEY("fresh"))).toBe(false); // an entry nobody could index would be orphaned
  });

  it("item 3 · an index that isn't a list is treated as unknown: started afresh, nothing evicted", async () => {
    store.set(KEY("keepme"), { at: t, data: { hit: null } });
    store.set(ARTIST_INDEX_KEY, { not: "a list" });
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(h.deleted).toEqual([]);
    expect(store.get(ARTIST_INDEX_KEY)).toEqual([KEY("fresh")]);
    expect(store.has(KEY("keepme"))).toBe(true);
  });

  it("item 3 · an index naming keys that aren't this cache's never gets them deleted", async () => {
    const foreign = ["e6ss:v1:prefs", "e6ss:v1:ib-creds"];
    store.set("e6ss:v1:prefs", "mine");
    store.set(ARTIST_INDEX_KEY, [...foreign, ...Array.from({ length: ARTIST_CACHE_CAP }, (_, i) => KEY(`o${i}`))]);
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(store.get("e6ss:v1:prefs")).toBe("mine");
    expect(h.deleted.every((k) => k.startsWith("e6ss:v1:ib-artist-bridge:"))).toBe(true);
    expect((store.get(ARTIST_INDEX_KEY) as string[]).length).toBeLessThanOrEqual(ARTIST_CACHE_CAP);
  });

  it("item 3/9 · the index is read and written inside a Web Lock when the browser has them", async () => {
    const request = vi.fn(async (_name: string, _opts: unknown, fn: () => Promise<unknown>) => {
      h.inside = true;
      try {
        return await fn();
      } finally {
        h.inside = false;
      }
    });
    vi.stubGlobal("navigator", { locks: { request } });
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(request).toHaveBeenCalledWith(ARTIST_LOCK, expect.objectContaining({ signal: expect.any(AbortSignal) }), expect.any(Function));
    expect(h.indexLog.length).toBeGreaterThanOrEqual(2);
    expect(h.indexLog.every(Boolean)).toBe(true);
    expect(store.get(ARTIST_INDEX_KEY)).toEqual([KEY("fresh")]);
  });

  it("item 1 · navigator.locks throwing when read: the write still lands, in this tab", async () => {
    vi.stubGlobal("navigator", {
      get locks(): never {
        throw new DOMException("denied", "SecurityError");
      },
    });
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(store.get(ARTIST_INDEX_KEY)).toEqual([KEY("fresh")]);
  });

  it("item 1 · request throwing: the write still lands, once", async () => {
    vi.stubGlobal("navigator", { locks: { request: () => { throw new Error("no locks here"); } } });
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(store.get(ARTIST_INDEX_KEY)).toEqual([KEY("fresh")]);
    expect(h.indexLog).toHaveLength(2); // one read, one write
  });

  it("item 1 · a lock that is never granted: after the wait the write lands without it", async () => {
    vi.useFakeTimers();
    const request = vi.fn((_n: string, o: { signal: AbortSignal }) => new Promise<never>((_, rej) => o.signal.addEventListener("abort", () => rej(new DOMException("timed out", "AbortError")))));
    vi.stubGlobal("navigator", { locks: { request } });
    await bridgeArtist("fresh", finder([]), { now });
    await vi.advanceTimersByTimeAsync(LOCK_WAIT_MS - 1);
    expect(store.has(ARTIST_INDEX_KEY)).toBe(false); // still waiting for the lock
    await vi.advanceTimersByTimeAsync(1);
    await idle();
    expect(store.get(ARTIST_INDEX_KEY)).toEqual([KEY("fresh")]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("item 1 · the work itself failing inside the lock is not run a second time", async () => {
    const request = vi.fn(async (_n: string, _o: unknown, fn: () => Promise<unknown>) => fn());
    vi.stubGlobal("navigator", { locks: { request } });
    h.throwIndexRead = true;
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(h.indexLog).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("item 2 · a disk read that never answers is a miss after DISK_WAIT_MS, and the ask goes on", async () => {
    vi.useFakeTimers();
    h.hangGet = true;
    const search = finder([shouk]);
    const p = bridgeArtist("Shouk", search, { now });
    await vi.advanceTimersByTimeAsync(DISK_WAIT_MS - 1);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ kind: "match" });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("item 5 · an entry that can't be written isn't indexed; an index that can't be written drops nothing", async () => {
    h.failSet = true;
    await bridgeArtist("fresh", finder([]), { now });
    await idle();
    expect(store.has(ARTIST_INDEX_KEY)).toBe(false);

    h.failSet = false;
    h.failIndexSet = true;
    const old = Array.from({ length: ARTIST_CACHE_CAP }, (_, i) => KEY(`old${i}`));
    store.set(ARTIST_INDEX_KEY, old);
    await bridgeArtist("fresh2", finder([]), { now });
    await idle();
    expect(h.deleted).toEqual([]);
    expect(store.get(ARTIST_INDEX_KEY)).toEqual(old);
  });

  it("item 3 · an expired entry leaves the index with it", async () => {
    store.set(KEY("old"), { at: t - ARTIST_TTL_MS - 1, data: { hit: null } });
    store.set(ARTIST_INDEX_KEY, [KEY("old"), KEY("other")]);
    await bridgeArtist("old", finder([]), { now });
    await idle();
    const index = store.get(ARTIST_INDEX_KEY) as string[];
    expect(index).toContain(KEY("other"));
    expect(index.filter((k) => k === KEY("old"))).toHaveLength(1); // re-added once by the fresh answer, not twice
  });

  it("a hung disk write doesn't block the next one", async () => {
    vi.useFakeTimers();
    h.hangNextSet = true;
    await bridgeArtist("first", finder([]), { now });
    await bridgeArtist("second", finder([]), { now });
    await vi.advanceTimersByTimeAsync(DISK_WAIT_MS + 1);
    await idle();
    expect(store.has(KEY("second"))).toBe(true);
  });

  it("an expired entry another tab has just replaced with a fresh one is not deleted", async () => {
    store.set(KEY("old"), { at: t - ARTIST_TTL_MS - 1, data: { hit: null } });
    let reads = 0;
    h.afterGet = (k) => {
      if (k === KEY("old") && ++reads === 1) store.set(k, { at: t, data: { hit: { id: 77, name: "other_tab" } } });
    };
    await bridgeArtist("old", finder([]), { now });
    await idle();
    expect(h.deleted).not.toContain(KEY("old"));
  });

  it("item 8 · an expired or ill-shaped entry is deleted when seen; the id must be a positive whole number", async () => {
    store.set(KEY("old"), { at: t - ARTIST_TTL_MS - 1, data: { hit: null } });
    store.set(KEY("zero"), { at: t, data: { hit: { id: 0, name: "zero" } } });
    store.set(KEY("frac"), { at: t, data: { hit: { id: 1.5, name: "frac" } } });
    const search = finder([]);
    for (const n of ["old", "zero", "frac"]) await bridgeArtist(n, search, { now });
    await idle();
    expect(search).toHaveBeenCalledTimes(3);
    expect(h.deleted).toEqual(expect.arrayContaining([KEY("old"), KEY("zero"), KEY("frac")]));
  });

  it("item 8 · the answer doesn't wait for the disk: with every write held back, a second ask is still served", async () => {
    let open!: () => void;
    h.gate = new Promise<void>((r) => (open = r));
    const search = finder([shouk]);
    expect(await bridgeArtist("Shouk", search, { now })).toMatchObject({ kind: "match" });
    expect(await bridgeArtist("Shouk", search, { now })).toMatchObject({ kind: "match" }); // memory; the gate is still shut
    expect(search).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
    open();
    await idle();
    expect(store.get(KEY("shouk"))).toBeDefined();
  });

  it("memory is a cache too: it expires at the TTL, and it is bounded", async () => {
    const search = finder([shouk]);
    await bridgeArtist("Shouk", search, { now });
    await idle();
    store.clear(); // only memory remembers now
    t += ARTIST_TTL_MS - 1;
    await bridgeArtist("Shouk", search, { now });
    expect(search).toHaveBeenCalledTimes(1);
    t += 1 + ARTIST_TTL_MS; // past the week since the entry was made
    await bridgeArtist("Shouk", search, { now });
    expect(search).toHaveBeenCalledTimes(2);

    const many = finder([]);
    for (let i = 0; i < ARTIST_CACHE_CAP + 2; i++) await bridgeArtist(`m${i}`, many, { now });
    await idle();
    store.clear();
    many.mockClear();
    await bridgeArtist(`m${ARTIST_CACHE_CAP + 1}`, many, { now });
    expect(many).not.toHaveBeenCalled(); // newest kept
    await bridgeArtist("m0", many, { now });
    expect(many).toHaveBeenCalledTimes(1); // oldest let go
  });
});

describe("item 1: one shared ask, and who may stop it", () => {
  /** a search that waits for `release` and rejects with an AbortError when its signal aborts */
  function slow() {
    let release!: (r: ArtistRow[]) => void;
    let signal: AbortSignal | undefined;
    const search = vi.fn<ArtistSearch>(
      (_p, o) =>
        new Promise<ArtistRow[]>((res, rej) => {
          release = res;
          signal = o.signal;
          o.signal?.addEventListener("abort", () => rej(new DOMException("The request was cancelled", "AbortError")));
        }),
    );
    return { search, release: (r: ArtistRow[]) => release(r), signal: () => signal };
  }

  it("the first caller aborts while 29 joiners stay: still one search, and the joiners get the answer", async () => {
    const s = slow();
    const first = new AbortController();
    const all = [bridgeArtist("Shouk", s.search, { now, signal: first.signal }), ...Array.from({ length: 29 }, () => bridgeArtist("Shouk", s.search, { now }))];
    const settled = Promise.allSettled(all);
    await vi.waitFor(() => expect(s.search).toHaveBeenCalledTimes(1));
    first.abort();
    s.release([shouk]);
    const out = await settled;
    expect(out[0]).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    expect(out.slice(1).every((r) => r.status === "fulfilled" && r.value.kind === "match")).toBe(true);
    expect(s.search).toHaveBeenCalledTimes(1);
    expect(s.signal()!.aborted).toBe(false);
  });

  it("a joiner that aborts gets an AbortError and the others are unaffected", async () => {
    const s = slow();
    const ctl = new AbortController();
    const stay = bridgeArtist("Shouk", s.search, { now });
    const leave = bridgeArtist("Shouk", s.search, { now, signal: ctl.signal });
    const leaveSettled = leave.then(
      () => "ok",
      (e) => e.name,
    );
    await vi.waitFor(() => expect(s.search).toHaveBeenCalledTimes(1));
    ctl.abort();
    expect(await leaveSettled).toBe("AbortError");
    s.release([shouk]);
    expect(await stay).toMatchObject({ kind: "match" });
    expect(s.search).toHaveBeenCalledTimes(1);
  });

  it("when every waiter has aborted the search is aborted, and nothing is cached", async () => {
    const s = slow();
    const [c1, c2] = [new AbortController(), new AbortController()];
    const w = Promise.allSettled([bridgeArtist("Shouk", s.search, { now, signal: c1.signal }), bridgeArtist("Shouk", s.search, { now, signal: c2.signal })]);
    await vi.waitFor(() => expect(s.search).toHaveBeenCalledTimes(1));
    c1.abort();
    expect(s.signal()!.aborted).toBe(false);
    c2.abort();
    const out = await w;
    expect(out.every((r) => r.status === "rejected")).toBe(true);
    expect(s.signal()!.aborted).toBe(true);
    await idle();
    expect(store.size).toBe(0);
    // a later caller starts afresh
    expect(await bridgeArtist("Shouk", finder([shouk]), { now })).toMatchObject({ kind: "match" });
  });

  it("a caller arriving after the shared ask was aborted gets a fresh one, not the abort", async () => {
    const s = slow();
    const c = new AbortController();
    const gone = bridgeArtist("Shouk", s.search, { now, signal: c.signal }).catch((e) => e.name);
    await vi.waitFor(() => expect(s.search).toHaveBeenCalledTimes(1));
    c.abort();
    expect(await gone).toBe("AbortError"); // the only waiter has left: the shared search is aborted
    expect(s.signal()!.aborted).toBe(true);
    const late = bridgeArtist("Shouk", s.search, { now });
    await vi.waitFor(() => expect(s.search).toHaveBeenCalledTimes(2));
    s.release([shouk]);
    expect(await late).toMatchObject({ kind: "match" });
  });

  it("item 4 · an error that only shows up after everyone left is not remembered as 'unavailable'", async () => {
    let fail!: (e: Error) => void;
    const search = vi.fn<ArtistSearch>(() => new Promise<ArtistRow[]>((_, rej) => (fail = rej)));
    const c = new AbortController();
    const w = bridgeArtist("Shouk", search, { now, signal: c.signal }).catch((e) => e.name);
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    c.abort();
    fail(new Error("socket closed"));
    expect(await w).toBe("AbortError");
    expect(await bridgeArtist("Shouk", finder([shouk]), { now })).toMatchObject({ kind: "match" });
  });

  it("an already-aborted signal throws without asking", async () => {
    const search = finder([shouk]);
    const ctl = new AbortController();
    ctl.abort();
    await expect(bridgeArtist("Shouk", search, { now, signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(search).not.toHaveBeenCalled();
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
