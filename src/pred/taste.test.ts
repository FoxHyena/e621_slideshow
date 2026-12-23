import { describe, expect, it, vi } from "vitest";
import { createStore } from "@/state/store";
import { bigStorage } from "@/lib/bigStorage";
import { favKey } from "@/lib/recommend/model";
import { addNews, emptyKept, emptyNews, type Kept } from "@/lib/recommend/pred/memory";
import type { Profile } from "@/lib/recommend/profile";
import type { RecState } from "@/state/rec";
import type { Fitter } from "./fits";
import type { PredLog } from "./log";
import { openTaste, REFIT_EVERY, type Taste } from "./taste";

const store = new Map<string, unknown>();
vi.mock("@/lib/bigStorage", () => ({
  bigStorage: {
    get: vi.fn(async (k: string) => store.get(k)),
    update: vi.fn(async (keys: string[], f: (v: unknown[]) => Record<string, unknown> | null) => {
      const next = f(keys.map((k) => store.get(k)));
      for (const [k, v] of Object.entries(next ?? {})) store.set(k, v);
      return true;
    }),
  },
}));
const settled = () => new Promise((r) => setTimeout(r, 30));

function open({ durable = true, feats = { 1: ["fox"], 2: ["wolf"] } as Record<number, string[]> } = {}) {
  store.clear();
  store.set("predNews:tester", emptyNews("a"));
  const profile = { tags: {}, favIds: [1, 2] } as unknown as Profile;
  const key = favKey(profile);
  const rec = {
    store: createStore({ name: "tester", profile, fit: { favKey: key, negAt: 5, weights: [] } } as unknown as RecState),
    learnedFrom: async () => ({ favs: { feats } as never, neg: { at: 5, ids: [], feats: [] } as never }),
  };
  const log = { store: createStore<Kept>(emptyKept("a")), durable } as unknown as PredLog;
  const asked: string[] = [];
  const fitter = {
    fit: vi.fn(async (j: { what: string }) => {
      asked.push(j.what);
      return j.what === "favs" ? { profile, fit: { favKey: key, negAt: 5, telling: true, weights: [["fox", 1]] } } : { n: 1, nos: 0, long: [], pass: [] };
    }),
    stop: vi.fn(),
  } as unknown as Fitter;
  return { rec, log, asked, fitter, keeper: openTaste("tester", log, rec, fitter) };
}
const looks = (log: PredLog, n: number, from = 0) =>
  log.store.set((k) => addNews(k, { ...emptyNews(k.epoch), looks: Array.from({ length: n }, (_, i) => ({ id: from + i + 10, at: Date.now() - 1000 + i, s: "feed", m: "image", ms: 900 })), feats: {} }, Date.now()));

describe("Pred mode's own taste", () => {
  it("is made from the favorites on show, kept, and fresh until they change", async () => {
    const { keeper, rec } = open();
    expect(keeper.fresh(rec.store.get())).toBe(false);
    await keeper.load();
    await settled();
    expect(keeper.store.get()?.fit.weights).toEqual([["fox", 1]]);
    expect((store.get("predTaste:tester") as Taste).epoch).toBe("a");
    expect(keeper.fresh(rec.store.get())).toBe(true);
    keeper.stop();
  });
  it("made with tags weighed the old way is made again", async () => {
    const { keeper, rec } = open();
    await keeper.load();
    await settled();
    keeper.stop();
    store.set("predTaste:tester", { ...(store.get("predTaste:tester") as Taste), fit: { favKey: "", negAt: 0, weights: [["old", 1]] } });
    const next = openTaste("tester", open().log, rec, open().fitter);
    await next.load();
    await settled();
    expect(next.store.get()?.fit.weights).toEqual([["fox", 1]]);
    expect((store.get("predTaste:tester") as Taste).fit.weights).toEqual([["fox", 1]]);
    next.stop();
  });
  it("waits until all favorites have their tags", async () => {
    const { keeper, asked } = open({ feats: { 1: ["fox"] } });
    await keeper.load();
    await settled();
    expect([asked, keeper.store.get()]).toEqual([[], null]);
    keeper.stop();
  });
  it("refits a saved profile from the version that excluded tags", async () => {
    const { keeper, rec, asked } = open();
    const { profile, fit } = rec.store.get();
    store.set("predTaste:tester", { v: 1, epoch: "a", profile, fit: { ...fit, telling: true }, of: `${fit?.favKey}@${fit?.negAt}`, looks: null, seen: -1 });
    await keeper.load();
    expect(keeper.store.get()).toBeNull();
    await settled();
    expect(asked).toContain("favs");
    expect(keeper.store.get()?.fit.weights).toEqual([["fox", 1]]);
    keeper.stop();
  });
  it("learns from looks again only after enough new ones, and drops them on Clear", async () => {
    vi.useFakeTimers();
    const { keeper, log, asked } = open();
    await keeper.load();
    await vi.advanceTimersByTimeAsync(100);
    const n = asked.filter((a) => a === "looks").length;
    looks(log, REFIT_EVERY - 1);
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked.filter((a) => a === "looks")).toHaveLength(n);
    looks(log, 1, 500);
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked.filter((a) => a === "looks")).toHaveLength(n + 1);
    log.store.set(emptyKept("b"));
    expect(keeper.store.get()).toMatchObject({ epoch: "b", looks: null });
    keeper.stop();
    vi.useRealTimers();
  });
  it("writes nothing without Remember, nor after a sign-out took the log away", async () => {
    const one = open({ durable: false });
    await one.keeper.load();
    await settled();
    expect(one.keeper.store.get()).not.toBeNull();
    expect(store.has("predTaste:tester")).toBe(false);
    one.keeper.stop();
    const two = open();
    store.delete("predNews:tester");
    await two.keeper.load();
    await settled();
    expect(bigStorage.update).toHaveBeenCalled();
    expect(store.has("predTaste:tester")).toBe(false);
    two.keeper.stop();
  });
  it("a save teaches the favorites' part at once, and isn't an update to ask for", async () => {
    vi.useFakeTimers();
    const { keeper, log, asked, rec, fitter } = open();
    await keeper.load();
    await vi.advanceTimersByTimeAsync(100);
    const n = asked.filter((a) => a === "favs").length;
    const yes = { 9: { at: 5, feats: ["fox"] } };
    log.store.set((k) => addNews(k, { ...emptyNews(k.epoch), yes }, Date.now()));
    expect(keeper.fresh(rec.store.get())).toBe(true);
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked.filter((a) => a === "favs")).toHaveLength(n + 1);
    expect(vi.mocked(fitter.fit).mock.calls.map(([j]) => j).filter((j) => j.what === "favs").at(-1)).toMatchObject({ yes });
    // nothing new, nothing done; Clear takes it back
    looks(log, 1);
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked.filter((a) => a === "favs")).toHaveLength(n + 1);
    log.store.set(emptyKept("b"));
    expect(keeper.store.get()).toBeNull();
    await vi.advanceTimersByTimeAsync(9000);
    expect(asked.filter((a) => a === "favs")).toHaveLength(n + 2);
    expect(keeper.store.get()).toMatchObject({ epoch: "b", yes: "" });
    keeper.stop();
    vi.useRealTimers();
  });
});
