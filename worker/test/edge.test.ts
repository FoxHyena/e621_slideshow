import { describe, expect, it } from "vitest";
import { EDGE_CACHE, EDGE_TTL_S } from "../src/handler";
import { APP, env, fakeUpstream, img } from "./helpers";

/** P8 (DECISIONS 2026-12-07): pictures a feed shows are kept at Cloudflare's edge; full files and errors are not. */
const cfOf = (init: RequestInit) => (init as RequestInit & { cf?: unknown }).cf;

describe("the edge cache", () => {
  it("a thumbnail, a screen file and an avatar are fetched with Cloudflare's cache on, for a month, errors never kept", async () => {
    for (const path of ["thumbnails/large/1/1_a_noncustom.jpg", "files/screen/1/1_a.png", "usericons/large/1/a.gif"]) {
      const { calls, handle } = fakeUpstream(() => new Response("bytes", { headers: { "Content-Type": "image/jpeg" } }));
      expect((await handle(img(path), env())).status).toBe(200);
      expect(cfOf(calls[0].init), path).toEqual(EDGE_CACHE);
    }
    expect(EDGE_CACHE.cacheTtlByStatus["200-299"]).toBe(EDGE_TTL_S);
    expect(EDGE_CACHE.cacheTtlByStatus["300-599"]).toBeLessThan(0);
  });

  it("a full file (Zoom, Save) and a HEAD are not", async () => {
    const full = fakeUpstream(() => new Response("bytes"));
    await full.handle(img("files/full/1/1_a.png"), env());
    expect(cfOf(full.calls[0].init)).toBeUndefined();
    const head = fakeUpstream(() => new Response(null));
    await head.handle(img("thumbnails/large/1/1_a.jpg", { Origin: APP }, "HEAD"), env());
    expect(cfOf(head.calls[0].init)).toBeUndefined();
  });
});
