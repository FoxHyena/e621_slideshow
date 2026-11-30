import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

/** The Inkbunny lane (ENGINEERING §4, §7; O1.1, O3.1, O12.1, O12.3). A fake of the app's own /ib routes. */
type Handler = (script: string, f: Record<string, string>) => Response | Promise<Response>;
interface Sent {
  url: string;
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
/** Inkbunny as the app's route passes it: a guest login, its rating, and searches that know their sids. */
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
    sent.push({ url, script, fields, at: Date.now() });
    return handler(script, fields);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.resetModules();
  lane = await import("@/lib/ib/client");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Let the lane run: timers and promises, until nothing is left to do. */
const settle = async () => {
  for (let i = 0; i < 50; i++) await vi.advanceTimersByTimeAsync(1000);
};
const outcome = <T,>(p: Promise<T>) => p.then((v) => ({ ok: v }), (e: unknown) => ({ err: e as Error }));

describe("the Inkbunny lane", () => {
  it("everything goes to the app's own /ib routes, a second apart or more (O1.1, O12.1)", async () => {
    const all = Promise.all([1, 2, 3, 4].map((n) => lane.ibCall("search", { text: `q${n}` })));
    await settle();
    await all;
    expect(sent.map((s) => s.url)).toEqual(["login", "userrating", "search", "search", "search", "search"].map((s) => `/ib/api/${s}.php`));
    for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
  });

  it("the guest is made once, with Adult on, and kept for the tab; its sid is filled in at send", async () => {
    await Promise.all([outcome(lane.ibCall("search", {})), settle()]);
    expect(sent[0].fields).toEqual({ username: "guest", password: "" });
    expect(sent[1].fields).toEqual({ sid: "guest1", "tag[2]": "yes", "tag[3]": "yes", "tag[4]": "yes", "tag[5]": "yes" });
    expect(sent[2].fields.sid).toBe("guest1");
    expect(ss.get("e6ss:v1:ib-guest")).toBe("guest1");
  });

  // the lane is serial, so the first call meets the stale sid and renews; those after it are sent with the new one
  it("a stale guest costs one renewal however many calls were waiting, and none sees an error (O3.1)", async () => {
    ss.set("e6ss:v1:ib-guest", "old");
    const calls = [lane.ibCall("search", { n: "1" }), lane.ibCall("search", { n: "2" }), lane.ibCall("search", { n: "3" })];
    await Promise.all([Promise.all(calls), settle()]);
    expect(sent.filter((s) => s.script === "login")).toHaveLength(1);
    expect(sent.filter((s) => s.script === "search" && s.fields.sid === "old")).toHaveLength(1);
    expect(sent.filter((s) => s.script === "search" && s.fields.sid === "guest1").map((s) => s.fields.n)).toEqual(["1", "2", "3"]);
  });

  it("what's on screen goes before reading ahead, and waiting ages", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const order: string[] = [];
    const go = (n: string, l: "user" | "page" | "bg") => lane.ibCall("search", { n }, { lane: l }).then(() => order.push(n));
    const all = Promise.all([go("bg", "bg"), go("page", "page"), go("user", "user")]);
    await settle();
    await all;
    expect(order).toEqual(["bg", "user", "page"]); // the first left at once; then by rank
  });

  it("a background call that has waited long enough goes before a fresh one on screen", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const order: string[] = [];
    const go = (n: string, l: "user" | "page" | "bg") => lane.ibCall("search", { n }, { lane: l }).then(() => order.push(n));
    // a run of on-screen calls keeps the lane busy while the bg one ages two levels (3 s each)
    const all = [go("first", "user"), go("bg", "bg"), ...Array.from({ length: 7 }, (_, i) => go(`u${i}`, "user"))];
    await vi.advanceTimersByTimeAsync(6500);
    all.push(go("late", "user"));
    await settle();
    await Promise.all(all);
    expect(order.indexOf("bg")).toBeLessThan(order.indexOf("late"));
    expect(order.indexOf("bg")).toBeGreaterThan(order.indexOf("u0"));
  });

  it("a call queued before a sign-in or sign-out is refused when sent, and nothing goes out for it", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const first = outcome(lane.ibCall("search", { n: "1" }));
    const queued = outcome(lane.ibCall("search", { n: "2" }));
    lane.setIbAccount("member-sid");
    await settle();
    await first;
    const r = await queued;
    expect("err" in r && r.err.name).toBe("AbortError");
    expect(sent.some((s) => s.fields.n === "2")).toBe(false);
    // a queue made before the change is refused at once
    const stale = await outcome(lane.ibCall("search", {}, { epoch: lane.ibEpoch() - 1 }));
    expect("err" in stale && stale.err.name).toBe("AbortError");
  });

  it("a reply that lands after the account changed is dropped", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    let release!: () => void;
    handler = (s, f) => new Promise((r) => (release = () => r(inkbunny(s, f) as Response)));
    const p = outcome(lane.ibCall("search", {}));
    await vi.advanceTimersByTimeAsync(10);
    lane.setIbAccount(null);
    release();
    const r = await p;
    expect("err" in r && r.err.name).toBe("AbortError");
  });

  it("a member's stale sid is 'signed out', not a renewal (O3.2's signal)", async () => {
    lane.setIbAccount("member-sid");
    const r = await Promise.all([outcome(lane.ibCall("search", {})), settle()]).then(([x]) => x);
    expect("err" in r && (r.err as InstanceType<typeof lane.IbError>).kind).toBe("signed-out");
    expect(sent.map((s) => s.script)).toEqual(["search"]);
  });

  it("a call that never answers times out at 20 s, even without AbortSignal.any, and the lane goes on (S1d round 2, #1)", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    // as on Safari before 17.4
    const any = AbortSignal.any;
    // @ts-expect-error: removed for this test
    delete AbortSignal.any;
    onTestFinished(() => void (AbortSignal.any = any));
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, script: "search", fields: {}, at: Date.now() });
      // only the first one hangs
      if (sent.length > 1) return Promise.resolve(json({ sid: "g", submissions: [] }));
      return new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    });
    const ac = new AbortController();
    const first = outcome(lane.ibCall("search", {}, { signal: ac.signal }));
    const second = lane.ibCall("search", {});
    await vi.advanceTimersByTimeAsync(lane.IB_TIMEOUT_MS - 100);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(110);
    const r = await first;
    expect("err" in r && (r.err as InstanceType<typeof lane.IbError>).kind).toBe("unreachable");
    await vi.advanceTimersByTimeAsync(1100);
    await second;
    expect(sent).toHaveLength(2);
  });

  it("an aborted call leaves the line and is never sent", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const ac = new AbortController();
    const a = lane.ibCall("search", { n: "1" });
    const b = outcome(lane.ibCall("search", { n: "2" }, { signal: ac.signal }));
    ac.abort();
    await Promise.all([a, settle()]);
    expect("err" in (await b)).toBe(true);
    expect(sent.some((s) => s.fields.n === "2")).toBe(false);
  });
});

describe("the error map (ENGINEERING §7, O12.3)", () => {
  const kindOf = async (reply: () => Response | Promise<Response>) => {
    ss.set("e6ss:v1:ib-guest", "g");
    handler = () => reply();
    const [r] = await Promise.all([outcome(lane.ibCall("search", {})), settle()]);
    return "err" in r ? (r.err as InstanceType<typeof lane.IbError>).kind : "ok";
  };

  it("reads every signal", async () => {
    expect(await kindOf(() => json({ result: "off" }, 503))).toBe("off");
    expect(await kindOf(() => json({ result: "busy" }, 503))).toBe("busy");
    expect(await kindOf(() => json({ result: "busy" }, 429))).toBe("busy");
    expect(await kindOf(() => new Response("<html>slow down</html>", { status: 429 }))).toBe("busy");
    expect(await kindOf(() => new Response("oops", { status: 500 }))).toBe("busy");
    expect(await kindOf(() => json({ result: "upstream" }, 502))).toBe("unreachable");
    expect(await kindOf(() => new Response("<html>Forbidden</html>", { status: 403 }))).toBe("unreachable");
    expect(await kindOf(() => Promise.reject(new TypeError("Failed to fetch")))).toBe("unreachable");
    expect(await kindOf(() => new Response("not json", { status: 200 }))).toBe("unreachable");
    expect(await kindOf(() => new Response(null, { status: 404 }))).toBe("bug");
    expect(await kindOf(() => new Response(null, { status: 403 }))).toBe("bug");
    expect(await kindOf(() => json({ error_code: 4 }))).toBe("rid");
    expect(await kindOf(() => json({ error_code: 41 }))).toBe("bug");
    expect(await kindOf(() => json({ sid: "g", submissions: [] }))).toBe("ok");
  });

  it("'slow down' pauses the lane 30 s; 'off' doesn't; Try now lifts it", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    // off: no pause, the next call leaves a second later
    let off = true;
    handler = (sc, f) => (off ? json({ result: "off" }, 503) : inkbunny(sc, f));
    await Promise.all([outcome(lane.ibCall("search", {})), vi.advanceTimersByTimeAsync(10)]);
    off = false;
    const after = lane.ibCall("search", {});
    await vi.advanceTimersByTimeAsync(1100);
    await after;
    expect(sent).toHaveLength(2);
    sent.length = 0;
    await vi.advanceTimersByTimeAsync(1100);

    let busy = true;
    handler = (s, f) => (busy ? json({ result: "busy" }, 503) : inkbunny(s, f));
    await Promise.all([outcome(lane.ibCall("search", {})), vi.advanceTimersByTimeAsync(10)]);
    busy = false;
    const t0 = Date.now();
    const next = lane.ibCall("search", {});
    await vi.advanceTimersByTimeAsync(lane.IB_BACKOFF_MS - 2000);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3000);
    await next;
    expect(sent[1].at - t0).toBeGreaterThanOrEqual(lane.IB_BACKOFF_MS - 100);

    busy = true;
    await Promise.all([outcome(lane.ibCall("search", {})), vi.advanceTimersByTimeAsync(1100)]);
    busy = false;
    const again = lane.ibCall("search", {});
    lane.skipIbBackOff();
    await vi.advanceTimersByTimeAsync(1100);
    await again;
    expect(sent).toHaveLength(4);
  });
});
