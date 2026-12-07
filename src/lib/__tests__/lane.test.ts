import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGE_MS, BACKOFF_MS, E621Error, isAbort, resetLane, searchPosts, skipBackOff, whenSettled } from "../e621/client";

/** The request lane (ENGINEERING §3): one at a time, by priority with aging, a shared back-off. */

let started: { tags: string; at: number }[];
let status: (tags: string) => number;
const t0 = 1_000_000;

beforeEach(() => {
  vi.useFakeTimers({ now: t0 });
  resetLane();
  started = [];
  status = () => 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      const tags = url.searchParams.get("tags") ?? "";
      started.push({ tags, at: Date.now() });
      // Each answer takes 100 ms; "slow" takes 7 s.
      await new Promise((r) => setTimeout(r, tags === "slow" ? 7000 : 100));
      const s = status(tags);
      return new Response(s === 200 ? "[]" : JSON.stringify({ message: "busy" }), { status: s });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const run = (tags: string, lane: "user" | "page" | "bg", signal?: AbortSignal) =>
  searchPosts(tags, 1, 1, null, signal, lane).catch((e) => e);

describe("request lane", () => {
  it("runs one request at a time, 550 ms apart, the most urgent first", async () => {
    const all = [run("first", "user"), run("bg", "bg"), run("page", "page"), run("user", "user")];
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(started.map((s) => s.tags)).toEqual(["first", "user", "page", "bg"]);
    for (let i = 1; i < started.length; i++) expect(started[i].at - started[i - 1].at).toBeGreaterThanOrEqual(550);
  });

  it("lets a task that has waited long enough go before newer, more urgent ones", async () => {
    // A slow request holds the lane while the bg task ages two levels (bg → user).
    const all = [run("slow", "user"), run("old bg", "bg")];
    await vi.advanceTimersByTimeAsync(2 * AGE_MS + 500);
    all.push(run("late user", "user"));
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(started.map((s) => s.tags)).toEqual(["slow", "old bg", "late user"]);
  });

  it("Try now lifts the back-off at once, but keeps the 550 ms gap", async () => {
    status = (t) => (t === "busy" ? 429 : 200);
    const a = run("busy", "user");
    await vi.advanceTimersByTimeAsync(200);
    expect((await a).status).toBe(429);
    const b = run("again", "user");
    await vi.advanceTimersByTimeAsync(1000);
    expect(started.map((s) => s.tags)).toEqual(["busy"]); // still paused
    skipBackOff();
    await vi.advanceTimersByTimeAsync(0);
    expect(started.map((s) => s.tags)).toEqual(["busy", "again"]);
    expect(started[1].at - started[0].at).toBeLessThan(BACKOFF_MS);
    expect(started[1].at - started[0].at).toBeGreaterThanOrEqual(550);
    await vi.runAllTimersAsync();
    await b;
  });

  it("pauses the whole lane for 5 s after a 429", async () => {
    status = (t) => (t === "busy" ? 429 : 200);
    const a = run("busy", "user");
    const b = run("other", "page");
    await vi.runAllTimersAsync();
    expect((await a).status).toBe(429);
    await b;
    expect(started[1].at - started[0].at).toBeGreaterThanOrEqual(BACKOFF_MS);
  });

  it("drops a waiting task whose signal aborts, without fetching it", async () => {
    const ctl = new AbortController();
    const a = run("first", "user");
    const b = run("dropped", "page", ctl.signal);
    ctl.abort();
    await vi.runAllTimersAsync();
    await a;
    expect(isAbort(await b)).toBe(true);
    expect(started.map((s) => s.tags)).toEqual(["first"]);
  });

  it("settles once what was asked after the wait began has run and nothing waits, then lets the check go", async () => {
    let settled = false;
    const w = whenSettled(5000).then(() => (settled = true));
    // nothing asked yet: a launch's screen asks a moment later
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(false);
    const all = [run("first page", "user"), run("count", "user")];
    await vi.advanceTimersByTimeAsync(300);
    expect(settled).toBe(false); // "count" still waits for its turn
    await vi.advanceTimersByTimeAsync(500);
    expect(settled).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
    // the check queued then goes after both, still one at a time
    const check = run("check", "bg");
    await vi.runAllTimersAsync();
    await Promise.all([...all, check, w]);
    expect(started.map((s) => s.tags)).toEqual(["first page", "count", "check"]);
    for (let i = 1; i < started.length; i++) expect(started[i].at - started[i - 1].at).toBeGreaterThanOrEqual(550);
  });

  it("settles after its ceiling when nothing is asked", async () => {
    let settled = false;
    void whenSettled(2500).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(2400);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toBe(true);
  });
});

describe("a non-JSON answer", () => {
  it("reads as e621 being unreachable (E621Error, status 0), not a SyntaxError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Just a moment...</html>", { status: 200 })));
    const e = await run("x", "user");
    await vi.runAllTimersAsync();
    expect(e).toBeInstanceOf(E621Error);
    expect(e).toMatchObject({ status: 0 });
  });
});

describe("a refused answer", () => {
  const answer = (init: ResponseInit, body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, init)));
  const ask = async (tags: string) => {
    const p = run(tags, "user");
    await vi.runAllTimersAsync();
    return p;
  };
  it("a 403 with an HTML body (a Cloudflare challenge) is status 0, so a saved key is not read as refused", async () => {
    answer({ status: 403, headers: { "content-type": "text/html; charset=UTF-8" } }, "<html>Just a moment...</html>");
    expect(await ask("x")).toMatchObject({ status: 0 });
    answer({ status: 403, headers: { "cf-mitigated": "challenge" } }, "");
    expect(await ask("y")).toMatchObject({ status: 0 });
  });
  it("a 403 with a JSON body is still e621 refusing the key", async () => {
    answer({ status: 403, headers: { "content-type": "application/json" } }, JSON.stringify({ message: "Access denied" }));
    expect(await ask("x")).toMatchObject({ status: 403, message: "Access denied" });
  });
});
