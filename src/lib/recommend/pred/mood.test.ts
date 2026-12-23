import { describe, expect, it } from "vitest";
import { makePost } from "../../__tests__/fixtures";
import { e6Id, e6Number } from "../../ib/ids";
import { inMood, moodOf, type Felt } from "./mood";

const post = (id: number, tags: string[], artist = `a${id}`) => makePost({ id: e6Id(id), rating: "s", tags: { general: tags, artist: [artist] } } as never);
const felt = (tag: string, said: Felt["said"], fav = false): Felt => ({ feats: [tag, "common"], said, fav });
const ids = (ps: { id: unknown }[]) => ps.map((p) => e6Number(p.id as never));
const list = Array.from({ length: 40 }, (_, i) => post(i + 1, ["common", i % 2 ? "scarf" : "hat"]));
const value = (p: { id: unknown }) => 2 - e6Number(p.id as never) / 40;

describe("tonight's mood", () => {
  it("brings up what you've just stopped at, and keeps every post", () => {
    const out = inMood(list, value, moodOf(Array.from({ length: 12 }, (_, i) => felt(i % 2 ? "scarf" : "hat", i % 2 ? "long" : "pass"))));
    const scarves = (xs: typeof list) => xs.slice(0, 10).filter((p) => p.tags.general!.includes("scarf")).length;
    expect(scarves(out)).toBeGreaterThan(scarves(list));
    // someone whose looks are known to say nothing has no mood
    expect(ids(inMood(list, value, moodOf([felt("scarf", "long")], 0)))).toEqual(ids(list));
    expect(ids(out).sort((a, b) => a - b)).toEqual(ids(list));
  });
  it("only nudges: the best of the list stays ahead of its worst", () => {
    const out = ids(inMood(list, value, moodOf(Array.from({ length: 12 }, (_, i) => felt("scarf", i % 3 ? "long" : null)))));
    expect(out).not.toEqual(ids(list));
    expect(out.indexOf(1)).toBeLessThan(out.indexOf(40));
  });
  it("does nothing with nothing said, and little after one look", () => {
    expect(ids(inMood(list, value, moodOf([felt("scarf", null)])))).toEqual(ids(list));
    const one = ids(inMood(list, value, moodOf([felt("scarf", "long"), felt("hat", null)])));
    expect(Math.max(...one.map((id, i) => Math.abs(i - (id - 1))))).toBeLessThanOrEqual(3);
  });
  it("has nothing to go by when everything is left open alike", () => {
    expect(ids(inMood(list, value, moodOf(Array.from({ length: 12 }, () => felt("scarf", "long")))))).toEqual(ids(list));
  });
  it("fades: what came after counts more", () => {
    const turn = moodOf([...Array.from({ length: 20 }, () => felt("hat", "long")), ...Array.from({ length: 20 }, () => felt("scarf", "long"))]);
    expect(turn.tags.get("scarf")!).toBeGreaterThan(turn.tags.get("hat")! * 2);
  });
  it("keeps an artist's cap across the join", () => {
    const before = [post(100, ["x"], "big"), post(101, ["x"], "big")];
    const rest = [post(1, ["scarf"], "big"), ...list.slice(1)];
    const out = inMood(rest, value, moodOf([felt("scarf", "long"), felt("hat", null)]), { before });
    expect(ids(out).indexOf(1)).toBeGreaterThanOrEqual(17);
  });
  it("holds the looks back when they've been worth nothing, not what was said on purpose", () => {
    const looks = Array.from({ length: 9 }, (_, i) => felt("hat", i % 3 ? "long" : null));
    const m = moodOf([...looks, { ...felt("scarf", null), fav: true }], 0);
    expect(m.sure).toBeGreaterThan(0);
    expect(m.sure).toBeLessThan(0.2);
    expect(m.tags.get("scarf")).toBeGreaterThan(0);
    expect(m.tags.get("hat")).toBe(0);
    expect(moodOf(looks, 0).sure).toBe(0);
  });
});
