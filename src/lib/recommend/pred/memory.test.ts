import { describe, expect, it } from "vitest";
import type { Look } from "./looks";
import { addNews, emptyKept, emptyNews, isDone, LOOKS_DAYS, LOOKS_MAX, readKept, SEEN_MAX, type News } from "./memory";

const NOW = 1_800_000_000_000;
const look = (id: number, ms = 3000, at = NOW - 1000): Look => ({ id, at, s: "feed", m: "image", ms });
const news = (looks: Look[], more: Partial<News> = {}): News => ({ ...emptyNews(""), looks, feats: Object.fromEntries(looks.map((l) => [l.id, [`t${l.id}`]])), ...more });

describe("what pred mode keeps", () => {
  it("two tabs' news both land, in either order", () => {
    const a = addNews(addNews(emptyKept(), news([look(1)]), NOW), news([look(2)]), NOW);
    expect(Object.keys(a.seen)).toEqual(["1", "2"]);
    expect(a.feats).toEqual({ 1: ["t1"], 2: ["t2"] });
    expect(a.since).toBe(NOW - 1000);
  });
  it("news from before a Clear is dropped", () => {
    const cleared = emptyKept("b");
    expect(addNews(cleared, news([look(1)]), NOW)).toBe(cleared);
  });
  it("stays inside its limits, newest first to stay, and drops features no look uses", () => {
    const many = Array.from({ length: LOOKS_MAX + 10 }, (_, i) => look(i + 1, 3000, NOW - (LOOKS_MAX + 10 - i)));
    const k = addNews(emptyKept(), news([look(999_999, 3000, NOW - (LOOKS_DAYS + 1) * 86_400_000), ...many]), NOW);
    expect(k.looks).toHaveLength(LOOKS_MAX);
    expect(k.looks[0].id).toBe(11);
    expect(Object.keys(k.feats)).toHaveLength(LOOKS_MAX);
    // (a twentieth over before it's cut back)
    const seen = Object.fromEntries(Array.from({ length: SEEN_MAX * 1.05 }, (_, i) => [i + 1, [i, 1, 1] as [number, number, number]]));
    const full = addNews({ ...emptyKept(), seen }, news([look(500_000)]), NOW);
    expect(Object.keys(full.seen)).toHaveLength(SEEN_MAX);
    expect(full.seen[1]).toBeUndefined();
    expect(full.seen[500_000]).toBeDefined();
  });
  it("a seen post is done with, except after one glimpse", () => {
    let k = addNews(emptyKept(), news([look(1, 5000), look(2, 400)]), NOW);
    expect([isDone(k, 1), isDone(k, 2), isDone(k, 3)]).toEqual([true, false, false]);
    k = addNews(k, news([look(2, 400, NOW)]), NOW);
    expect(isDone(k, 2)).toBe(true);
    // a grid tile has no time: it was in full view, so it was seen
    k = addNews(k, news([{ id: 4, at: NOW, s: "grid", m: "image" }]), NOW);
    expect(isDone(k, 4)).toBe(true);
  });
  it("Not interested, and taking it back", () => {
    let k = addNews(emptyKept(), news([], { no: { 7: { at: NOW, feats: ["x"] } } }), NOW);
    expect(isDone(k, 7)).toBe(true);
    k = addNews(k, news([], { no: { 7: null } }), NOW);
    expect(isDone(k, 7)).toBe(false);
  });
  it("anything of another shape reads as nothing kept", () => {
    for (const x of [undefined, null, 3, "x", [], { v: 2 }, { v: 1, looks: {}, seen: {}, no: {}, feats: {} }]) expect(readKept(x)).toEqual(emptyKept());
    const k = addNews(emptyKept(), news([look(1)]), NOW);
    expect(readKept(JSON.parse(JSON.stringify(k)))).toEqual(k);
  });
});

describe("a look told twice", () => {
  it("is one look, the later telling, in one lot of news or two", () => {
    const [short, long] = [look(1, 200), look(1, 9000)];
    const once = addNews(emptyKept(), news([short, long]), NOW);
    const twice = addNews(addNews(emptyKept(), news([short]), NOW), news([long]), NOW);
    for (const k of [once, twice]) {
      expect(k.looks).toEqual([long]);
      expect(k.seen[1][1]).toBe(1);
    }
  });
  it("adding to a full log stays quick", () => {
    const full = addNews(emptyKept(), news(Array.from({ length: LOOKS_MAX }, (_, i) => look(i + 1, 1000 + i, NOW - i))), NOW);
    const t = performance.now();
    for (let i = 0; i < 10; i++) addNews(full, news([look(900_000 + i)]), NOW);
    // (about 5 ms each on a laptop; growing with the square it was 40)
    expect((performance.now() - t) / 10).toBeLessThan(60);
  });
  it("keeps what was saved or shared, and reads a record from before it did", () => {
    const { yes, ...before } = addNews(emptyKept(), news([look(1)]), NOW);
    expect(yes).toBeUndefined();
    expect(readKept(before)).toEqual(before);
    const k = addNews(before, news([], { yes: { 7: { at: NOW, feats: ["x"] } } }), NOW);
    expect(readKept(structuredClone(k)).yes).toEqual({ 7: { at: NOW, feats: ["x"] } });
    expect(addNews(k, news([look(2)]), NOW).yes).toEqual(k.yes);
    expect(isDone(k, 7)).toBe(false);
  });
});
