import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Seed } from "@/lib/recommend/profile";
import type { SeedRead } from "@/lib/ib/seeds";
import { createIbSeeds, keptSeeds, SEEDS_TTL_MS } from "../ibSeeds";
import { forgetKeptOnSignOut } from "../ibSeedsKept";
import { createStore, type Store } from "../store";

/**
 * S3b: when Inkbunny favorites are read for For You, what is kept, and when it all goes (O-S3b.6–8). Fake stores, fake
 * reader, fake IndexedDB.
 */
const seed = (id: number): Seed => ({ id, rating: "s", tags: { general: ["fox"] } });
const NOW = 1_800_000_000_000;

let flags: Store<{ on: boolean; user: string | null }>;
let recStore: Store<{ name: string | null }>;
let session: Store<{ user: string | null; userId: string | null; remember: boolean }>;
let setSeeds: Mock<(seeds: readonly Seed[]) => void>;
let disk: Map<string, unknown>;
let reads: { who: { name: string; id?: string | null }; resolve: (r: SeedRead) => void; reject: (e: Error) => void; signal: AbortSignal }[];
let clock: number;

const kept = () => ({
  get: async (k: string) => disk.get(k),
  set: async (k: string, v: unknown) => void disk.set(k, v),
  del: async (k: string) => void disk.delete(k),
});
const flush = () => new Promise((r) => setTimeout(r, 0));
function make() {
  return createIbSeeds({
    flags,
    rec: { store: recStore, setSeeds: (s) => setSeeds(s) },
    session,
    kept: kept(),
    now: () => clock,
    read: (who, signal) => new Promise((resolve, reject) => reads.push({ who, resolve, reject, signal })),
  });
}
/** Signed in on both sites, Inkbunny on, Remember on. */
const ready = () => {
  // the session store is set before the flags (src/state/ib.ts signIn)
  session.set({ user: "Some_One", userId: "42", remember: true });
  flags.set({ on: true, user: "Some_One" });
  recStore.set({ name: "me" });
};

beforeEach(() => {
  flags = createStore<{ on: boolean; user: string | null }>({ on: false, user: null });
  recStore = createStore<{ name: string | null }>({ name: null });
  session = createStore<{ user: string | null; userId: string | null; remember: boolean }>({ user: null, userId: null, remember: false });
  setSeeds = vi.fn<(seeds: readonly Seed[]) => void>();
  disk = new Map();
  reads = [];
  clock = NOW;
});

describe("O-S3b.6 · it reads only with Inkbunny on, an Inkbunny member and an e621 account", () => {
  it.each([
    ["Inkbunny off", { on: false, user: "some_one" }, "me"],
    ["Inkbunny a guest", { on: true, user: null }, "me"],
    ["e621 signed out", { on: true, user: "some_one" }, null],
  ])("%s: nothing is read and For You has none", async (_n, f, name) => {
    make();
    flags.set(f);
    recStore.set({ name });
    session.set({ user: f.user, userId: "42", remember: true });
    await flush();
    expect(reads).toHaveLength(0);
    for (const call of setSeeds.mock.calls) expect(call[0]).toEqual([]);
  });

  it("all three: one read, as the member, by the name and user id Inkbunny gave", async () => {
    make();
    ready();
    await flush();
    expect(reads).toHaveLength(1);
    expect(reads[0].who).toEqual({ name: "Some_One", id: "42" });
  });

  it("a read that ends hands the seeds over, and keeps them for a day with Remember", async () => {
    make();
    ready();
    await flush();
    reads[0].resolve({ seeds: [seed(1), seed(2)], read: 100, complete: true });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(1), seed(2)]);
    expect(disk.get("ib-seeds:some_one")).toEqual({ v: 1, at: NOW, seeds: [seed(1), seed(2)] });
  });

  it("without Remember nothing is kept, and a kept one is never read", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW, seeds: [seed(9)] });
    make();
    session.set({ user: "Some_One", userId: "42", remember: false });
    flags.set({ on: true, user: "Some_One" });
    recStore.set({ name: "me" });
    await flush();
    expect(reads).toHaveLength(1);
    reads[0].resolve({ seeds: [seed(1)], read: 1, complete: true });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(1)]);
    expect(disk.get("ib-seeds:some_one")).toEqual({ v: 1, at: NOW, seeds: [seed(9)] }); // untouched
  });

  it("an incomplete read is used but not kept", async () => {
    make();
    ready();
    await flush();
    reads[0].resolve({ seeds: [seed(1)], read: 100, complete: false });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(1)]);
    expect(disk.has("ib-seeds:some_one")).toBe(false);
  });

  it("a failed read changes nothing", async () => {
    make();
    ready();
    await flush();
    const before = setSeeds.mock.calls.length;
    reads[0].reject(new Error("Inkbunny down"));
    await flush();
    expect(setSeeds.mock.calls.length).toBe(before);
    expect(disk.size).toBe(0);
  });
});

describe("O-S3b.7 · what the device kept", () => {
  it("is used at once, and no read is made while it is under a day old", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW - SEEDS_TTL_MS + 60_000, seeds: [seed(5)] });
    make();
    ready();
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(5)]);
    expect(reads).toHaveLength(0);
  });

  it("older than a day it is used meanwhile, and a read follows and replaces it", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW - SEEDS_TTL_MS - 1, seeds: [seed(5)] });
    make();
    ready();
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(5)]);
    expect(reads).toHaveLength(1);
    reads[0].resolve({ seeds: [seed(6)], read: 10, complete: true });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(6)]);
    expect(disk.get("ib-seeds:some_one")).toMatchObject({ at: NOW, seeds: [seed(6)] });
  });

  it("an incomplete read does not take the place of a whole one that was kept", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW - SEEDS_TTL_MS - 1, seeds: [seed(5), seed(6)] });
    make();
    ready();
    await flush();
    setSeeds.mockClear();
    reads[0].resolve({ seeds: [seed(7)], read: 100, complete: false });
    await flush();
    expect(setSeeds).not.toHaveBeenCalled();
    expect(disk.get("ib-seeds:some_one")).toMatchObject({ seeds: [seed(5), seed(6)] });
  });

  it.each([
    ["not an object", "x"],
    ["another version", { v: 2, at: NOW, seeds: [] }],
    ["a seed with an Inkbunny id", { v: 1, at: NOW, seeds: [{ id: -50000, rating: "s", tags: {} }] }],
    ["a seed with no tags", { v: 1, at: NOW, seeds: [{ id: 5, rating: "s" }] }],
    ["a seed with a made-up rating", { v: 1, at: NOW, seeds: [{ id: 5, rating: "x", tags: {} }] }],
    ["no time", { v: 1, seeds: [] }],
    ["tags that aren't lists of names", { v: 1, at: NOW, seeds: [{ id: 5, rating: "s", tags: { general: 5 } }] }],
    ["more than anyone favorites", { v: 1, at: NOW, seeds: Array.from({ length: 2001 }, (_, i) => ({ id: i + 1, rating: "s", tags: {} })) }],
  ])("a kept thing that is %s is not trusted: it is read afresh", async (_n, junk) => {
    expect(keptSeeds(junk)).toBeNull();
    disk.set("ib-seeds:some_one", junk);
    make();
    ready();
    await flush();
    expect(reads).toHaveLength(1);
  });

  it("a kept thing from the future (the clock moved) is read afresh", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW + 99_999, seeds: [seed(5)] });
    make();
    ready();
    await flush();
    expect(reads).toHaveLength(1);
  });

  it("`settled` resolves when what was kept is in use, before a read ends", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW - SEEDS_TTL_MS - 1, seeds: [seed(5)] });
    const api = make();
    let done = false;
    void api.settled().then(() => (done = true));
    ready();
    await flush();
    expect(done).toBe(true);
    expect(reads).toHaveLength(1);
  });

  it("`settled` waits for an e621 account, and is at once with Inkbunny off or signed out", async () => {
    flags.set({ on: true, user: "some_one" });
    const api = make();
    let done = false;
    void api.settled().then(() => (done = true));
    await flush();
    expect(done).toBe(false); // e621's account may yet come
    flags.set({ on: false, user: "some_one" });
    await flush();
    expect(done).toBe(true);
  });
});

describe("O-S3b.8 · the seeds follow the sign-ins", () => {
  async function seeded() {
    const api = make();
    ready();
    await flush();
    reads[0].resolve({ seeds: [seed(1)], read: 1, complete: true });
    await flush();
    setSeeds.mockClear();
    return api;
  }

  it("turning Inkbunny off takes them out of For You, and keeps what the device holds", async () => {
    await seeded();
    flags.set({ on: false, user: "Some_One" });
    expect(setSeeds).toHaveBeenLastCalledWith([]);
    expect(disk.has("ib-seeds:some_one")).toBe(true);
  });

  it("turning it back on within the day uses what was kept without a read", async () => {
    await seeded();
    flags.set({ on: false, user: "Some_One" });
    flags.set({ on: true, user: "Some_One" });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(1)]);
    expect(reads).toHaveLength(1);
  });

  it("signing out of Inkbunny takes them out and forgets what the device kept", async () => {
    await seeded();
    session.set({ user: null, userId: null, remember: false });
    flags.set({ on: true, user: null });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([]);
    expect(disk.has("ib-seeds:some_one")).toBe(false);
  });

  it("signing out of e621 takes them out", async () => {
    await seeded();
    recStore.set({ name: null });
    expect(setSeeds).toHaveBeenLastCalledWith([]);
  });

  it("another e621 account keeps them (they are the Inkbunny member's, not the account's), with no new read", async () => {
    await seeded();
    recStore.set({ name: "other" });
    await flush();
    expect(setSeeds).not.toHaveBeenCalledWith([]);
    expect(setSeeds).toHaveBeenLastCalledWith([seed(1)]);
    expect(reads).toHaveLength(1);
  });

  it("another Inkbunny member never has the first one's, not even for a moment, and a read in flight is cancelled", async () => {
    await seeded();
    session.set({ user: "Another", userId: "43", remember: true });
    flags.set({ on: true, user: "Another" });
    expect(setSeeds).toHaveBeenCalledWith([]);
    await flush();
    expect(reads).toHaveLength(2);
    expect(reads[1].who).toEqual({ name: "Another", id: "43" });
    // a read of the first member that ends late is ignored
    const late = reads[0];
    late.resolve({ seeds: [seed(99)], read: 1, complete: true });
    await flush();
    expect(setSeeds).not.toHaveBeenCalledWith([seed(99)]);
  });

  it("leaving aborts the read under way, and what it finds later is not used or kept", async () => {
    make();
    ready();
    await flush();
    const r = reads[0];
    flags.set({ on: false, user: "Some_One" });
    expect(r.signal.aborted).toBe(true);
    r.resolve({ seeds: [seed(1)], read: 1, complete: true });
    await flush();
    expect(setSeeds).not.toHaveBeenCalledWith([seed(1)]);
    expect(disk.size).toBe(0);
  });
});

describe("S3b review round 1, findings 4 and 5", () => {
  it("a sign-in as the same member that drops a call in flight (an abort that isn't ours) is read again once", async () => {
    make();
    ready();
    await flush();
    reads[0].reject(new DOMException("The request was cancelled", "AbortError"));
    await flush();
    expect(reads).toHaveLength(2);
    reads[1].resolve({ seeds: [seed(3)], read: 1, complete: true });
    await flush();
    expect(setSeeds).toHaveBeenLastCalledWith([seed(3)]);
  });

  it("signing in as another member forgets what the device kept of the first", async () => {
    disk.set("ib-seeds:some_one", { v: 1, at: NOW, seeds: [seed(9)] });
    make();
    ready();
    await flush();
    session.set({ user: "Another", userId: "43", remember: true });
    flags.set({ on: true, user: "Another" });
    await flush();
    expect(disk.has("ib-seeds:some_one")).toBe(false);
  });
});

describe("the boot's watch: a sign-out forgets what the device kept, with no seeds started", () => {
  it("deletes the kept seeds of the member who signed out, and only then", async () => {
    flags.set({ on: true, user: "Some_One" });
    disk.set("ib-seeds:some_one", { v: 1, at: NOW, seeds: [seed(1)] });
    disk.set("ib-seeds:other", { v: 1, at: NOW, seeds: [seed(2)] });
    forgetKeptOnSignOut(flags, kept());
    flags.set({ on: false, user: "Some_One" });
    await flush();
    expect(disk.has("ib-seeds:some_one")).toBe(true);
    flags.set({ on: false, user: null });
    await flush();
    expect(disk.has("ib-seeds:some_one")).toBe(false);
    expect(disk.has("ib-seeds:other")).toBe(true);
    expect(setSeeds).not.toHaveBeenCalled();
  });
});
