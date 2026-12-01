import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The artist bridge's default search is the real e621 client (O11.1): one anonymous `/artists.json`
 * request by `url_matches`, in the e621 lane. bigStorage has no IndexedDB here, so nothing is cached;
 * fetch is a fake, so no request leaves the process.
 */

import { resetLane } from "../e621/client";
import { artistCacheIdle, bridgeArtist, resetArtistBridge } from "../ib/artistBridge";

let calls: URL[];
let reply: (url: URL) => unknown;

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  resetLane();
  await artistCacheIdle();
  resetArtistBridge();
  calls = [];
  reply = () => [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL, init: RequestInit) => {
      calls.push(url);
      expect(new Headers(init.headers).get("Authorization")).toBeNull();
      return new Response(JSON.stringify(reply(url)), { status: 200 });
    }),
  );
});
afterEach(() => {
  resetLane();
  resetArtistBridge();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = async <T,>(p: Promise<T>) => {
  const out = p.catch((e: unknown) => e);
  await vi.runAllTimersAsync();
  return out;
};

describe("bridgeArtist with its default search", () => {
  it("asks e621's /artists.json by the Inkbunny link, anonymously, 100 rows, and confirms the linked artist", async () => {
    reply = () => [{ id: 7, name: "shouk", is_active: true, urls: [{ url: "http://www.inkbunny.net/Shouk", normalized_url: "http://www.inkbunny.net/Shouk/", is_active: true }] }];
    const got = await settle(bridgeArtist("Shouk"));
    expect(got).toMatchObject({ kind: "match", id: 7, name: "shouk" });
    expect(calls).toHaveLength(1);
    expect(calls[0].origin + calls[0].pathname).toBe("https://e621.net/artists.json");
    expect(calls[0].searchParams.get("search[url_matches]")).toBe("*inkbunny.net/Shouk*");
    expect(calls[0].searchParams.get("limit")).toBe("100");
  });

  it("a row whose link is for another Inkbunny name is not a match", async () => {
    reply = () => [{ id: 8, name: "shouk2", urls: [{ url: "https://inkbunny.net/shouk2" }] }];
    const got = await settle(bridgeArtist("shouk"));
    expect(got).toMatchObject({ kind: "guess", needsConfirm: true });
  });

  it("an e621 error gives unavailable, not a guess", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "busy" }), { status: 503 })));
    expect(await settle(bridgeArtist("shouk"))).toEqual({ kind: "unavailable" });
  });

  it("an invalid name sends nothing", async () => {
    expect(await settle(bridgeArtist("a b"))).toEqual({ kind: "invalid" });
    expect(calls).toHaveLength(0);
  });
});
