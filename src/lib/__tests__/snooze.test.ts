import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("while the app is open and across tabs", () => {
  afterEach(() => vi.useRealTimers());

  it("ends a snooze on its own at its time: one timer, the store and the device both drop it, the screens are told", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const woke = vi.fn();
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, woke);
    api.snooze("e6", "late");
    vi.advanceTimersByTime(2 * DAY);
    api.snooze("e6", "early", Date.now() + DAY);
    const heard = vi.fn();
    api.store.subscribe(heard);
    vi.advanceTimersByTime(DAY + 100);
    // "early" ended first, "late" is still there
    expect(Object.keys(api.store.get())).toEqual(["e6:late"]);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(woke).toHaveBeenCalledTimes(1);
    expect(Object.keys(JSON.parse(ls.get("e6ss:v1:snoozes")!))).toEqual(["e6:late"]);
    vi.advanceTimersByTime(5 * DAY + 100);
    expect(api.store.get()).toEqual({});
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ls.has("e6ss:v1:snoozes")).toBe(false);
    // nothing left to wait for: no timer
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a snooze Undone has no timer left behind", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, () => {});
    api.snooze("e6", "a");
    api.wake("e6", "a");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an end more than 7 days off (a clock that was ahead) is held to 7 days from now", () => {
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:fox": NOW + 90 * DAY, "e6:ok": NOW + DAY }));
    expect(storage.loadSnoozes(NOW)).toEqual({ "e6:fox": NOW + 7 * DAY, "e6:ok": NOW + DAY });
  });

  it("another tab's snooze isn't written over by this tab's, nor its wake undone", () => {
    const api = createSnoozes(() => NOW, storage.saveSnoozes, () => {});
    // another tab snoozed "other" after this one loaded
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:other": NOW + DAY }));
    api.snooze("e6", "mine");
    expect(Object.keys(JSON.parse(ls.get("e6ss:v1:snoozes")!)).sort()).toEqual(["e6:mine", "e6:other"]);
  });

  it("calling expire again and again leaves one timer, not a chain of them", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, () => {});
    api.snooze("e6", "a");
    for (let i = 0; i < 5; i++) api.expire();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(7 * DAY + 100);
    expect(api.store.get()).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });

  it("another tab's snooze arms this tab's timer too, so it ends here on time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const woke = vi.fn();
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, woke);
    expect(vi.getTimerCount()).toBe(0);
    // another tab snoozed "other" (its end is a day off)
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:other": NOW + DAY }));
    api.reload();
    expect(api.until("e6", "other")).toBe(NOW + DAY);
    expect(vi.getTimerCount()).toBe(1);
    woke.mockClear();
    vi.advanceTimersByTime(DAY + 100);
    expect(api.store.get()).toEqual({});
    expect(woke).toHaveBeenCalledTimes(1);
  });

  it("another tab's wake is this tab's too, and its timer goes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, () => {});
    api.snooze("e6", "a");
    ls.delete("e6ss:v1:snoozes");
    api.reload();
    expect(api.until("e6", "a")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("when this tab's snooze ends it doesn't write over what another tab snoozed meanwhile", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const api = createSnoozes(() => Date.now(), storage.saveSnoozes, () => {});
    api.snooze("e6", "mine", NOW + DAY);
    // another tab wrote "theirs" after this one loaded; this tab doesn't know yet
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:mine": NOW + DAY, "e6:theirs": NOW + 5 * DAY }));
    vi.advanceTimersByTime(DAY + 100);
    expect(Object.keys(JSON.parse(ls.get("e6ss:v1:snoozes")!))).toEqual(["e6:theirs"]);
    expect(api.until("e6", "theirs")).not.toBeNull();
  });

  it("a wake doesn't write over another tab's snooze either", () => {
    const api = createSnoozes(() => NOW, storage.saveSnoozes, () => {});
    api.snooze("e6", "mine");
    ls.set("e6ss:v1:snoozes", JSON.stringify({ "e6:mine": NOW + 7 * DAY, "e6:theirs": NOW + DAY }));
    api.wake("e6", "mine");
    expect(Object.keys(JSON.parse(ls.get("e6ss:v1:snoozes")!))).toEqual(["e6:theirs"]);
  });

  it("the timer waits at most what a timer can hold (2^31 - 1 ms): a longer wait would fire at once", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const spy = vi.spyOn(globalThis, "setTimeout");
    // an end 40 days off (a clock that moved back after it was written, read as is)
    const api = createSnoozes(() => Date.now(), () => {}, () => {});
    api.snooze("e6", "far", NOW + 40 * DAY);
    const delays = spy.mock.calls.map((c) => c[1] as number);
    expect(Math.max(...delays)).toBeLessThanOrEqual(2 ** 31 - 1);
    spy.mockRestore();
  });

  it("keeps a first page whole across a snooze: the device's saved page doesn't change when one starts, ends or is undone", () => {
    const post = makePost({ id: e6Id(5), tags: { artist: ["fox"], general: [] } });
    storage.saveFeedHead("me", { key: "k", at: NOW, posts: [post], rawMax: 5 }, true);
    const api = createSnoozes(() => NOW, storage.saveSnoozes, () => {});
    api.snooze("e6", "fox");
    api.wake("e6", "fox");
    expect(storage.loadFeedHead("me", "k", NOW + 1000, 10 * DAY)?.posts).toHaveLength(1);
  });
});

