import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearInboxMemory, forget, list, MEMORY_CAP, remember } from "@/lib/ib/inboxMemory";

/** What Following remembers of the inbox: per account, capped, upserted, and never trusted when it reads back wrong. */
let ls: Map<string, string>;
beforeEach(() => {
  ls = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
    get length() {
      return ls.size;
    },
    key: (i: number) => [...ls.keys()][i] ?? null,
  });
});

const t = (n: number) => `2026-11-29 12:00:00.${String(n).padStart(6, "0")}`;
const KEY = "e621.ib.inbox:some_one";

describe("inboxMemory", () => {
  it("keeps what it is given, newest inbox time first, ties by the higher id", () => {
    remember("Some_One", [["10", t(1)], ["30", t(3)], ["20", t(3)], ["40", "2026-11-29 12:00:00.3+00"]]);
    expect(list("some_one")).toEqual([["40", t(300000)], ["30", t(3)], ["20", t(3)], ["10", t(1)]]);
    expect(ls.has(KEY)).toBe(true);
  });

  it("holds 1000 and lets the oldest drop off", () => {
    remember("some_one", Array.from({ length: MEMORY_CAP + 20 }, (_, i) => [String(1000 + i), t(i + 1)] as const));
    const rows = list("some_one");
    expect(rows).toHaveLength(MEMORY_CAP);
    expect(rows[0][1]).toBe(t(MEMORY_CAP + 20));
    expect(rows.at(-1)![1]).toBe(t(21));
    expect(JSON.parse(ls.get(KEY)!)).toHaveLength(MEMORY_CAP);
  });

  it("is one memory per account, the name in any case", () => {
    remember("some_one", [["10", t(1)]]);
    remember("Other_One", [["20", t(2)]]);
    expect(list("SOME_ONE")).toEqual([["10", t(1)]]);
    expect(list("other_one")).toEqual([["20", t(2)]]);
    expect(list("third")).toEqual([]);
  });

  it("a newer time for the same id wins; an older one doesn't", () => {
    remember("some_one", [["10", t(5)]]);
    remember("some_one", [["10", t(9)]]);
    expect(list("some_one")).toEqual([["10", t(9)]]);
    remember("some_one", [["10", t(2)]]);
    expect(list("some_one")).toEqual([["10", t(9)]]);
  });

  it("doesn't write when nothing changes, or when what is new falls under the cap", () => {
    remember("some_one", Array.from({ length: MEMORY_CAP }, (_, i) => [String(1000 + i), t(i + 100)] as const));
    const set = vi.spyOn(localStorage, "setItem");
    remember("some_one", [["1000", t(100)], ["5", t(100)]]);
    remember("some_one", [["1001", t(1)]]);
    expect(set).not.toHaveBeenCalled();
    remember("some_one", [["9999", t(5000)]]);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("leaves out an id or a time that isn't one", () => {
    remember("some_one", [["0", t(1)], ["12345678901", t(1)], ["abc", t(1)], ["7", "garbage"], ["8", null], ["9", t(1)]]);
    expect(list("some_one")).toEqual([["9", t(1)]]);
  });

  it("forgets ids, and the key with the last of them", () => {
    remember("some_one", [["10", t(1)], ["20", t(2)]]);
    forget("some_one", ["10", "99"]);
    expect(list("some_one")).toEqual([["20", t(2)]]);
    forget("some_one", ["20"]);
    expect(ls.has(KEY)).toBe(false);
  });

  it("clears one account's memory, or every account's, and nothing else", () => {
    remember("some_one", [["10", t(1)]]);
    remember("other_one", [["20", t(2)]]);
    ls.set("e6ss:v1:other", "x");
    clearInboxMemory("Some_One");
    expect(list("some_one")).toEqual([]);
    expect(list("other_one")).toHaveLength(1);
    clearInboxMemory();
    expect(list("other_one")).toEqual([]);
    expect(ls.get("e6ss:v1:other")).toBe("x");
  });

  it("reads corrupt or foreign data as empty, and drops the rows that aren't ours", () => {
    for (const bad of ["{", "null", "42", '{"a":1}', '"x"']) {
      ls.set(KEY, bad);
      expect(list("some_one")).toEqual([]);
    }
    ls.set(KEY, JSON.stringify([["10", t(1)], ["x", t(1)], ["11"], ["12", 5], { a: 1 }, ["13", "nope"], ["14", t(2), "extra"]]));
    expect(list("some_one")).toEqual([["10", t(1)]]);
    // a write over junk starts clean
    remember("some_one", [["20", t(3)]]);
    expect(list("some_one")).toEqual([["20", t(3)], ["10", t(1)]]);
  });

  it("never throws when storage does", () => {
    const boom = () => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom, key: boom, length: 1 });
    expect(list("some_one")).toEqual([]);
    expect(() => remember("some_one", [["10", t(1)]])).not.toThrow();
    expect(() => forget("some_one", ["10"])).not.toThrow();
    expect(() => clearInboxMemory("some_one")).not.toThrow();
    expect(() => clearInboxMemory()).not.toThrow();
  });
});
