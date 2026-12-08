import { beforeEach, describe, expect, it, vi } from "vitest";
import { e6Id, ibKey } from "@/lib/ib/ids";
import { pruned, SNOOZE_MS, snoozedPost, snoozeKey, untilLabel, untilOf } from "@/lib/snooze";
import { storage } from "@/lib/storage";
import { createSnoozes } from "@/state/snoozes";
import { makePost } from "./fixtures";

/** Snooze an artist for 7 days (UX "Snooze"): the rule, the store, and what the device keeps. */

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const DAY = 86_400_000;

let ls: Map<string, string>;
let refuse = false;
beforeEach(() => {
  ls = new Map();
  refuse = false;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (refuse) throw new Error("QuotaExceededError");
      ls.set(k, v);
    },
    removeItem: (k: string) => void ls.delete(k),
  });
});

const e6 = (artist: string[] | undefined) => makePost({ id: e6Id(7), tags: { artist, general: ["wolf"] } });
const ib = (name: string, tagged = name.toLowerCase()) => makePost({ id: ibKey(31, 0), uploader_name: name, tags: { artist: [tagged], general: [] } });

describe("the rule", () => {
  it("keys an artist by site and lower-cased name: an Inkbunny name is never an e621 one", () => {
    expect(snoozeKey("e6", " Fox_Artist ")).toBe("e6:fox_artist");
    expect(snoozeKey("ib", "Fox_Artist")).toBe("ib:fox_artist");
    const map = { [snoozeKey("e6", "fox_artist")]: NOW + DAY };
    expect(snoozedPost(map, e6(["fox_artist"]), NOW)).toBe(true);
    expect(snoozedPost(map, ib("Fox_Artist"), NOW)).toBe(false);
    const other = { [snoozeKey("ib", "fox_artist")]: NOW + DAY };
    expect(snoozedPost(other, ib("Fox_Artist"), NOW)).toBe(true);
    expect(snoozedPost(other, e6(["fox_artist"]), NOW)).toBe(false);
  });

  it("hides a post when any of its artists sleeps, and never one without an artist", () => {
    const map = { [snoozeKey("e6", "otter")]: NOW + DAY };
    expect(snoozedPost(map, e6(["fox_artist", "otter"]), NOW)).toBe(true);
    expect(snoozedPost(map, e6(["fox_artist"]), NOW)).toBe(false);
    expect(snoozedPost(map, e6(undefined), NOW)).toBe(false);
    // the placeholders and warnings aren't people
    expect(snoozedPost({ [snoozeKey("e6", "conditional_dnp")]: NOW + DAY }, e6(["conditional_dnp"]), NOW)).toBe(false);
    expect(snoozedPost({}, e6(["otter"]), NOW)).toBe(false);
  });

  it("an Inkbunny post is its uploader's, whatever case the name is in", () => {
    const map = { [snoozeKey("ib", "some_one")]: NOW + DAY };
    expect(snoozedPost(map, ib("Some_One"), NOW)).toBe(true);
    expect(snoozedPost(map, ib("Someone_Else"), NOW)).toBe(false);
  });

  it("ends at its time, to the millisecond", () => {
    const map = { [snoozeKey("e6", "otter")]: NOW + 1000 };
    expect(untilOf(map, "e6", "Otter", NOW)).toBe(NOW + 1000);
    expect(untilOf(map, "e6", "otter", NOW + 999)).toBe(NOW + 1000);
    expect(untilOf(map, "e6", "otter", NOW + 1000)).toBeNull();
    expect(snoozedPost(map, e6(["otter"]), NOW + 1000)).toBe(false);
  });

  it("prunes what has ended, and keeps the same object when nothing has", () => {
    const live = { "e6:a": NOW + 5, "ib:b": NOW + 9 };
    expect(pruned(live, NOW)).toBe(live);
    expect(pruned({ ...live, "e6:old": NOW - 1, "e6:now": NOW }, NOW)).toEqual(live);
  });

  it("says when it ends: the date, or the time in its last day", () => {
    expect(untilLabel(Date.UTC(2026, 11, 14, 12), Date.UTC(2026, 11, 7, 12))).toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (Dec 14|Dec 13|Dec 15)$/);
    expect(untilLabel(new Date(2026, 11, 7, 15, 40).getTime(), new Date(2026, 11, 7, 9, 0).getTime())).toBe("today, 3:40 PM");
  });
});

describe("what the device keeps", () => {
  it("reads back what was written, without the ended ones", () => {
    storage.saveSnoozes({ "e6:fox": NOW + DAY, "ib:old": NOW - 1 });
    expect(storage.loadSnoozes(NOW)).toEqual({ "e6:fox": NOW + DAY });
  });

  it("writes nothing for no snoozes (the key goes)", () => {
    storage.saveSnoozes({ "e6:fox": NOW + DAY });
    storage.saveSnoozes({});
    expect(ls.size).toBe(0);
  });

  it("reads a corrupt or odd record as none", () => {
    for (const bad of ["{not json", "[1,2]", '"text"', "null", "42", '{"e6:fox":"soon"}', '{"fox":123456789999999}', '{"e6:fox":null}']) {
      ls.set("e6ss:v1:snoozes", bad);
      expect(storage.loadSnoozes(NOW)).toEqual({});
    }
  });

  it("keeps the good entries of a half-good record", () => {
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:fox": NOW + DAY, "x:fox": NOW + DAY, "ib:": 0, "ib:otter": "later", "ib:ok": NOW + 1 }));
    expect(storage.loadSnoozes(NOW)).toEqual({ "e6:fox": NOW + DAY, "ib:ok": NOW + 1 });
  });
});

describe("the store", () => {
  const make = (t = { now: NOW }, woke = vi.fn()) => ({ api: createSnoozes(() => t.now, storage.saveSnoozes, woke), t, woke });

  it("snoozes for 7 days from now, and says when it ends", () => {
    const { api } = make();
    expect(api.snooze("e6", "Fox_Artist")).toBe(NOW + SNOOZE_MS);
    expect(SNOOZE_MS).toBe(7 * DAY);
    expect(api.until("e6", "fox_artist")).toBe(NOW + 7 * DAY);
    expect(JSON.parse(ls.get("e6ss:v1:snoozes")!)).toEqual({ "e6:fox_artist": NOW + 7 * DAY });
  });

  it("hides their posts, and nobody else's", () => {
    const { api } = make();
    api.snooze("e6", "fox_artist");
    expect(api.hides(e6(["fox_artist"]))).toBe(true);
    expect(api.hides(e6(["otter"]))).toBe(false);
    expect(api.hides(ib("fox_artist"))).toBe(false);
  });

  it("wakes at once, and tells the screens (Undo of a snooze is a wake)", () => {
    const { api, woke } = make();
    api.snooze("e6", "fox_artist");
    api.wake("e6", "fox_artist");
    expect(api.until("e6", "fox_artist")).toBeNull();
    expect(api.hides(e6(["fox_artist"]))).toBe(false);
    expect(woke).toHaveBeenCalledOnce();
    expect(ls.has("e6ss:v1:snoozes")).toBe(false);
  });

  it("puts a snooze back to the end it had (Undo of a wake)", () => {
    const { api } = make();
    const until = api.snooze("ib", "Some_One");
    api.wake("ib", "Some_One");
    api.snooze("ib", "Some_One", until);
    expect(api.until("ib", "some_one")).toBe(until);
  });

  it("ends on its own after 7 days", () => {
    const { api, t } = make();
    api.snooze("e6", "fox_artist");
    t.now = NOW + 7 * DAY - 1;
    expect(api.hides(e6(["fox_artist"]))).toBe(true);
    t.now = NOW + 7 * DAY;
    expect(api.until("e6", "fox_artist")).toBeNull();
    expect(api.hides(e6(["fox_artist"]))).toBe(false);
  });

  it("drops the ended ones the next time it writes", () => {
    const { api, t } = make();
    api.snooze("e6", "old_one");
    t.now = NOW + 8 * DAY;
    api.snooze("ib", "new_one");
    expect(Object.keys(api.store.get())).toEqual(["ib:new_one"]);
    expect(Object.keys(JSON.parse(ls.get("e6ss:v1:snoozes")!))).toEqual(["ib:new_one"]);
  });

  it("starts from what the device kept, minus what ended while it was away", () => {
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:kept": NOW + DAY, "e6:gone": NOW - DAY }));
    const { api } = make();
    expect(api.store.get()).toEqual({ "e6:kept": NOW + DAY });
  });

  it("keeps working for the visit when the device refuses the write", () => {
    refuse = true;
    const { api } = make();
    expect(() => api.snooze("e6", "fox_artist")).not.toThrow();
    expect(api.until("e6", "fox_artist")).toBe(NOW + SNOOZE_MS);
    expect(ls.has("e6ss:v1:snoozes")).toBe(false);
    expect(() => api.wake("e6", "fox_artist")).not.toThrow();
  });

  it("starts empty from a corrupt record, and writes over it", () => {
    ls.set("e6ss:v1:snoozes", "{nope");
    const { api } = make();
    expect(api.store.get()).toEqual({});
    api.snooze("e6", "fox_artist");
    expect(JSON.parse(ls.get("e6ss:v1:snoozes")!)).toEqual({ "e6:fox_artist": NOW + SNOOZE_MS });
  });

  it("keeps the two sites' namesakes apart, one wake leaving the other asleep", () => {
    const { api } = make();
    api.snooze("e6", "fox");
    api.snooze("ib", "fox");
    api.wake("e6", "fox");
    expect(api.until("e6", "fox")).toBeNull();
    expect(api.until("ib", "fox")).not.toBeNull();
  });

  it("clears every snooze at once", () => {
    const { api } = make();
    api.snooze("e6", "a");
    api.snooze("ib", "b");
    api.clear();
    expect(api.store.get()).toEqual({});
    expect(ls.has("e6ss:v1:snoozes")).toBe(false);
  });
});
