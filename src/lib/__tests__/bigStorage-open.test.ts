import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Follow-ups batch 2: `bigStorage.open` has no timeout. A hand-made `indexedDB` (no package): its open request answers
 * only when the test says so, the way Safari and some private modes never do.
 */
interface FakeReq {
  result: unknown;
  error: unknown;
  onupgradeneeded: (() => void) | null;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  onblocked: (() => void) | null;
}
let requests: FakeReq[];
let closed: number;

/** A connection whose one record is `value`. */
function fakeDb(value: unknown) {
  return {
    close: () => void closed++,
    onversionchange: null as null | (() => void),
    createObjectStore: () => ({}),
    transaction: () => ({
      objectStore: () => ({
        get: () => {
          const r: { result?: unknown; onsuccess?: () => void } = {};
          queueMicrotask(() => {
            r.result = value;
            r.onsuccess?.();
          });
          return r;
        },
      }),
    }),
  };
}

async function load() {
  vi.resetModules();
  return await import("../bigStorage");
}
const answer = (r: FakeReq, value: unknown = "kept") => {
  r.result = fakeDb(value);
  r.onsuccess?.();
};

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  closed = 0;
  vi.stubGlobal("indexedDB", {
    open: () => {
      const r: FakeReq = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      requests.push(r);
      return r;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What a promise settles to, once timers have run: "pending" if it hasn't. */
function watch<T>(p: Promise<T>) {
  const out: { state: "pending" | "done"; value?: T } = { state: "pending" };
  void p.then((value) => Object.assign(out, { state: "done", value }));
  return out;
}

describe("bigStorage when indexedDB.open never answers", () => {
  it("available, get and set settle softly within the timeout instead of waiting forever", async () => {
    const { bigStorage, OPEN_TIMEOUT_MS } = await load();
    const a = watch(bigStorage.available());
    const g = watch(bigStorage.get("k"));
    const s = watch(bigStorage.set("k", 1));
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 1);
    expect(a).toEqual({ state: "done", value: false });
    expect(g).toEqual({ state: "done", value: undefined });
    expect(s).toEqual({ state: "done", value: false });
  });

  it("the next call opens afresh, and works if the browser answers this time", async () => {
    const { bigStorage, OPEN_TIMEOUT_MS, OPEN_BACKOFF_MS } = await load();
    const first = watch(bigStorage.available());
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 1);
    expect(first.value).toBe(false);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(OPEN_BACKOFF_MS);
    const next = watch(bigStorage.get<string>("k"));
    expect(requests).toHaveLength(2);
    answer(requests[1], "stored");
    await vi.advanceTimersByTimeAsync(0);
    expect(next).toEqual({ state: "done", value: "stored" });
  });

  it("a connection that opens after the timeout is closed, not kept", async () => {
    const { bigStorage, OPEN_TIMEOUT_MS, OPEN_BACKOFF_MS } = await load();
    void bigStorage.available();
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 1);
    answer(requests[0]);
    expect(closed).toBe(1);
    // and the next call, once the backoff is over, does not reuse it
    await vi.advanceTimersByTimeAsync(OPEN_BACKOFF_MS);
    void bigStorage.available();
    expect(requests).toHaveLength(2);
  });

  it("a blocked open fails at once, and the next call tries again", async () => {
    const { bigStorage } = await load();
    const a = watch(bigStorage.available());
    requests[0].onblocked?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(a).toEqual({ state: "done", value: false });
    void bigStorage.available();
    expect(requests).toHaveLength(2);
  });

  it("an open that answers in time is kept: one open serves every call", async () => {
    const { bigStorage } = await load();
    const a = watch(bigStorage.available());
    answer(requests[0]);
    await vi.advanceTimersByTimeAsync(0);
    expect(a.value).toBe(true);
    expect(await bigStorage.available()).toBe(true);
    expect(requests).toHaveLength(1);
  });
});

describe("after a timeout (review round 1)", () => {
  it("calls during the backoff fail at once and make no new open request; after it, one is made", async () => {
    const { bigStorage, OPEN_TIMEOUT_MS, OPEN_BACKOFF_MS } = await load();
    void bigStorage.available();
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 1);
    for (let i = 0; i < 5; i++) {
      const a = watch(bigStorage.available());
      const g = watch(bigStorage.get("k"));
      await vi.advanceTimersByTimeAsync(0);
      expect(a).toEqual({ state: "done", value: false });
      expect(g).toEqual({ state: "done", value: undefined });
    }
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(OPEN_BACKOFF_MS);
    void bigStorage.available();
    expect(requests).toHaveLength(2);
  });
});
