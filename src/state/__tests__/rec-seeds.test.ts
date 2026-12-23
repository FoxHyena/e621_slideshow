import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { e6Id } from "@/lib/ib/ids";
import type { Learned } from "@/lib/recommend/model";
import type { Seed } from "@/lib/recommend/profile";
import { makePost } from "@/lib/__tests__/fixtures";

/**
 * S3b: `rec` with Inkbunny favorites' e621 posts as seeds (O-S3b.3, O-S3b.5). e621's client, the session and IndexedDB are
 * fakes; the stored profile is the real one, in a fake localStorage.
 */
const remember = vi.hoisted(() => ({ on: true }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ remember: remember.on }) } }) }));
vi.mock("@/shell/toast", () => ({ toast: vi.fn() }));
const big = vi.hoisted(() => ({ on: false, failRead: false, kv: new Map<string, unknown>() }));
vi.mock("@/lib/bigStorage", () => ({
  bigStorage: {
    available: async () => big.on,
    get: async (k: string) => (big.on && !big.failRead ? big.kv.get(k) : undefined),
    getChecked: async (k: string) => (big.on && !big.failRead ? { ok: true, value: big.kv.get(k) } : { ok: false }),
    set: async (k: string, v: unknown) => {
      big.kv.set(k, v);
      return true;
    },
    del: async (k: string) => void big.kv.delete(k),
  },
}));
const api = vi.hoisted(() => ({
  favorites: [] as Post[],
  getFavorites: vi.fn(),
  gate: null as null | Promise<void>,
}));
vi.mock("@/lib/e621/client", () => ({
  getUser: async () => ({ favorite_count: api.favorites.length }),
  getFavorites: async (...a: unknown[]) => {
    api.getFavorites(...a);
    if (api.gate) await api.gate;
    const [, page, limit] = a as [number, number, number];
    return api.favorites.slice((page - 1) * limit, page * limit);
  },
  getTags: async () => [],
  getImplications: async () => [],
  newestPostId: async () => 1000,
  searchPosts: async () => [],
}));

let ls: Map<string, string>;
const fake = (m: Map<string, string>) => ({
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, v),
  removeItem: (k: string) => void m.delete(k),
});
beforeEach(() => {
  ls = new Map();
  vi.stubGlobal("localStorage", fake(ls));
  vi.stubGlobal("sessionStorage", fake(new Map()));
  vi.resetModules();
  api.favorites = [makePost({ id: e6Id(3), tagList: ["wolf"] }), makePost({ id: e6Id(2), tagList: ["wolf", "fox"] })];
  api.getFavorites.mockClear();
  api.gate = null;
  remember.on = true;
  big.on = false;
  big.failRead = false;
  big.kv.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const seed = (id: number, tags: Seed["tags"] = { general: ["fox", "red_fox"] }): Seed => ({ id, rating: "s", tags });
const USER = { id: 7, name: "me" };
const CREDS = { username: "me", apiKey: "k" };

async function make(hearts?: () => { changed: number; removed: number }) {
  const { createRec } = await import("../rec");
  const rec = createRec(() => {}, undefined, hearts);
  const idle = async () => {
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 0));
      if (!rec.store.get().syncing && rec.store.get().profile) return;
    }
    throw new Error("sync didn't finish");
  };
  const settle = async () => {
    // a sync that starts as another ends
    await idle();
    await new Promise((r) => setTimeout(r, 5));
    await idle();
  };
  return { rec, idle, settle };
}
const stored = () => JSON.parse(ls.get("e6ss:v1:profile:me") ?? "null");
/** a re-sync stamps a new time; nothing else */
const untimed = <T extends object | null>(p: T) => (p ? { ...p, syncedAt: 0 } : p);

describe("O-S3b.3 · seeds count in the profile, and only the profile", () => {
  it("with none ever given, the profile is e621's alone, as stored, and each sync reads favorites once", async () => {
    const { rec, idle } = await make();
    rec.setAccount(CREDS, USER);
    await idle();
    const p = rec.store.get().profile!;
    expect(p.favIds).toEqual([3, 2]);
    expect(p.ib).toBeUndefined();
    expect(stored()).toEqual(p);
    expect(api.getFavorites).toHaveBeenCalledTimes(1);
  });

  it("seeds given after a sync join the profile at once, the stored profile stays e621's, and another sync follows", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    const alone = stored();
    rec.setSeeds([seed(10), seed(11)]);
    expect(rec.store.get().profile).toMatchObject({ favIds: [3, 2, 10, 11], ib: [10, 11] });
    await settle();
    const p = rec.store.get().profile!;
    expect(p.favIds).toEqual([3, 2, 10, 11]);
    expect(p.tags.red_fox.n).toBe(2);
    expect(untimed(stored())).toEqual(untimed(alone));
    expect(JSON.stringify(stored())).not.toContain("red_fox");
    expect(api.getFavorites).toHaveBeenCalledTimes(2);
  });

  it("an incremental sync stops where e621's newest favorite is: seeds don't move the anchor", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10)]);
    await settle();
    // a new favorite on e621 arrives
    api.favorites = [makePost({ id: e6Id(4), tagList: ["cat"] }), ...api.favorites];
    rec.rebuild();
    await settle();
    expect(rec.store.get().profile!.favIds).toEqual([4, 3, 2, 10]);
  });

  it("taking the seeds out puts the profile back as it was", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    const alone = rec.store.get().profile!;
    rec.setSeeds([seed(10)]);
    await settle();
    rec.setSeeds([]);
    expect(untimed(rec.store.get().profile)).toEqual(untimed(alone));
    await settle();
    expect(untimed(rec.store.get().profile)).toEqual(untimed(alone));
    expect(rec.store.get().profile!.ib).toBeUndefined();
  });

  it("seeds given before the account is there are in its profile from the first sync", async () => {
    const { rec, settle } = await make();
    rec.setSeeds([seed(10)]);
    rec.setAccount(CREDS, USER);
    await settle();
    expect(rec.store.get().profile).toMatchObject({ favIds: [3, 2, 10], ib: [10] });
    expect(api.getFavorites).toHaveBeenCalledTimes(1);
    expect(stored().favIds).toEqual([3, 2]);
  });

  it("a profile kept from the last visit is shown with the seeds at once, before its sync answers", async () => {
    const first = await make();
    first.rec.setAccount(CREDS, USER);
    await first.settle();
    vi.resetModules();
    api.gate = new Promise(() => {}); // e621 never answers
    const { rec } = await make();
    rec.setSeeds([seed(10)]);
    rec.setAccount(CREDS, USER);
    expect(rec.store.get().profile).toMatchObject({ favIds: [3, 2, 10], ib: [10] });
  });

  it("the same seeds again change nothing and start nothing", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10)]);
    await settle();
    const calls = api.getFavorites.mock.calls.length;
    const p = rec.store.get().profile;
    rec.setSeeds([seed(10)]);
    await settle();
    expect(api.getFavorites).toHaveBeenCalledTimes(calls);
    expect(rec.store.get().profile).toBe(p);
  });

  it("with no account, seeds are held for the one that signs in and the profile stays empty", async () => {
    const { rec } = await make();
    rec.setSeeds([seed(10)]);
    expect(rec.store.get().profile).toBeNull();
  });

  it("signing out drops the profile, seeds and all", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10)]);
    rec.setAccount(null, null);
    expect(rec.store.get().profile).toBeNull();
  });
});

describe("O-S3b.5 · a sync under way takes seeds that come before its profile, and one more follows those that come after", () => {
  it("before the favorites are read: one sync, with the seeds", async () => {
    let open!: () => void;
    api.gate = new Promise<void>((r) => (open = r));
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await new Promise((r) => setTimeout(r, 5));
    expect(rec.store.get().syncing).toBe(true);
    rec.setSeeds([seed(10)]);
    api.gate = null;
    open();
    await settle();
    expect(rec.store.get().profile).toMatchObject({ favIds: [3, 2, 10] });
    expect(api.getFavorites).toHaveBeenCalledTimes(1);
  });

  it("after: the sync that follows has them, and a profile is never left without them", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    api.getFavorites.mockClear();
    // a rebuild is under way (its favorites are slow) when the seeds come
    let open!: () => void;
    api.gate = new Promise<void>((r) => (open = r));
    rec.rebuild();
    await new Promise((r) => setTimeout(r, 5));
    rec.setSeeds([seed(10)]);
    expect(rec.store.get().profile).toMatchObject({ ib: [10] });
    api.gate = null;
    open();
    await settle();
    expect(rec.store.get().profile).toMatchObject({ favIds: [3, 2, 10], ib: [10] });
  });
});

describe("S3b review round 1, finding 1: without Remember a seeds-driven sync starts from this visit's profile, not every favorite again", () => {
  it("one more incremental page, not a second full read", async () => {
    remember.on = false;
    big.on = true; // the learned ranking is on: it needs the favorites' features, which a re-read would have to rebuild
    api.favorites = Array.from({ length: 321 }, (_, i) => makePost({ id: e6Id(5000 - i), tagList: ["wolf"] }));
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    expect(api.getFavorites).toHaveBeenCalledTimes(2); // a full read: 320 + 1
    rec.setSeeds([seed(10)]);
    await settle();
    expect(api.getFavorites).toHaveBeenCalledTimes(3); // the anchor is on page 1
    expect(rec.store.get().profile).toMatchObject({ ib: [10] });
    expect(rec.store.get().profile!.favIds).toHaveLength(322);
  });
});

describe("S3b review round 2, finding 2: each seed's features reach the learned fit", () => {
  it("with Remember, the kept features and fit are those of the profile with the seeds", async () => {
    big.on = true;
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10, { general: ["fox", "red_fox"] }), seed(11)]);
    await settle();
    const feats = big.kv.get("favFeatures:me") as { feats: Record<string, string[]> };
    expect(Object.keys(feats.feats).sort()).toEqual(["10", "11", "2", "3"]);
    expect(feats.feats["10"]).toEqual(["fox", "red_fox", "rating:s"]);
    const { favKey } = await import("@/lib/recommend/model");
    expect((big.kv.get("learned:me") as { favKey: string }).favKey).toBe(favKey(rec.store.get().profile!));
    expect(favKey(rec.store.get().profile!)).toContain(":2:");
  });
});

describe("follow-ups batch 2: setSeeds compares what a seed carries, not only its id", () => {
  it("the same ids with other tags are a change: the profile takes them, and another sync follows", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10, { general: ["fox"] })]);
    await settle();
    const calls = api.getFavorites.mock.calls.length;
    expect(rec.store.get().profile!.tags.fox?.n).toBe(2);
    rec.setSeeds([seed(10, { general: ["otter"] })]);
    // at once, before any sync: the profile counts the new tag and no longer the old seed's
    expect(rec.store.get().profile!.tags.otter?.n).toBe(1);
    expect(rec.store.get().profile!.tags.fox?.n).toBe(1);
    await settle();
    expect(api.getFavorites.mock.calls.length).toBeGreaterThan(calls);
  });

  it("the same ids with another rating are a change too", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10)]);
    await settle();
    const calls = api.getFavorites.mock.calls.length;
    rec.setSeeds([{ ...seed(10), rating: "e" }]);
    await settle();
    expect(api.getFavorites.mock.calls.length).toBeGreaterThan(calls);
  });

  it("the same content in another order, or with its tags listed in another order, is no change", async () => {
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    rec.setSeeds([seed(10, { general: ["fox", "red_fox"] }), seed(11, { general: ["wolf"], artist: ["a"] })]);
    await settle();
    const calls = api.getFavorites.mock.calls.length;
    const profile = rec.store.get().profile;
    rec.setSeeds([seed(11, { artist: ["a"], general: ["wolf"] }), seed(10, { general: ["red_fox", "fox"] })]);
    await settle();
    expect(api.getFavorites.mock.calls.length).toBe(calls);
    expect(rec.store.get().profile).toBe(profile);
  });
});

describe("review round 1: a failed read of the kept data never leads to an overwrite", () => {
  it("when IndexedDB can't be read, the kept features, negatives and fit are left as they were", async () => {
    big.on = true;
    const { rec, settle } = await make();
    rec.setAccount(CREDS, USER);
    await settle();
    const kept = new Map(big.kv);
    expect(kept.size).toBeGreaterThan(0);
    big.failRead = true;
    const writes = new Map<string, unknown>();
    const { bigStorage } = await import("@/lib/bigStorage");
    const set = bigStorage.set;
    bigStorage.set = async (k, v) => (writes.set(k, v), set(k, v));
    rec.rebuild();
    await settle();
    expect([...writes.keys()]).toEqual([]);
    expect(big.kv).toEqual(kept);
  });
});

describe("a ranking waits for the sync, and hearts given in the app reach it (audit 2026-12-21)", () => {
  it("is settling until the favorites are checked, their tags looked up and the matching fit learned", async () => {
    big.on = true;
    const { rec, settle } = await make();
    const { settling, learnedOf } = await import("../rec");
    rec.setAccount(CREDS, USER);
    expect(settling(rec.store.get())).toBe(true);
    await settle();
    expect(settling(rec.store.get())).toBe(false);
    expect(learnedOf(rec.store.get())).not.toBeNull();
    // a new favorite: once it's in the profile the old fit no longer matches it, and that isn't settled yet
    api.favorites = [makePost({ id: e6Id(9), tagList: ["otter"] }), ...api.favorites];
    const steps: string[] = [];
    rec.store.subscribe(() => {
      const s = rec.store.get();
      steps.push(`${s.checked ? "checked" : "unchecked"},${learnedOf(s) ? "fit" : "no fit"},${settling(s) ? "settling" : "settled"}`);
    });
    rec.resync();
    expect(settling(rec.store.get())).toBe(true);
    await settle();
    expect(steps).toContain("checked,no fit,settling");
    expect(steps.filter((x) => x.includes("no fit") && x.endsWith("settled"))).toEqual([]);
    expect(rec.store.get().profile!.favIds).toEqual([9, 3, 2]);
  });

  it("with nothing new, it is settled as soon as the favorites are checked", async () => {
    big.on = true;
    const { rec, settle } = await make();
    const { settling } = await import("../rec");
    rec.setAccount(CREDS, USER);
    await settle();
    let first: { checked: boolean; syncing: boolean } | null = null;
    rec.store.subscribe(() => {
      const s = rec.store.get();
      if (!first && !settling(s)) first = { checked: s.checked, syncing: s.syncing };
    });
    rec.resync();
    await settle();
    expect(first).toEqual({ checked: true, syncing: true });
  });

  it("says when hearts landed since the last sync, and one asked for during a sync follows it only then", async () => {
    const h = { changed: 0, removed: 0 };
    const { rec, settle } = await make(() => ({ ...h }));
    rec.setAccount(CREDS, USER);
    await settle();
    expect(rec.behind()).toBeNull();
    h.changed++;
    expect(rec.behind()).toBe("added");
    h.changed++;
    h.removed++;
    expect(rec.behind()).toBe("mixed");
    const n = api.getFavorites.mock.calls.length;
    rec.resync();
    expect(rec.behind()).toBeNull();
    rec.resync();
    await settle();
    expect(api.getFavorites.mock.calls.length).toBe(n + 1);
    rec.resync();
    h.changed++;
    rec.resync();
    await settle();
    expect(api.getFavorites.mock.calls.length).toBe(n + 3);
  });

  it("a check that fails leaves the hearts unread, so the next one is still asked for", async () => {
    const h = { changed: 0, removed: 0 };
    const { rec, settle } = await make(() => ({ ...h }));
    rec.setAccount(CREDS, USER);
    await settle();
    h.changed++;
    api.getFavorites.mockImplementationOnce(() => {
      throw new Error("e621 is down");
    });
    rec.resync();
    await settle();
    expect(rec.store.get().error).toBe("e621 is down");
    expect(rec.behind()).toBe("added");
    rec.resync();
    await settle();
    expect(rec.behind()).toBeNull();
  });

  it("a stored fit from before tags were weighed as now is waited for too, and made again", async () => {
    big.on = true;
    const first = await make();
    first.rec.setAccount(CREDS, USER);
    await first.settle();
    const key = [...big.kv.keys()].find((k) => k.startsWith("learned:"))!;
    big.kv.set(key, { ...(big.kv.get(key) as Learned), telling: undefined });
    const { settling } = await import("../rec");
    const { rec, settle } = await make();
    const steps: string[] = [];
    rec.store.subscribe(() => {
      const s = rec.store.get();
      if (s.fit) steps.push(`${s.fit.telling ? "new" : "old"},${settling(s) ? "settling" : "settled"}`);
    });
    rec.setAccount(CREDS, USER);
    await settle();
    expect(steps).toContain("old,settling");
    expect(steps).not.toContain("old,settled");
    expect(steps.at(-1)).toBe("new,settled");
    expect((big.kv.get(key) as Learned).telling).toBe(true);
  });

  it("a stored fit that no longer matches (Inkbunny's favorites gone since) is waited for, not ranked without", async () => {
    big.on = true;
    const first = await make();
    first.rec.setAccount(CREDS, USER);
    await first.settle();
    first.rec.setSeeds([seed(50, { general: ["otter"] })]);
    await first.settle();
    const { settling, learnedOf } = await import("../rec");
    expect(learnedOf(first.rec.store.get())).not.toBeNull();
    // the next visit, with Inkbunny off: the profile is e621's alone, the stored fit was learned with the seed
    const { rec, settle } = await make();
    // the moments the favorites are there and the fit isn't: For You may rank only when nothing is settling
    // (looked at once the change is whole, as a screen does)
    const waits: boolean[] = [];
    rec.store.subscribe(() =>
      queueMicrotask(() => {
        const s = rec.store.get();
        if (s.profile && !learnedOf(s)) waits.push(settling(s));
      }),
    );
    rec.setAccount(CREDS, USER);
    await settle();
    expect(waits.length).toBeGreaterThan(0);
    expect(waits).not.toContain(false);
    expect(learnedOf(rec.store.get())).not.toBeNull();
  });
});
