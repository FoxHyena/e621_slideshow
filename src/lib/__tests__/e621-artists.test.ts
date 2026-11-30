import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { E621Error, getArtistsByUrl, isAbort, resetLane } from "../e621/client";

/** getArtistsByUrl (PLAN P11): one anonymous request in the e621 lane, rows checked before use. */

let calls: { url: URL; init: RequestInit }[];
let reply: () => Response;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  resetLane();
  calls = [];
  reply = () => new Response("[]", { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL, init: RequestInit) => {
      calls.push({ url, init });
      return reply();
    }),
  );
});
afterEach(() => {
  resetLane();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = async <T,>(p: Promise<T>) => {
  const out = p.catch((e: unknown) => e);
  await vi.runAllTimersAsync();
  return out;
};

const row = (id: number, name: string, urls: unknown[] = [{ url: `https://inkbunny.net/${name}` }]) => ({
  id,
  name,
  is_active: true,
  urls,
});

describe("getArtistsByUrl", () => {
  it("asks /artists.json once, by url_matches, with the pattern as given and limit 100", async () => {
    await settle(getArtistsByUrl("*inkbunny.net/shouk*"));
    expect(calls).toHaveLength(1);
    const u = calls[0].url;
    expect(u.origin + u.pathname).toBe("https://e621.net/artists.json");
    expect(u.searchParams.get("search[url_matches]")).toBe("*inkbunny.net/shouk*");
    expect(u.searchParams.get("limit")).toBe("100");
  });

  it("goes anonymous: no Authorization header, the client param says anonymous", async () => {
    await settle(getArtistsByUrl("*inkbunny.net/shouk*"));
    expect(new Headers(calls[0].init.headers).get("Authorization")).toBeNull();
    expect(calls[0].url.searchParams.get("_client")).toContain("anonymous");
  });

  it("clamps the limit to e621's 1–320", async () => {
    await settle(getArtistsByUrl("*a*", { limit: 5000 }));
    await settle(getArtistsByUrl("*a*", { limit: 0 }));
    expect(calls.map((c) => c.url.searchParams.get("limit"))).toEqual(["320", "1"]);
  });

  it("sends nothing for an empty pattern", async () => {
    expect(await settle(getArtistsByUrl(""))).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("waits its turn in the lane: two calls start 550 ms apart or more", async () => {
    const at: number[] = [];
    reply = () => {
      at.push(Date.now());
      return new Response("[]", { status: 200 });
    };
    await settle(Promise.all([getArtistsByUrl("*a*"), getArtistsByUrl("*b*")]));
    expect(at).toHaveLength(2);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(550);
  });

  it("keeps well-formed rows and their links, drops rows and links it can't read", async () => {
    reply = () =>
      new Response(
        JSON.stringify([
          row(1, "shouk", [
            { url: "http://www.inkbunny.net/shouk", normalized_url: "http://www.inkbunny.net/shouk/", is_active: true },
            { nope: 1 },
            null,
          ]),
          { id: "2", name: "bad id", urls: [] },
          { id: 3, urls: [] },
          { id: 4, name: "no links" },
          null,
        ]),
        { status: 200 },
      );
    const rows = await settle(getArtistsByUrl("*inkbunny.net/shouk*"));
    expect(rows).toEqual([
      {
        id: 1,
        name: "shouk",
        is_active: true,
        urls: [{ url: "http://www.inkbunny.net/shouk", normalized_url: "http://www.inkbunny.net/shouk/", is_active: true }],
      },
    ]);
  });

  it("anything but a list is an error, never 'no artist'", async () => {
    reply = () => new Response(JSON.stringify({ artists: [] }), { status: 200 });
    expect(await settle(getArtistsByUrl("*inkbunny.net/shouk*"))).toBeInstanceOf(E621Error);
  });

  it("an e621 error rejects with its status", async () => {
    reply = () => new Response(JSON.stringify({ message: "busy" }), { status: 429 });
    const e = (await settle(getArtistsByUrl("*inkbunny.net/shouk*"))) as E621Error;
    expect(e).toBeInstanceOf(E621Error);
    expect(e.status).toBe(429);
  });

  it("an aborted signal rejects as an abort and sends nothing", async () => {
    const ac = new AbortController();
    ac.abort();
    const e = await settle(getArtistsByUrl("*inkbunny.net/shouk*", { signal: ac.signal }));
    expect(isAbort(e)).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
