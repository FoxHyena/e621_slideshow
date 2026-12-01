import { describe, expect, it } from "vitest";
import { createIbFollowing, SESSION_MS, type Kv } from "../ibFollowing";

/** Inkbunny Following's marker M and threshold T (PLAN P7; O7.1, O7.5): per account, 12 h sessions, M only forward. */
const kv = (): Kv & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void (v === null ? data.delete(k) : data.set(k, v)) };
};
const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const clock = (start = NOW) => {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
};

describe("first sign-in (decision 5, O7.5)", () => {
  it("has no marker: T is now minus 7 days, and the older-posts footnote shows", () => {
    const c = clock();
    const f = createIbFollowing(kv(), c.now);
    const s = f.open("Some_One");
    expect(s).toMatchObject({ user: "some_one", threshold: "2026-11-23 12:00:00.000000", marker: null, first: true, olderNote: true, marked: false });
  });

  it("the footnote is once, ever: a later session of a still-unmarked account is first but silent", () => {
    const c = clock();
    const store = kv();
    createIbFollowing(store, c.now).open("some_one");
    c.advance(SESSION_MS + 1);
    const again = createIbFollowing(store, c.now).open("some_one");
    expect(again).toMatchObject({ first: true, olderNote: false });
    expect(again.threshold).toBe("2026-11-24 00:00:00.000000"); // seven days back from then, to the second
  });
});

describe("T (O7.1)", () => {
  it("is kept for the session: a reload an hour later reads the same T, even after the marker moved", () => {
    const c = clock();
    const store = kv();
    const a = createIbFollowing(store, c.now);
    const first = a.open("some_one").threshold;
    a.mark("2026-11-30 11:00:00.000000");
    c.advance(60 * 60_000);
    const reload = createIbFollowing(store, c.now).open("some_one");
    expect(reload.threshold).toBe(first); // marking moves M, never T
    expect(reload.marker).toBe("2026-11-30 11:00:00.000000");
    expect(reload.marked).toBe(true); // and the reload knows it was marked this session
  });

  it("after 12 hours the next session starts from the marker", () => {
    const c = clock();
    const store = kv();
    const a = createIbFollowing(store, c.now);
    a.open("some_one");
    a.mark("2026-11-30 11:00:00.000000");
    c.advance(SESSION_MS);
    const next = createIbFollowing(store, c.now).open("some_one");
    expect(next).toMatchObject({ threshold: "2026-11-30 11:00:00.000000", marker: "2026-11-30 11:00:00.000000", first: false, olderNote: false, marked: false });
  });

  it("opening again for the same account changes nothing; another account has its own", () => {
    const c = clock();
    const f = createIbFollowing(kv(), c.now);
    const a = f.open("some_one");
    c.advance(1000);
    expect(f.open("Some_One")).toBe(a);
    f.mark("2026-11-30 11:00:00.000000");
    const b = f.open("other_one");
    expect(b).toMatchObject({ user: "other_one", marker: null, marked: false });
    expect(f.open("some_one")).toMatchObject({ marker: "2026-11-30 11:00:00.000000", marked: true });
  });

  it("a clock set back, or a record that isn't one, starts a new session", () => {
    const c = clock();
    const store = kv();
    createIbFollowing(store, c.now).open("some_one");
    const back = clock(NOW - 3600_000);
    expect(createIbFollowing(store, back.now).open("some_one").threshold).toBe("2026-11-23 11:00:00.000000");
    store.data.set("ib-threshold:other", "not json");
    store.data.set("ib-seen:other", "\"junk\"");
    expect(createIbFollowing(store, c.now).open("other")).toMatchObject({ first: true, marker: null });
  });
});

describe("M only moves forward", () => {
  it("an earlier time never moves it back, and it is kept for the next visit", () => {
    const c = clock();
    const store = kv();
    const f = createIbFollowing(store, c.now);
    f.open("some_one");
    f.mark("2026-11-30 11:00:00.000000");
    f.mark("2026-11-29 11:00:00.000000");
    expect(f.store.get().marker).toBe("2026-11-30 11:00:00.000000");
    expect(JSON.parse(store.data.get("ib-seen:some_one")!)).toBe("2026-11-30 11:00:00.000000");
    f.mark("2026-11-30 11:00:00.000001"); // one microsecond on
    expect(f.store.get().marker).toBe("2026-11-30 11:00:00.000001");
  });

  it("marking clears the pill's flag and ignores a time that isn't one", () => {
    const f = createIbFollowing(kv(), clock().now);
    f.open("some_one");
    f.setNewer(true);
    f.mark("whenever");
    expect(f.store.get()).toMatchObject({ marker: null, marked: false, newer: true });
    f.mark("2026-11-30 11:00:00+00");
    expect(f.store.get()).toMatchObject({ marker: "2026-11-30 11:00:00.000000", marked: true, newer: false });
  });
});
