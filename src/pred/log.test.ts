import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIdb, fakeLocal } from "@/lib/__tests__/fakeIdb";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, e6Number } from "@/lib/ib/ids";
import type { Look } from "@/lib/recommend/pred/looks";

const NOW = 1_800_000_000_000;
const post = (id: number, tagList = ["fox"], rating = "s") => makePost({ id: e6Id(id), tagList, rating } as never);
const look = (id: number, ms = 5000): Look => ({ id, at: NOW, s: "feed", m: "image", ms });

let idb: ReturnType<typeof fakeIdb>;
/** A tab of its own: fresh modules over the same device. */
async function tab() {
  vi.resetModules();
  const { openLog } = await import("./log");
  const { storage } = await import("@/lib/storage");
  return { storage, open: (name = "Foxy", remember = true) => openLog(name, remember, () => NOW) };
}
const signIn = (username = "foxy") => localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username, apiKey: "k" }));
/** Sign-out's own order (session.ts): the key, then the records. */
const signOut = async (t: Awaited<ReturnType<typeof tab>>) => {
  t.storage.saveCredentials(null);
  await t.storage.purgePred();
};
const left = () => [...idb.data.keys()].filter((k) => /^pred|^twins/.test(k));

beforeEach(() => {
  idb = fakeIdb();
  vi.stubGlobal("indexedDB", idb.indexedDB);
  vi.stubGlobal("localStorage", fakeLocal());
  signIn();
});

describe("Pred mode's log", () => {
  it("keeps looks and Not interested across visits", async () => {
    const a = await (await tab()).open();
    expect(a.durable).toBe(true);
    a.look(look(1), post(1));
    a.no(post(2));
    await a.stop();
    a.look(look(9), post(9));
    const b = await (await tab()).open();
    expect(Object.keys(b.store.get().seen)).toEqual(["1"]);
    expect(b.store.get().no[2].feats).toContain("fox");
    b.forgetNos();
    await b.stop();
    expect((await (await tab()).open()).store.get().no).toEqual({});
  });
  it("two tabs keep each other's looks", async () => {
    const [a, b] = [await (await tab()).open(), await (await tab()).open()];
    a.look(look(1), post(1));
    b.look(look(2), post(2));
    await Promise.all([a.flush(), b.flush()]);
    expect(Object.keys((await (await tab()).open()).store.get().seen)).toEqual(["1", "2"]);
  });
  it("a sign-out leaves nothing, and a late write in either tab brings nothing back", async () => {
    const t = await tab();
    const [a, b] = [await t.open(), await (await tab()).open()];
    a.look(look(1), post(1));
    b.look(look(2), post(2));
    // the writes and the sign-out all at once
    await Promise.all([b.flush(), signOut(t), a.flush()]);
    b.look(look(3), post(3));
    await b.flush();
    expect(left()).toEqual([]);
    // signing in again as the same account starts from nothing, and the stale tab still can't add to it
    signIn();
    const c = await (await tab()).open();
    b.look(look(4), post(4));
    await b.flush();
    expect(c.store.get().looks).toEqual([]);
    expect((await (await tab()).open()).store.get().looks).toEqual([]);
  });
  it("opening as the sign-out runs writes nothing after it", async () => {
    const t = await tab();
    const opening = t.open();
    await signOut(t);
    const a = await opening;
    a.look(look(1), post(1));
    await a.flush();
    expect(left()).toEqual([]);
  });
  it("Clear forgets everywhere: another tab's news from before it is dropped, and that tab goes on from there", async () => {
    const [a, b] = [await (await tab()).open(), await (await tab()).open()];
    a.look(look(1), post(1));
    b.look(look(2), post(2));
    expect(await a.clear()).toBe(true);
    await b.flush();
    expect(b.store.get().looks).toEqual([]);
    b.look(look(3), post(3));
    await b.flush();
    expect(Object.keys((await (await tab()).open()).store.get().seen)).toEqual(["3"]);
  });
  it("Clear takes the ranking kept for a reload with it, but not today's own", async () => {
    const t = await tab();
    const a = await t.open();
    const kept = { key: "k", inputs: "i", ids: [1], at: 1, by: [[1, "looks"]] as [number, "looks"][] };
    t.storage.saveRanked("Foxy", kept);
    await a.clear();
    expect(t.storage.loadRanked("Foxy")).not.toBeNull();
    t.storage.saveRanked("Foxy", { ...kept, pred: true });
    await a.clear();
    expect(t.storage.loadRanked("Foxy")).toBeNull();
  });
  it("without Remember it works and writes nothing", async () => {
    const a = await (await tab()).open("Foxy", false);
    a.look(look(1), post(1));
    await a.flush();
    expect(a.store.get().looks).toHaveLength(1);
    expect(idb.writes).toEqual([]);
    expect(await a.clear()).toBe(true);
  });
  it("another account's sign-in deletes the last one's, however either was typed", async () => {
    const a = await (await tab()).open("Foxy");
    a.look(look(1), post(1));
    await a.stop();
    const t = await tab();
    await t.storage.purgePred("FOXY");
    expect(left()).toHaveLength(2);
    await t.storage.purgePred("Otter");
    expect(left()).toEqual([]);
  });
  it("a delete the device refused is done at the next launch", async () => {
    const t = await tab();
    await (await t.open()).stop();
    idb.fail(true);
    await signOut(t);
    expect(left()).toHaveLength(2);
    idb.fail(false);
    await (await tab()).storage.finishPredPurge();
    expect(left()).toEqual([]);
  });
  it("a write the device refused is kept for the next one", async () => {
    const a = await (await tab()).open();
    a.look(look(1), post(1));
    idb.fail(true);
    await a.flush();
    idb.fail(false);
    a.look(look(2), post(2));
    await a.stop();
    expect(Object.keys((await (await tab()).open()).store.get().seen)).toEqual(["1", "2"]);
  });
  it("records looks and dismissals without treating tags as exclusions", async () => {
    const a = await (await tab()).open();
    const p = { ...post(5, ["adult_focus"]), rating: "q" as const };
    a.look(look(e6Number(p.id)), p);
    a.no(p);
    expect(a.store.get().looks.map((l) => l.id)).toEqual([5]);
    expect(a.store.get().no[5].feats).toContain("adult_focus");
  });
  it("folds a long night into the main record without losing any", async () => {
    const a = await (await tab()).open();
    for (let i = 1; i <= 700; i++) {
      a.look(look(i), post(i));
      if (i % 100 === 0) await a.flush();
    }
    expect((idb.data.get("predNews:Foxy") as { looks: unknown[] }).looks.length).toBeLessThanOrEqual(300);
    await a.stop();
    expect((await (await tab()).open()).store.get().looks).toHaveLength(700);
  });
  it("another tab's Clear or sign-out is noticed on coming back, with nothing to write", async () => {
    const t = await tab();
    const [a, b] = [await t.open(), await (await tab()).open()];
    b.look(look(1), post(1));
    await b.flush();
    await a.clear();
    await b.check();
    expect(b.store.get()).toMatchObject({ seen: {}, epoch: a.store.get().epoch });
    b.look(look(2), post(2));
    await b.flush();
    await signOut(t);
    await b.check();
    expect(b.store.get().seen).toEqual({});
    b.look(look(3), post(3));
    await b.flush();
    expect(left()).toEqual([]);
  });
  it("knows its account however the name was typed", async () => {
    signIn("good doggy");
    expect((await (await tab()).open("Good_Doggy")).durable).toBe(true);
  });
  it("keeps saves and shares until Clear", async () => {
    const a = await (await tab()).open();
    a.yes(post(5));
    a.yes(post(6, ["fox", "adult_focus"], "q"));
    await a.stop();
    const b = await (await tab()).open();
    expect(Object.keys(b.store.get().yes ?? {})).toEqual(["5", "6"]);
    expect(b.store.get().yes![5].feats).toContain("fox");
    expect(b.store.get().yes![6].feats).toContain("adult_focus");
    await b.clear();
    expect((await (await tab()).open()).store.get().yes ?? {}).toEqual({});
  });
  it("a favorite taken back is off its looks, the length and the rest stay", async () => {
    const a = await (await tab()).open();
    a.look({ ...look(1), did: ["zoom", "fav"] }, post(1));
    a.look({ ...look(2), did: ["fav"] }, post(2));
    a.look({ ...look(3), did: ["fav"] }, post(3));
    a.unfav(1);
    a.unfav(2);
    await a.stop();
    const b = await (await tab()).open();
    expect(b.store.get().looks).toEqual([{ ...look(1), did: ["zoom", "unfav"] }, { ...look(2), did: ["unfav"] }, { ...look(3), did: ["fav"] }]);
  });
});
