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

  /** fetch as on Safari before 17.4 (no AbortSignal.any); `hang` says which calls never answer. */
  const hanging = (hang: (n: number) => "fetch" | "body" | null) => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const any = AbortSignal.any;
    // @ts-expect-error: removed for these tests
    delete AbortSignal.any;
    onTestFinished(() => void (AbortSignal.any = any));
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, script: "search", fields: {}, at: Date.now() });
      signals.push(init.signal!);
      const aborted = () => new Promise<never>((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      const how = hang(sent.length);
      if (how === "fetch") return aborted();
      if (how === "body") return Promise.resolve({ ok: true, status: 200, text: aborted } as unknown as Response);
      return Promise.resolve(json({ sid: "g", submissions: [] }));
    });
    return signals;
  };
  const kind = (r: { err: Error } | { ok: unknown }) => ("err" in r ? ((r.err as InstanceType<typeof lane.IbError>).kind ?? r.err.name) : "ok");

  it("a call that never answers times out, even without AbortSignal.any (S1d round 2, #1; round 3, #1)", async () => {
    hanging((n) => (n === 1 ? "fetch" : null));
    const ac = new AbortController();
    const first = outcome(lane.ibCall("search", {}, { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(lane.IB_TIMEOUT_MS - 100);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(110);
    const r = await first;
    expect(kind(r)).toBe("unreachable");
    // slow, not "slow down": the error says so, and nothing pauses (DECISIONS 2026-12-07)
    expect("err" in r && (r.err as InstanceType<typeof lane.IbError>).slow).toBe(true);
    expect(lane.ibPausedUntil()).toBe(0);
    const next = lane.ibCall("search", {});
    await vi.advanceTimersByTimeAsync(1100);
    await next;
    expect(sent).toHaveLength(2);
  });

  it("one slow reply doesn't hold the others: a second call goes out a second later, and a third waits for one of them (P2, 2026-12-07)", async () => {
    hanging((n) => (n === 1 ? "fetch" : null));
    const first = outcome(lane.ibCall("search", { n: "1" }));
    const second = lane.ibCall("search", { n: "2" });
    const third = lane.ibCall("search", { n: "3" });
    await vi.advanceTimersByTimeAsync(999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2);
    await second;
    expect(sent).toHaveLength(2);
    expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
    // the second's place is free again: the third goes a second after it
    await vi.advanceTimersByTimeAsync(1001);
    await third;
    expect(sent).toHaveLength(3);
    expect(sent[2].at - sent[1].at).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
    // never more than two out at once: with two hanging, a fourth waits
    await vi.advanceTimersByTimeAsync(lane.IB_TIMEOUT_MS);
    expect(kind(await first)).toBe("unreachable");
  });

  it("never more than two calls out at once, and starts stay a second apart", async () => {
    ss.set("e6ss:v1:ib-guest", "g");
    live.add("g");
    const releases: (() => void)[] = [];
    let out = 0;
    let most = 0;
    handler = (s, f) => {
      out++;
      most = Math.max(most, out);
      return new Promise((r) => releases.push(() => (out--, r(inkbunny(s, f) as Response))));
    };
    const calls = [1, 2, 3, 4].map((n) => lane.ibCall("search", { n: String(n) }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(2);
    releases.shift()!();
    await vi.advanceTimersByTimeAsync(1100);
    expect(sent).toHaveLength(3);
    while (releases.length) {
      releases.shift()!();
      await vi.advanceTimersByTimeAsync(1100);
    }
    await Promise.all(calls);
    expect(most).toBe(2);
    for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(lane.IB_GAP_MS);
  });

  it("the guest is kept across launches (localStorage, with its age) and made anew when old (P5)", async () => {
    const ls = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
    await Promise.all([lane.ibCall("search", {}), settle()]);
    expect(JSON.parse(ls.get("e6ss:v1:ib-guest")!).sid).toBe("guest1");
    // a relaunch: a fresh module finds it and signs nobody in
    vi.resetModules();
    lane = await import("@/lib/ib/client");
    sent.length = 0;
    await Promise.all([lane.ibCall("search", {}), settle()]);
    expect(sent.map((s) => s.script)).toEqual(["search"]);
    expect(sent[0].fields.sid).toBe("guest1");
    // older than the limit: a new guest
    ls.set("e6ss:v1:ib-guest", JSON.stringify({ sid: "guest1", at: Date.now() - lane.IB_GUEST_MAX_MS - 1 }));
    vi.resetModules();
    lane = await import("@/lib/ib/client");
    sent.length = 0;
    await Promise.all([lane.ibCall("search", {}), settle()]);
    expect(sent.map((s) => s.script)).toEqual(["login", "userrating", "search"]);
  });

  it("a guest sign-in outlives the screen that started it: its caller's abort doesn't throw it away (P5)", async () => {
    const ac = new AbortController();
    const first = outcome(lane.ibCall("search", { n: "1" }, { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(10);
    expect(sent.map((s) => s.script)).toEqual(["login"]);
    ac.abort();
    expect("err" in (await first)).toBe(true);
    const next = lane.ibCall("search", { n: "2" });
    await settle();
    await next;
    expect(sent.filter((s) => s.script === "login")).toHaveLength(1);
    expect(sent.map((s) => s.script)).toEqual(["login", "userrating", "search"]);
  });

  it("the timeout covers a body that never ends (S1d round 3, #2)", async () => {
    hanging((n) => (n === 1 ? "body" : null));
    const first = outcome(lane.ibCall("search", {}));
    await vi.advanceTimersByTimeAsync(lane.IB_TIMEOUT_MS + 10);
    expect(kind(await first)).toBe("unreachable");
  });

  it("the caller's abort mid-call is an AbortError, not 'unreachable', and leaves no listener behind (S1d round 3, #2)", async () => {
    hanging((n) => (n === 1 ? "fetch" : null));
    const ac = new AbortController();
    const added = vi.spyOn(ac.signal, "addEventListener");
    const removed = vi.spyOn(ac.signal, "removeEventListener");
    const first = outcome(lane.ibCall("search", {}, { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(1);
    ac.abort();
    expect(kind(await first)).toBe("AbortError");
    // every listener the call put on the caller's signal is taken off again
    const fns = (spy: typeof added) => spy.mock.calls.map((c) => c[1]);
    for (const fn of fns(added)) expect(fns(removed)).toContain(fn);
    // and no pause: a cancel isn't Inkbunny being slow
    const next = lane.ibCall("search", {});
    await vi.advanceTimersByTimeAsync(1100);
    await next;
    expect(sent).toHaveLength(2);
  });

  it("a reply that arrived stands, though the caller aborts after it (S1d round 3, #2)", async () => {
    hanging(() => null);
    const ac = new AbortController();
    const added = vi.spyOn(ac.signal, "addEventListener");
    const removed = vi.spyOn(ac.signal, "removeEventListener");
    const r = await Promise.all([lane.ibCall("search", {}, { signal: ac.signal }), settle()]).then(([x]) => x);
    ac.abort();
    expect(r.submissions).toEqual([]);
    expect(removed.mock.calls.length).toBeGreaterThanOrEqual(added.mock.calls.length);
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
    // Inkbunny slow or empty (the route's `slow`), or the platform's timeout: a failed call, and no pause (2026-12-07)
    lane.skipIbBackOff();
    expect(await kindOf(() => json({ result: "slow" }, 503))).toBe("unreachable");
    expect(lane.ibPausedUntil()).toBe(0);
    expect(await kindOf(() => new Response("", { status: 504 }))).toBe("unreachable");
    expect(lane.ibPausedUntil()).toBe(0);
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

describe("a member's sign-in on the lane (S2a: O3.2, O3.3, OD.3)", () => {
  const member: Handler = (script, f) => {
    if (script === "login" && f.username === "some_one") return f.password === "right" ? json({ sid: "member-sid", user_id: "4242", ratingsmask: "11111" }) : json({ error_code: 0, error_message: "Incorrect username or password" });
    if (script === "logout") return json({ sid: f.sid, logout: "success" });
    return inkbunny(script, f);
  };
  const run = <T,>(p: Promise<T>) => Promise.all([p, settle()]).then(([x]) => x);

  it("sends the password in the POST body of the app's own route, never in the URL (OD.3)", async () => {
    handler = member;
    const r = await run(lane.ibLogin("some_one", "right"));
    expect(r).toEqual({ sid: "member-sid", userId: "4242" });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("/ib/api/login.php");
    expect(sent[0].fields).toEqual({ username: "some_one", password: "right" });
  });

  it("error 0 is 'not accepted' (null), not a failure; the other errors are", async () => {
    handler = member;
    expect(await run(lane.ibLogin("some_one", "wrong"))).toBeNull();
    handler = () => json({ error_code: 9, error_message: "x" });
    const r = await run(outcome(lane.ibLogin("some_one", "right")));
    expect("err" in r && (r.err as InstanceType<typeof lane.IbError>).kind).toBe("bug");
    // Inkbunny's own code rides along, so the sheet can say which error it was
    expect("err" in r && (r.err as InstanceType<typeof lane.IbError>).code).toBe(9);
    // no sid in a reply that says no error
    handler = () => json({ user_id: "1" });
    expect("err" in (await run(outcome(lane.ibLogin("some_one", "right"))))).toBe(true);
  });

  it("a sid that isn't an Inkbunny sid isn't taken; an id that isn't a number is dropped", async () => {
    handler = () => json({ sid: "a b<script>", user_id: "1" });
    expect("err" in (await run(outcome(lane.ibLogin("some_one", "right"))))).toBe(true);
    // a PHP session id: letters, digits, '-' and ',' (most real sids have a comma; the owner's second live try)
    const php = "9nDoJw6pD6GPGtlL3yxN,fiAQpNYoOxw4XoWD4-fCXxwSkM3Qs7f0BxUr12AWiiZ5k1f10c,ugpHagaDvWapR6NhdyiwT";
    handler = () => json({ sid: php, user_id: "7" });
    expect(await run(lane.ibLogin("some_one", "right"))).toEqual({ sid: php, userId: "7" });
    handler = () => json({ sid: "okay-sid", user_id: "not a number" });
    expect(await run(lane.ibLogin("some_one", "right"))).toEqual({ sid: "okay-sid", userId: null });
  });

  it("busy, off and unreachable read as every call's do, and the password is in none of their messages", async () => {
    for (const [status, body, kind] of [
      [429, { result: "busy" }, "busy"],
      [503, { result: "off" }, "off"],
      [502, { result: "upstream" }, "unreachable"],
    ] as const) {
      handler = () => json(body, status);
      const r = await run(outcome(lane.ibLogin("some_one", "hunter2-secret")));
      const e = "err" in r ? (r.err as InstanceType<typeof lane.IbError>) : null;
      expect(e?.kind).toBe(kind);
      expect(JSON.stringify([e?.message, e?.kind, e?.code])).not.toContain("hunter2");
      lane.skipIbBackOff();
    }
  });

  it("an account change doesn't drop a sign-in's own call, and does drop a feed's", async () => {
    handler = member;
    const feed = outcome(lane.ibCall("search", {}));
    const login = lane.ibLogin("some_one", "right");
    lane.setIbAccount("other");
    expect("err" in (await run(feed))).toBe(true);
    expect(await run(login)).toEqual({ sid: "member-sid", userId: "4242" });
  });

  it("the sign-out sends the sid it is given, and an error answer is still only an answer", async () => {
    handler = member;
    lane.setIbAccount(null);
    await run(lane.ibLogout("member-sid"));
    expect(sent.map((s) => [s.script, s.fields])).toEqual([["logout", { sid: "member-sid" }]]);
    handler = () => json({ error_code: 2, error_message: "Invalid Session ID" });
    await expect(run(lane.ibLogout("gone"))).resolves.toBeUndefined();
  });

  it("a member's dead sid tells the hook the sid that died (O3.2)", async () => {
    const told: string[] = [];
    lane.onIbSignedOut((sid) => told.push(sid));
    lane.setIbAccount("dead-sid");
    await run(Promise.all([lane.ibCall("search", { n: "1" }), lane.ibCall("search", { n: "2" })].map(outcome)));
    expect(told.length).toBeGreaterThanOrEqual(1);
    expect(new Set(told)).toEqual(new Set(["dead-sid"]));
    lane.onIbSignedOut(null);
  });

  it("a guest's stale sid never tells the hook: it renews", async () => {
    const told: string[] = [];
    lane.onIbSignedOut((sid) => told.push(sid));
    ss.set("e6ss:v1:ib-guest", "old");
    await run(lane.ibCall("search", {}));
    expect(told).toEqual([]);
    lane.onIbSignedOut(null);
  });
});
