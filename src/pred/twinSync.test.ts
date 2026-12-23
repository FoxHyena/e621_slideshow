import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIdb, fakeLocal } from "@/lib/__tests__/fakeIdb";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id } from "@/lib/ib/ids";
import { RETRY_MS, sayOf, type TwinApi, type Twins } from "./twinSync";

const DAY = 86_400_000;
const NOW = 20_000 * DAY + 5000;
const ME = 1;
const post = (id: number, daysOld: number, over: Partial<ReturnType<typeof makePost>> = {}, favs = 40) =>
  makePost({ id: e6Id(id), tagList: ["fox"], created_at: new Date(NOW - daysOld * DAY).toISOString(), stats: { score: { up: 1, down: 0, total: 1 }, fav_count: favs, is_favorited: false }, ...over } as never);

let idb: ReturnType<typeof fakeIdb>;
let asked: string[];
const status = (n: number) => Object.assign(new Error("no"), { status: n });

/** Ten old favorites of mine. People 6, 7 and 8 share them all, 9 only one. 8 hides theirs, and 6 alone has 903. */
function api(over: Partial<TwinApi> = {}): TwinApi {
  return {
    favorites: async (user) => {
      asked.push(`favs ${user}`);
      if (user === ME) return [post(5, 2), ...Array.from({ length: 10 }, (_, i) => post(100 + i, 90))];
      if (user === 8) throw status(403);
      return [post(900, 3), post(901, 3, { tags: { general: ["adult_focus"] }, rating: "q" }), post(902, 200), ...(user === 6 ? [post(903, 3)] : [])];
    },
    favoriters: async (id) => {
      asked.push(`who ${id}`);
      return [{ id: ME, favorites: 11 }, { id: 7, favorites: 300 }, { id: 8, favorites: 900 }, { id: 6, favorites: 950 }, ...(id === 100 ? [{ id: 9, favorites: 200 }] : [])];
    },
    ...over,
  };
}
async function tab(a = api(), now = () => NOW) {
  vi.resetModules();
  const { openLog } = await import("./log");
  const { openTwins } = await import("./twinSync");
  const { storage } = await import("@/lib/storage");
  const log = await openLog("Foxy", true, now);
  const twins = openTwins("Foxy", ME, () => log.store.get().epoch, a, now);
  await twins.load();
  return { log, twins, storage };
}

beforeEach(() => {
  idb = fakeIdb();
  asked = [];
  vi.stubGlobal("indexedDB", idb.indexedDB);
  vi.stubGlobal("localStorage", fakeLocal());
  localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "foxy", apiKey: "k" }));
});

describe("taste twins", () => {
  it("finds other accounts from old favorites and counts recent posts those accounts agree on", async () => {
    const { twins } = await tab();
    await twins.run();
    const t = twins.store.get()!;
    expect(t.twins.map((x) => x.id)).toEqual([7, 8, 6]);
    expect(t.votes.map(([id]) => id)).toEqual([901, 900]);
    expect(asked).not.toContain("who 5");
    // one page of favorites, ten seeds, three lists: one of them hidden by its owner, and skipped
    expect(asked).toHaveLength(14);
  });

  it("rebuilds a saved round from the version that excluded tags", async () => {
    const { twins } = await tab();
    await twins.run();
    idb.data.set("twins:Foxy", { ...twins.store.get(), v: 2, votes: [[900, 2, 20_000]] });
    const again = await tab();
    expect(again.twins.store.get()).toBeNull();
    await again.twins.run();
    expect(again.twins.store.get()?.votes.map(([id]) => id)).toEqual([901, 900]);
  });

  it("the favorites they were found by never count, today or when the lists are read again", async () => {
    // both have two of the ten seeds, 45 days old, beside something else of mine
    const old = (n: number) => ({ ...api(), favorites: async (user: number) => (user === ME ? Array.from({ length: 10 }, (_, i) => post(100 + i, 45)) : [post(100, 45), post(101, 45), post(700 + n, 45)]) });
    const { twins } = await tab(old(0));
    await twins.run();
    expect(twins.store.get()!.seeds).toHaveLength(10);
    expect(twins.store.get()!.votes.map(([id]) => id)).toEqual([700]);
    const next = await tab(old(1), () => NOW + 1.5 * DAY);
    await next.twins.run();
    expect(next.twins.store.get()!.votes.map(([id]) => id)).toEqual([701]);
  });

  it("have no say, and nothing to ask for, until what they agreed on before this week is yours", () => {
    const day = Math.floor(NOW / DAY);
    const votes = Array.from({ length: 40 }, (_, i) => [i, 4, i < 20 ? day - 20 : day - 1] as [number, number, number]);
    const t: Twins = { v: 3, epoch: "e", at: NOW, lists: NOW, twins: [], seeds: [], votes };
    expect(sayOf(t, "e", new Set(), NOW)).toEqual({ votes: [], trust: 0 });
    // this week's alone don't judge it
    expect(sayOf(t, "e", new Set(Array.from({ length: 20 }, (_, i) => 20 + i)), NOW)).toEqual({ votes: [], trust: 0 });
    expect(sayOf(t, "e", new Set(Array.from({ length: 10 }, (_, i) => i)), NOW)).toEqual({ votes, trust: 1 });
    // from before a Clear, or none yet
    expect(sayOf(t, "other", new Set([1, 2, 3]), NOW).votes).toEqual([]);
    expect(sayOf(null, "e", new Set([1]), NOW)).toEqual({ votes: [], trust: 0 });
  });

  it("are kept: a new visit asks nothing, the next day only their lists, the next week everything", async () => {
    await (await tab()).twins.run();
    asked = [];
    const again = await tab();
    expect(again.twins.store.get()?.votes).toHaveLength(2);
    await again.twins.run();
    expect(asked).toEqual([]);
    await (await tab(api(), () => NOW + 1.5 * DAY)).twins.run();
    expect(asked).toEqual(["favs 7", "favs 8", "favs 6"]);
    asked = [];
    await (await tab(api(), () => NOW + 8 * DAY)).twins.run();
    expect(asked).toHaveLength(14);
  });

  it("asks at most 45 times for twins and 25 for their lists", async () => {
    const full = Array.from({ length: 320 }, (_, i) => post(10_000 + i, 90));
    const { twins } = await tab(
      api({
        favorites: async (u) => (asked.push(`favs ${u}`), full),
        favoriters: async (id) => (asked.push(`who ${id}`), Array.from({ length: 100 }, (_, i) => ({ id: 50 + i, favorites: 500 }))),
      }),
    );
    await twins.run();
    expect(asked.filter((a) => a === `favs ${ME}`)).toHaveLength(5);
    expect(asked.filter((a) => a.startsWith("who"))).toHaveLength(40);
    expect(asked).toHaveLength(70);
  });

  it("a round that fails waits, longer each time, then goes on where it stopped", async () => {
    let down = true;
    let t = NOW;
    const base = api();
    const a = api({ favoriters: async (id) => { if (id === 107 && down) throw status(500); return base.favoriters(id); } });
    const { twins } = await tab(a, () => t);
    await twins.run();
    expect(asked).toHaveLength(1 + 7);
    await twins.run();
    expect(asked).toHaveLength(1 + 7);
    t += RETRY_MS;
    await twins.run();
    // from the last lot kept, not from the start
    expect(asked.slice(8)).toEqual(["who 105", "who 106"]);
    t += RETRY_MS;
    await twins.run();
    expect(asked).toHaveLength(10);
    // another visit takes it up too
    down = false;
    asked = [];
    const next = await tab(a, () => t);
    await next.twins.run();
    expect(asked).toEqual(["who 105", "who 106", "who 107", "who 108", "who 109", "favs 7", "favs 8", "favs 6"]);
    expect(next.twins.store.get()?.votes).toHaveLength(2);
    expect(next.twins.store.get()?.part).toBeUndefined();
  });

  it("a sign-out or the switch mid-round: not one more request", async () => {
    const base = api();
    const a = api({ favoriters: async (id) => { if (id === 102) t.twins.stop(); return base.favoriters(id); } });
    const t = await tab(a);
    await t.twins.run();
    expect(asked).toEqual(["favs 1", "who 100", "who 101", "who 102"]);
  });

  it("another tab that has just done it isn't repeated", async () => {
    const one = await tab();
    const two = await tab();
    await one.twins.run();
    asked = [];
    await two.twins.run();
    expect(asked).toEqual([]);
    expect(two.twins.store.get()?.votes).toHaveLength(2);
  });

  it("a sign-out or Clear while it asks leaves nothing behind", async () => {
    for (const how of ["out", "clear"]) {
      let release = () => {};
      const gate = new Promise<void>((r) => (release = r));
      const base = api();
      const t = await tab(api({ favoriters: async (id) => { await gate; return base.favoriters(id); } }));
      const round = t.twins.run();
      if (how === "out") {
        t.storage.saveCredentials(null);
        await t.storage.purgePred();
      } else await t.log.clear();
      release();
      await round;
      expect(idb.data.get("twins:foxy") ?? idb.data.get("twins:Foxy"), how).toBeUndefined();
      expect(t.twins.store.get()?.votes ?? [], how).toEqual([]);
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "foxy", apiKey: "k" }));
    }
  });
});
