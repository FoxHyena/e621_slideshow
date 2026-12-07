// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/** Loading the Inkbunny chunk starts no For You profile sync: seeds (and with them the e621 profile) wait to be asked for. */
const getRec = vi.fn(() => ({ store: { get: () => ({ name: null }), subscribe: () => () => {} }, setSeeds: () => {} }));
vi.mock("@/state/rec", () => ({ getRec }));

describe("the Inkbunny chunk's boot", () => {
  it("makes no e621 favorites request and no profile on load; getIbSeeds() makes the profile when asked", async () => {
    const fetchMock = vi.fn(async () => new Response("[]"));
    vi.stubGlobal("fetch", fetchMock);
    await import("../ib/boot");
    expect(getRec).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    // the core's (index.ts re-exports it; the inbox's entry, which shares boot.ts, doesn't carry it)
    const { getIbSeeds } = await import("@/state/ibSeeds");
    getIbSeeds();
    expect(getRec).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
