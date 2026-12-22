import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Two tabs, one limit (ENGINEERING §3): e621 counts a visitor's requests, not a tab's, so their lanes take turns. */
let started: { tab: string; at: number }[];
let status = 200;
const kept = new Map<string, string>();
/** the line for the lock; a promise that never settles is a tab frozen while it holds it */
let tail: Promise<unknown>;

/** A tab: its own copy of the module, the same storage and locks. */
async function tab(name: string) {
  vi.resetModules();
  const c = await import("../e621/client");
  return { ...c, ask: () => c.searchPosts(name, 1, 1, null).catch((e) => e) };
}
beforeEach(() => {
  vi.useFakeTimers({ now: 2_000_000 });
  started = [];
  status = 200;
  kept.clear();
  tail = Promise.resolve();
  vi.stubGlobal("navigator", {
    locks: {
      request: (_: string, { signal }: { signal?: AbortSignal }, fn: () => unknown) => {
        // as the browser's: an abort takes a request still waiting out of the line
        const p = tail.then(() => (signal?.aborted ? undefined : fn()));
        tail = p.catch(() => {});
        return Promise.race([p, new Promise((_, no) => signal?.addEventListener("abort", () => no(signal.reason)))]);
      },
    },
  });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      started.push({ tab: url.searchParams.get("tags") ?? "", at: Date.now() });
      await new Promise((r) => setTimeout(r, 50));
      return new Response(status === 200 ? "[]" : JSON.stringify({ message: "busy" }), { status });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const gaps = () => started.map((s) => s.at).sort((a, b) => a - b).flatMap((t, i, all) => (i ? [t - all[i - 1]] : []));

describe("the lane across tabs", () => {
  it("three tabs asking at once start 550 ms apart, all of them", async () => {
    const tabs = [await tab("one"), await tab("two"), await tab("three")];
    const all = tabs.flatMap((t) => [t.ask(), t.ask(), t.ask()]);
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(started).toHaveLength(9);
    for (const g of gaps()) expect(g).toBeGreaterThanOrEqual(550);
    expect(started.at(-1)!.at - 2_000_000).toBeLessThan(9 * 550 + 200);
  });

  it("e621 is busy: the other tab waits too; Try now lets this one go at once", async () => {
    const [one, two] = [await tab("one"), await tab("two")];
    status = 429;
    const first = one.ask();
    await vi.advanceTimersByTimeAsync(100);
    expect((await first).status).toBe(429);
    status = 200;
    const other = two.ask();
    await vi.advanceTimersByTimeAsync(3000);
    expect(started).toHaveLength(1);
    const again = one.ask();
    one.skipBackOff();
    await vi.advanceTimersByTimeAsync(700);
    expect(started.map((s) => s.tab)).toEqual(["one", "one"]);
    await vi.runAllTimersAsync();
    await Promise.all([other, again]);
    expect(started).toHaveLength(3);
  });

  it("a tab frozen while it holds the lock doesn't stop this one: it goes on with its own gap", async () => {
    tail = new Promise(() => {});
    const one = await tab("one");
    const all = [one.ask(), one.ask(), one.ask()];
    await vi.advanceTimersByTimeAsync(4000);
    expect(started).toHaveLength(3);
    // the wait for the lock is once, not before every request
    expect(started[0].at - 2_000_000).toBeLessThanOrEqual(1500);
    expect(gaps()).toEqual([550, 550]);
    await Promise.all(all);
  });

  it("a start booked for a request that is then cancelled isn't used by a later one, at another tab's time", async () => {
    const [one, two] = [await tab("one"), await tab("two")];
    const first = two.ask();
    await vi.advanceTimersByTimeAsync(10);
    // booked for 550 ms on, then cancelled
    const ctl = new AbortController();
    const gone = one.searchPosts("gone", 1, 1, null, ctl.signal).catch(() => {});
    await vi.advanceTimersByTimeAsync(100);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(2000);
    const next = two.ask();
    await vi.advanceTimersByTimeAsync(20);
    const mine = one.ask();
    await vi.runAllTimersAsync();
    await Promise.all([first, gone, next, mine]);
    expect(started.map((s) => s.tab)).toEqual(["two", "two", "one"]);
    for (const g of gaps()) expect(g).toBeGreaterThanOrEqual(550);
  });

  it("a time stored far ahead (a clock set wrong) doesn't stop anyone", async () => {
    kept.set("e6ss:lane", String(Date.now() + 3_600_000));
    const one = await tab("one");
    const p = one.ask();
    await vi.advanceTimersByTimeAsync(100);
    await p;
    expect(started).toHaveLength(1);
  });

  it("no locks or no storage: the tab's own gap, as before", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("off");
      },
    });
    const one = await tab("one");
    const all = [one.ask(), one.ask()];
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(gaps()).toEqual([550]);
  });
});
