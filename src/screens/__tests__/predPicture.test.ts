import { describe, expect, it } from "vitest";
import { DEFAULT_DATE_FILTER } from "@/lib/query/date";
import { POPULAR } from "@/lib/recommend/pred/blend";
import { popularFor, slots } from "../PredPicture";

describe("the mix's squares (DESIGN.md Tune, How Pred mode picks)", () => {
  const count = (of: ReturnType<typeof slots>, s: string) => of.filter((x) => x === s).length;
  it("are two stretches of 20: three in ten older, and one try, at the end of the second", () => {
    const all = slots(true);
    expect(all).toHaveLength(40);
    expect(count(all.slice(0, 20), "old")).toBe(6);
    expect(count(all, "try")).toBe(1);
    expect(all[39]).toBe("try");
    // the first of them comes after new ones
    expect(all.indexOf("old")).toBe(3);
  });
  it("have nothing older with a Date set by hand", () => {
    const all = slots(false);
    expect(all).toHaveLength(40);
    expect(count(all, "old")).toBe(0);
    expect(count(all, "try")).toBe(1);
  });
});

describe("what popular counts for", () => {
  const now = Date.parse("2026-12-22T18:00:00Z");
  const on = { ...DEFAULT_DATE_FILTER, enabled: true };
  it("is a week's share for a week or less", () => {
    expect(popularFor(DEFAULT_DATE_FILTER, now)).toBe(POPULAR.week);
    expect(popularFor({ ...on, preset: "today" }, now)).toBe(POPULAR.week);
    expect(popularFor({ ...on, preset: "yesterday" }, now)).toBe(POPULAR.week);
    expect(popularFor({ ...on, preset: "week" }, now)).toBe(POPULAR.week);
    expect(popularFor({ ...on, mode: "after", date: "2026-12-18" }, now)).toBe(POPULAR.week);
  });
  it("is more once older posts are in it", () => {
    expect(popularFor({ ...on, preset: "month" }, now)).toBe(POPULAR.older);
    expect(popularFor({ ...on, mode: "within", amount: 30, unit: "days" }, now)).toBe(POPULAR.older);
    expect(popularFor({ ...on, mode: "before", date: "2026-12-20" }, now)).toBe(POPULAR.older);
    expect(popularFor({ ...on, mode: "between", date: "2026-01-01", date2: "2026-12-20" }, now)).toBe(POPULAR.older);
  });
});
