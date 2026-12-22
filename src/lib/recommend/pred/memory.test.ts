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
    const seen = Object.fromEntries(Array.from({ length: SEEN_MAX }, (_, i) => [i + 1, [i, 1, 1] as [number, number, number]]));
    const full = addNews({ ...emptyKept(), seen }, news([look(500_000)]), NOW);
    expect(Object.keys(full.seen)).toHaveLength(SEEN_MAX);
    expect(full.seen[1]).toBeUndefined();
    expect(full.seen[500_000]).toBeDefined();
  });
  it("a seen post is done with, except after one glimpse", () => {
    let k = addNews(emptyKept(), news([look(1, 5000), look(2, 400)]), NOW);
    expect([isDone(k, 1), isDone(k, 2), isDone(k, 3)]).toEqual([true, false, false]);
    k = addNews(k, news([look(2, 400)]), NOW);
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
