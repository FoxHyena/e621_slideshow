import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review proofs for the 2026-12-07 smoothness pass (two calls in flight). A fake of the app's own /ib routes,
 * as in ib-client.test.ts.
 */
type Handler = (script: string, f: Record<string, string>) => Response | Promise<Response>;
interface Sent {
  script: string;
  fields: Record<string, string>;
  at: number;
}
let sent: Sent[];
let handler: Handler;
let ss: Map<string, string>;
let lane: typeof import("@/lib/ib/client");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let guests = 0;
const live = new Set<string>();
const inkbunny: Handler = (script, f) => {
  if (script === "login") {
    const sid = `guest${++guests}`;
    live.add(sid);
    return json({ sid, user_id: "0", ratingsmask: "10000" });
  }
  if (!live.has(f.sid)) return json({ error_code: 2, error_message: "Invalid Session ID" });
  if (script === "userrating") return json({ sid: f.sid });
  return json({ sid: f.sid, submissions: [], ok: script });
};

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  sent = [];
  guests = 0;
  live.clear();
  handler = inkbunny;
  ss = new Map();
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => void ss.set(k, v), removeItem: (k: string) => void ss.delete(k) });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const script = /\/api\/(\w+)\.php$/.exec(url)?.[1] ?? "?";
    const fields = Object.fromEntries(new URLSearchParams(init.body as URLSearchParams));
    sent.push({ script, fields, at: Date.now() });
    return handler(script, fields);
  });
  vi.resetModules();
  lane = await import("@/lib/ib/client");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 50; i++) await vi.advanceTimersByTimeAsync(1000);
};

describe("review: a stale guest with two calls in flight (O3.1)", () => {
  // With one call at a time, every call after the one that met error 2 was sent with the new sid. With two in flight, the
  // second was already sent with the dead sid; when its error 2 lands after the renewal finished, it neither matches the
  // kept sid (so it isn't "the same stale guest") nor finds a renewal running, so it signs a second guest in.
  it("costs one renewal even when the second call's error 2 comes back after the renewal finished", async () => {
    ss.set("e6ss:v1:ib-guest", "old");
    handler = (script, f) => {
      // Inkbunny answering in 1.5 s and 4 s: the second call goes out (a second after the first) before the first's error 2 is back
      const late = (ms: number) => new Promise<Response>((r) => setTimeout(() => r(inkbunny(script, f) as Response), ms));
      if (script === "search" && f.sid === "old") return late(f.n === "1" ? 1500 : 4000);
      return inkbunny(script, f);
    };
    const calls = [lane.ibCall("search", { n: "1" }), lane.ibCall("search", { n: "2" })];
    await Promise.all([Promise.all(calls), settle()]);
    // both calls went out with the dead guest before either answered
    expect(sent.filter((s) => s.script === "search" && s.fields.sid === "old").map((s) => s.fields.n)).toEqual(["1", "2"]);
    // O3.1: one renewal for every call that met error 2 meanwhile
    expect(sent.filter((s) => s.script === "login")).toHaveLength(1);
  });
});

const outcome = <T,>(p: Promise<T>) => p.then((v) => ({ ok: v }), (e: unknown) => ({ err: e as Error }));
const gaps = () => sent.slice(1).map((s, i) => s.at - sent[i].at);

describe("review: a second between starts (O12.1) when a call waits on a guest sign-in it didn't start", () => {
  // The pump hands a task its second as a ticket (`booked = now`). A task that then waits on a guest sign-in another caller
  // started (one whose caller left: the sign-in now outlives it, P5) sends on that old ticket when the sign-in ends, seconds
  // later, without booking: `booked` stays at the ticket's second. The next task the pump starts reads `booked + 1 s` as
  // long past and goes at once: two requests in the same millisecond.
  it("a call queued just after keeps its second", async () => {
    handler = (script, f) => (script === "userrating" ? new Promise<Response>((r) => setTimeout(() => r(inkbunny(script, f) as Response), 5000)) : inkbunny(script, f));
    const ac = new AbortController();
    // a screen asks, which starts the guest sign-in (login now, the rating a second later, answered in 5 s), and is left
    const x = outcome(lane.ibCall("search", { n: "x" }, { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(500);
    ac.abort();
    await x;
    // another screen asks: its task starts a second after the rating went out, and waits on the sign-in
    await vi.advanceTimersByTimeAsync(1000);
    const a = outcome(lane.ibCall("search", { n: "a" }));
    await vi.advanceTimersByTimeAsync(4500);
    // the sign-in has ended and A has just gone out; a third screen asks now
    expect(sent.map((s) => s.script)).toEqual(["login", "userrating", "search"]);
    const b = outcome(lane.ibCall("search", { n: "b" }));
    await settle();
    await Promise.all([a, b]);
    expect(sent.map((s) => s.fields.n ?? s.script)).toEqual(["login", "userrating", "a", "b"]);
    for (const g of gaps()) expect(g).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
  });

  it("the same with Search's warm-up sign-in (warmIbGuest) in place of a screen that was left", async () => {
    handler = (script, f) => (script === "userrating" ? new Promise<Response>((r) => setTimeout(() => r(inkbunny(script, f) as Response), 5000)) : inkbunny(script, f));
    lane.warmIbGuest();
    await vi.advanceTimersByTimeAsync(1500);
    const a = outcome(lane.ibCall("search", { n: "a" }));
    await vi.advanceTimersByTimeAsync(4500);
    expect(sent.map((s) => s.script)).toEqual(["login", "userrating", "search"]);
    const b = outcome(lane.ibCall("search", { n: "b" }));
    await settle();
    await Promise.all([a, b]);
    expect(sent.map((s) => s.fields.n ?? s.script)).toEqual(["login", "userrating", "a", "b"]);
    for (const g of gaps()) expect(g).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
  });
});
