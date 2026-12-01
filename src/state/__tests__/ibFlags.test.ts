import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let ls: Map<string, string>;
let ss: Map<string, string>;
const fake = (m: Map<string, string>) => ({
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, v),
  removeItem: (k: string) => void m.delete(k),
});
beforeEach(() => {
  ls = new Map();
  ss = new Map();
  vi.stubGlobal("localStorage", fake(ls));
  vi.stubGlobal("sessionStorage", fake(ss));
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A fresh module graph, as a cold load: `worker` is the build's NEXT_PUBLIC_IB_WORKER. */
async function load(worker: string | undefined) {
  if (worker === undefined) vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "");
  else vi.stubEnv("NEXT_PUBLIC_IB_WORKER", worker);
  const { getIbFlags } = await import("../ibFlags");
  const { getPrefs } = await import("../prefs");
  return { flags: getIbFlags(), prefs: getPrefs() };
}

describe("ibFlags: what the first load knows about Inkbunny (ENGINEERING §2)", () => {
  it("a fresh profile: off, signed out, and nothing written", async () => {
    const { flags } = await load("https://ib-worker.test");
    expect(flags.store.get()).toEqual({ on: false, user: null, hearts: "ok" });
    expect([...ls.keys(), ...ss.keys()]).toEqual([]);
  });

  it("a cold load knows on and signed in before the chunk (a sign-in kept on this device)", async () => {
    ls.set("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true }));
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "some_one", sid: "x", session: "y" }));
    expect((await load("https://ib-worker.test")).flags.store.get()).toEqual({ on: true, user: "some_one", hearts: "ok" });
  });

  it("a kept sign-in with no website session is Reading only: hearts open Inkbunny (UX §1)", async () => {
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "some_one", sid: "x", session: null }));
    expect((await load("https://ib-worker.test")).flags.store.get()).toMatchObject({ user: "some_one", hearts: "open" });
  });

  it("without Remember a sign-in is in memory only: nothing in either storage is read as one (UX §2)", async () => {
    ss.set("e6ss:v1:ib-creds", JSON.stringify({ username: "tab-only", sid: "x", session: "y" }));
    expect((await load("https://ib-worker.test")).flags.store.get().user).toBeNull();
  });

  it("a build without Inkbunny is never on", async () => {
    ls.set("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true }));
    const { flags, prefs } = await load(undefined);
    expect(flags.store.get().on).toBe(false);
    prefs.setIbOn(true);
    expect(flags.store.get().on).toBe(false);
  });

  it("follows the Sources switch, and saves it", async () => {
    const { flags, prefs } = await load("https://ib-worker.test");
    prefs.setIbOn(true);
    expect(flags.store.get().on).toBe(true);
    expect(JSON.parse(ls.get("e6ss:v1:sources")!)).toEqual({ e6: true, ib: true });
    prefs.setIbOn(false);
    expect(flags.store.get().on).toBe(false);
    // off leaves nothing behind (S1b round 1, #7)
    expect(ls.has("e6ss:v1:sources")).toBe(false);
  });

  it("refuses a kept name that isn't an Inkbunny name", async () => {
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "<b>x</b>", sid: "x", session: "y" }));
    expect((await load("https://ib-worker.test")).flags.store.get().user).toBeNull();
    vi.resetModules();
    // a name alone, with no session id, is no sign-in
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "some_one" }));
    expect((await load("https://ib-worker.test")).flags.store.get().user).toBeNull();
    vi.resetModules();
    ls.set("e6ss:v1:ib-creds", "not json");
    expect((await load("https://ib-worker.test")).flags.store.get().user).toBeNull();
  });

  it("the session store writes the user and hearts", async () => {
    const { flags } = await load("https://ib-worker.test");
    flags.setUser("a");
    flags.setHearts("open");
    expect(flags.store.get()).toEqual({ on: false, user: "a", hearts: "open" });
    flags.setUser(null);
    expect(flags.store.get().user).toBeNull();
  });

  it("three picture failures in a row tell the chunk, once per run (§4)", async () => {
    const { flags } = await load("https://ib-worker.test");
    const told = vi.fn();
    const off = flags.onPictureTrouble(told);
    flags.picture(false);
    flags.picture(false);
    flags.picture(true);
    flags.picture(false);
    flags.picture(false);
    expect(told).not.toHaveBeenCalled();
    flags.picture(false);
    flags.picture(false);
    expect(told).toHaveBeenCalledTimes(1);
    flags.picture(true);
    off();
    for (let i = 0; i < 3; i++) flags.picture(false);
    expect(told).toHaveBeenCalledTimes(1);
  });
});

describe("prefs: the switch and Both's recent searches (UX §16, ENGINEERING §6, S5, S6)", () => {
  it("the pick and Both's recent searches come back on a cold load; junk reads as unset", async () => {
    const { prefs } = await load("https://ib-worker.test");
    expect(prefs.store.get().ib).toEqual({ on: false, site: null, history: [], bothHistory: [] });
    prefs.setSite("both");
    prefs.addBothHistory("red_fox -comic");
    prefs.addIbHistory("red fox");
    vi.resetModules();
    ls.set("e6ss:v1:feed-chip:following", JSON.stringify("nope"));
    const again = (await load("https://ib-worker.test")).prefs.store.get().ib;
    expect(again).toMatchObject({ on: false, site: "both" });
    // each site's Recent and Both's are three lists: a Both search is in neither site's
    expect(again.bothHistory.map((h) => h.tags)).toEqual(["red_fox -comic"]);
    expect(again.history.map((h) => h.tags)).toEqual(["red fox"]);
    // clearing Both's removes its key and leaves the others
    (await import("../prefs")).getPrefs().clearBothHistory();
    expect(ls.has("e6ss:v1:both-history")).toBe(false);
    expect(ls.has("e6ss:v1:ib-history")).toBe(true);
    // the old Search-site question is retired: a key an older build left is neither read nor removed (a downgrade finds it)
    expect(Object.keys(again)).not.toContain("searchSite");
  });

  it("an older build's chips become the pick until one is made: Following's first, then Favorites'; the pick then wins", async () => {
    ls.set("e6ss:v1:feed-chip:favorites", JSON.stringify("ib"));
    expect((await load("https://ib-worker.test")).prefs.store.get().ib.site).toBe("ib");
    vi.resetModules();
    ls.set("e6ss:v1:feed-chip:following", JSON.stringify("e6"));
    expect((await load("https://ib-worker.test")).prefs.store.get().ib.site).toBe("e6");
    vi.resetModules();
    const { prefs } = await load("https://ib-worker.test");
    prefs.setSite("both");
    vi.resetModules();
    expect((await load("https://ib-worker.test")).prefs.store.get().ib.site).toBe("both");
    // the old keys are left as they were (a downgrade still finds them)
    expect(ls.get("e6ss:v1:feed-chip:following")).toBe(JSON.stringify("e6"));
  });
});
