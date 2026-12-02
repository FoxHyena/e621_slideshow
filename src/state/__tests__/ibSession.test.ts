import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Inkbunny sign-in (S2a: OD.3, O3.2, O3.3, OR.2's account half; docs/inkbunny/ENGINEERING.md §2, UX §1–§2).
 * A fake of the app's own /ib routes and a fake storage; the lane, the web calls and the session store are real.
 */
interface Sent {
  url: string;
  fields: Record<string, string>;
}
type Reply = { status?: number; body?: unknown } | "hang";

let ls: Map<string, string>;
let ss: Map<string, string>;
let sent: Sent[];
let api: (script: string, f: Record<string, string>) => Reply;
let web: (path: string, f: Record<string, string>) => Reply;
/** answers the call a handler said "hang" to */
let gate: ((r: Exclude<Reply, "hang">) => void) | null;
const toast = vi.fn();
const openSheet = vi.fn();
const dropWhere = vi.fn();
const consoleCalls: unknown[][] = [];

const toastError = vi.fn();
vi.mock("@/shell/toast", () => ({ toast: Object.assign((...a: unknown[]) => toast(...a), { error: (...a: unknown[]) => toastError(...a) }) }));
vi.mock("@/shell/toastLook", () => ({ actionLook: () => ({}), act: (label: string, onClick: () => void) => ({ label, onClick }) }));
vi.mock("@/nav/history", () => ({ getNav: () => ({ openSheet }) }));
vi.mock("@/state/feeds", () => ({ getFeeds: () => ({ dropWhere }) }));

const fake = (m: Map<string, string>) => ({
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, v),
  removeItem: (k: string) => void m.delete(k),
  get length() {
    return m.size;
  },
  key: (i: number) => [...m.keys()][i] ?? null,
});
const PASSWORD = "hunter2-very-secret";

let logins = 0;
/** Inkbunny: one member, "some_one", with the password above. */
const inkbunny = (script: string, f: Record<string, string>): Reply => {
  if (script === "login") {
    if (f.username === "guest") return { body: { sid: "guest-sid", user_id: "0" } };
    // every sign-in is a new session, as Inkbunny makes them
    return (f.username === "some_one" || f.username === "other_one") && f.password === PASSWORD ? { body: { sid: logins++ === 0 ? "member-sid" : `member-sid-${logins}`, user_id: "4242", ratingsmask: "11111" } } : { body: { error_code: 0, error_message: "no" } };
  }
  if (script === "userrating") return { body: { sid: f.sid } };
  if (script === "logout") return { body: { sid: f.sid, logout: "success" } };
  return f.sid?.startsWith("member-sid") || f.sid === "guest-sid" ? { body: { sid: f.sid, submissions: [] } } : { body: { error_code: 2, error_message: "Invalid Session ID" } };
};
const site = (path: string): Reply => {
  if (path === "login") return { body: { result: "ok", session: "sealed-blob_1" } };
  return { body: { result: "ok" } };
};

let mod: typeof import("@/state/ib");
let lane: typeof import("@/lib/ib/client");
let flagsMod: typeof import("@/state/ibFlags");

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  ls = new Map();
  ss = new Map();
  sent = [];
  gate = null;
  logins = 0;
  api = inkbunny;
  web = site;
  toast.mockReset();
  toastError.mockReset();
  openSheet.mockReset();
  dropWhere.mockReset();
  consoleCalls.length = 0;
  vi.stubGlobal("localStorage", fake(ls));
  vi.stubGlobal("sessionStorage", fake(ss));
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  for (const k of ["log", "warn", "error", "info", "debug"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void consoleCalls.push(a));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const fields = Object.fromEntries(new URLSearchParams(init.body as URLSearchParams));
    sent.push({ url, fields });
    const m = /^\/ib\/(api|web)\/([\w.]+?)(?:\.php)?$/.exec(url);
    const r = m ? (m[1] === "api" ? api(m[2], fields) : web(m[2], fields)) : { status: 404 };
    const answer = (x: Exclude<Reply, "hang">) => new Response(x.body === undefined ? "" : JSON.stringify(x.body), { status: x.status ?? 200 });
    if (r === "hang") return new Promise<Response>((done) => void (gate = (x) => done(answer(x))));
    return Promise.resolve(answer(r));
  });
  vi.resetModules();
  lane = await import("@/lib/ib/client");
  flagsMod = await import("@/state/ibFlags");
  mod = await import("@/state/ib");
});
afterEach(() => {
  mod.resetIbSession();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(1000);
};
const run = <T,>(p: Promise<T>) => Promise.all([p, settle()]).then(([x]) => x);
const urls = () => sent.map((s) => s.url);
/** Every place the password could have gone but the two POST bodies to Inkbunny's sign-in routes. */
function expectNoPasswordAnywhere() {
  const where = JSON.stringify({ ls: [...ls], ss: [...ss], toast: toast.mock.calls, console: consoleCalls, urls: urls() });
  expect(where).not.toContain(PASSWORD);
  const carrying = sent.filter((s) => Object.values(s.fields).includes(PASSWORD)).map((s) => s.url);
  for (const u of carrying) expect(["/ib/api/login.php", "/ib/web/login"]).toContain(u);
}

describe("signing in (decision 3)", () => {
  it("makes the API session, then the website session, with the one password, in POST bodies only (OD.3)", async () => {
    const ib = mod.getIbSession();
    const r = await run(ib.signIn("some_one", PASSWORD, true));
    expect(r).toEqual({ ok: true, user: "some_one", reading: null });
    expect(sent).toEqual([
      { url: "/ib/api/login.php", fields: { username: "some_one", password: PASSWORD } },
      { url: "/ib/web/login", fields: { username: "some_one", password: PASSWORD } },
    ]);
    expect(ib.store.get()).toEqual({ sid: "member-sid", user: "some_one", userId: "4242", session: "sealed-blob_1", remember: true, reading: null });
    expect(flagsMod.getIbFlags().store.get()).toMatchObject({ user: "some_one", hearts: "ok" });
    expectNoPasswordAnywhere();
  });

  it("with Remember, the name, sid and sealed session stay on this device; the password never does (OD.3)", async () => {
    await run(mod.getIbSession().signIn("some_one", PASSWORD, true));
    expect(JSON.parse(ls.get("e6ss:v1:ib-creds")!)).toEqual({ username: "some_one", sid: "member-sid", session: "sealed-blob_1", userId: "4242" });
    expectNoPasswordAnywhere();
  });

  it("without Remember, nothing is kept: a reload signs out (UX §2)", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, false));
    expect(ib.store.get().user).toBe("some_one");
    expect([...ls.keys(), ...ss.keys()].filter((k) => k.includes("ib-creds"))).toEqual([]);
    expect(flagsMod.getIbFlags().store.get().user).toBe("some_one");
    // a cold load
    vi.resetModules();
    flagsMod = await import("@/state/ibFlags");
    expect(flagsMod.getIbFlags().store.get().user).toBeNull();
    expectNoPasswordAnywhere();
  });

  it("the lane calls as the member from then on, and the feeds read as them (O1)", async () => {
    await run(mod.getIbSession().signIn("some_one", PASSWORD, true));
    sent.length = 0;
    await run(lane.ibCall("search", {}));
    expect(sent.map((s) => [s.url, s.fields.sid])).toEqual([["/ib/api/search.php", "member-sid"]]);
    // what the guest or the last account saw isn't served on
    expect(dropWhere).toHaveBeenCalledWith("ib:");
    expect(dropWhere).toHaveBeenCalledWith("both:");
  });

  it("a kept sign-in reaches the lane before any call, as the chunk loads", async () => {
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "some_one", sid: "member-sid", session: "sealed-blob_1", userId: "4242" }));
    mod.resetIbSession();
    vi.resetModules();
    lane = await import("@/lib/ib/client");
    mod = await import("@/state/ib");
    const ib = mod.getIbSession();
    expect(ib.store.get()).toMatchObject({ user: "some_one", sid: "member-sid", remember: true });
    await run(lane.ibCall("search", {}));
    expect(sent.map((s) => s.fields.sid)).toEqual(["member-sid"]);
  });

  it("refuses at once what the server would refuse, without sending anything (the guest, a name, an empty or long password)", async () => {
    const ib = mod.getIbSession();
    for (const [u, p] of [
      ["guest", "x"],
      ["Guest", "x"],
      ["", "x"],
      ["some one", "x"],
      ["a".repeat(65), "x"],
      ["some_one", ""],
      ["some_one", "p".repeat(257)],
    ])
      expect(await ib.signIn(u, p, true)).toEqual({ ok: false, reason: "check" });
    expect(sent).toEqual([]);
  });

  it("the username is trimmed", async () => {
    await run(mod.getIbSession().signIn("  some_one ", PASSWORD, false));
    expect(sent[0].fields.username).toBe("some_one");
  });
});

describe("a sign-in that doesn't go through leaves nothing behind (O3.3)", () => {
  it("error 0: 'denied', and the password never goes on to the website", async () => {
    const ib = mod.getIbSession();
    expect(await run(ib.signIn("some_one", "wrong", true))).toEqual({ ok: false, reason: "denied" });
    expect(urls()).toEqual(["/ib/api/login.php"]);
    expect(ib.store.get().user).toBeNull();
    expect(ls.size).toBe(0);
    expect(dropWhere).not.toHaveBeenCalled();
  });

  it("an Inkbunny error other than 0 is 'error' with its code, so the sheet can say which", async () => {
    api = () => ({ body: { error_code: 9, error_message: "x" } });
    expect(await run(mod.getIbSession().signIn("some_one", PASSWORD, true))).toEqual({ ok: false, reason: "error", code: 9 });
    expect(urls()).toEqual(["/ib/api/login.php"]);
    expect(ls.size).toBe(0);
  });

  it("busy, off and unreachable before the website is asked: the same words as every call", async () => {
    for (const [reply, reason] of [
      [{ status: 429, body: { result: "busy" } }, "busy"],
      [{ status: 503, body: { result: "off" } }, "off"],
      [{ status: 502, body: { result: "upstream" } }, "unreachable"],
      [{ status: 400, body: { result: "bad-request" } }, "error"],
    ] as const) {
      sent.length = 0;
      api = () => reply;
      expect(await run(mod.getIbSession().signIn("some_one", PASSWORD, true))).toEqual({ ok: false, reason });
      expect(urls()).toEqual(["/ib/api/login.php"]);
      lane.skipIbBackOff();
    }
  });

  it("busy or unreachable at the website: no half sign-in, the API session just made is ended", async () => {
    for (const reply of [{ body: { result: "busy" } }, { status: 429, body: { result: "busy" } }, { status: 502, body: { result: "upstream" } }] as const) {
      sent.length = 0;
      web = (p) => (p === "login" ? reply : site(p));
      const ib = mod.getIbSession();
      const r = await run(ib.signIn("some_one", PASSWORD, true));
      expect(r.ok).toBe(false);
      expect(urls()).toEqual(["/ib/api/login.php", "/ib/web/login", "/ib/api/logout.php"]);
      expect(sent[2].fields.sid).toMatch(/^member-sid/);
      expect(ib.store.get().user).toBeNull();
      expect(ls.size).toBe(0);
      lane.skipIbBackOff();
    }
  });

  it("a website that is off (no sealing key) is Reading only, not a failure", async () => {
    web = (p) => (p === "login" ? { status: 503, body: { result: "off" } } : site(p));
    const r = await run(mod.getIbSession().signIn("some_one", PASSWORD, true));
    expect(r).toEqual({ ok: true, user: "some_one", reading: "off" });
  });
});

describe("Reading only (UX §2, §9; OD.4's entry)", () => {
  for (const cause of ["robot", "refused", "changed"] as const) {
    it(`the website says ${cause}: signed in for reading, hearts open Inkbunny, and it survives a reload`, async () => {
      web = (p) => (p === "login" ? { body: { result: cause } } : site(p));
      const ib = mod.getIbSession();
      expect(await run(ib.signIn("some_one", PASSWORD, true))).toEqual({ ok: true, user: "some_one", reading: cause });
      expect(ib.store.get()).toMatchObject({ user: "some_one", sid: "member-sid", session: null, reading: cause });
      expect(flagsMod.getIbFlags().store.get().hearts).toBe("open");
      expect(JSON.parse(ls.get("e6ss:v1:ib-creds")!).session).toBeNull();
      // a new visit: the kept sign-in has no website session, so hearts still open Inkbunny
      vi.resetModules();
      flagsMod = await import("@/state/ibFlags");
      expect(flagsMod.getIbFlags().store.get()).toMatchObject({ user: "some_one", hearts: "open" });
    });
  }

  it("a sign-in that gets the website session ends Reading only", async () => {
    web = (p) => (p === "login" ? { body: { result: "robot" } } : site(p));
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    expect(flagsMod.getIbFlags().store.get().hearts).toBe("open");
    web = site;
    expect(await run(ib.signIn("some_one", PASSWORD, true))).toEqual({ ok: true, user: "some_one", reading: null });
    expect(flagsMod.getIbFlags().store.get().hearts).toBe("ok");
    // the Reading only sign-in it replaced is ended on Inkbunny
    expect(sent.filter((s) => s.url === "/ib/api/logout.php").map((s) => s.fields.sid)).toEqual(["member-sid"]);
  });

  it("a blob the app couldn't take back is no session", async () => {
    web = (p) => (p === "login" ? { body: { result: "ok", session: "has spaces & <b>" } } : site(p));
    const r = await run(mod.getIbSession().signIn("some_one", PASSWORD, true));
    expect(r).toEqual({ ok: true, user: "some_one", reading: "changed" });
  });
});

describe("signing out (O7, ENGINEERING §2)", () => {
  it("forgets both sessions at once, then ends them on Inkbunny, each whatever the other says", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    sent.length = 0;
    // Inkbunny's website is slow: the app has forgotten already
    web = (p) => (p === "logout" ? "hang" : site(p));
    const out = ib.signOut();
    await vi.advanceTimersByTimeAsync(10);
    expect(ib.store.get()).toMatchObject({ sid: null, user: null, session: null });
    expect(ls.has("e6ss:v1:ib-creds")).toBe(false);
    expect(flagsMod.getIbFlags().store.get()).toMatchObject({ user: null, hearts: "ok" });
    expect(dropWhere).toHaveBeenCalledWith("ib:");
    // Both's feeds hold an Inkbunny child: they go with the account (S4)
    expect(dropWhere).toHaveBeenLastCalledWith("both:");
    expect(urls()).toContain("/ib/web/logout");
    expect(sent.find((s) => s.url === "/ib/web/logout")?.fields).toEqual({ session: "sealed-blob_1" });
    // and a website that never answers doesn't hold the API sid's logout
    await vi.advanceTimersByTimeAsync(3000);
    expect(urls()).toContain("/ib/api/logout.php");
    void out;
  });

  it("calls /web/logout with the session and api_logout with the sid, and neither's failure stops the other", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    sent.length = 0;
    web = (p) => (p === "logout" ? { status: 502, body: { result: "upstream" } } : site(p));
    api = (s, f) => (s === "logout" ? { body: { error_code: 2, error_message: "gone" } } : inkbunny(s, f));
    await run(ib.signOut());
    expect(sent.map((s) => [s.url, s.fields])).toEqual([
      ["/ib/web/logout", { session: "sealed-blob_1" }],
      ["/ib/api/logout.php", { sid: "member-sid" }],
    ]);
    expect(ib.store.get().user).toBeNull();
  });

  it("is nothing when nobody is signed in, and the lane reads as the guest again", async () => {
    const ib = mod.getIbSession();
    await run(ib.signOut());
    expect(sent).toEqual([]);
    await run(ib.signIn("some_one", PASSWORD, false));
    await run(ib.signOut());
    sent.length = 0;
    await run(lane.ibCall("search", {}));
    expect(sent.find((s) => s.url === "/ib/api/search.php")?.fields.sid).toBe("guest-sid");
  });

  it("a sign-out while a sign-in waits on the website cancels it, and what it made is ended", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    sent.length = 0;
    web = (p) => (p === "login" ? "hang" : site(p));
    const again = ib.signIn("some_one", PASSWORD, true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(urls()).toEqual(["/ib/api/login.php", "/ib/web/login"]);
    await run(ib.signOut());
    gate?.({ body: { result: "ok", session: "second-blob" } });
    expect(await run(again)).toEqual({ ok: false, reason: "cancelled" });
    expect(ib.store.get().user).toBeNull();
    expect(ls.has("e6ss:v1:ib-creds")).toBe(false);
    // the sign-out ended the first sign-in; the cancelled one ended what it had made
    expect(sent.filter((s) => s.url === "/ib/web/logout").map((s) => s.fields.session)).toEqual(["sealed-blob_1", "second-blob"]);
    expect(sent.filter((s) => s.url === "/ib/api/logout.php").map((s) => s.fields.sid)).toEqual(["member-sid", "member-sid-2"]);
  });
});

describe("what a sign-out leaves on the device (review round 1)", () => {
  it("a sign-in over a Reading only one ends its sid on Inkbunny, and one over a full one ends both its sessions", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    sent.length = 0;
    web = (p) => (p === "login" ? { body: { result: "ok", session: "second-blob" } } : site(p));
    await run(ib.signIn("some_one", PASSWORD, true));
    expect(sent.filter((s) => s.url === "/ib/web/logout").map((s) => s.fields.session)).toEqual(["sealed-blob_1"]);
    expect(sent.filter((s) => s.url === "/ib/api/logout.php").map((s) => s.fields.sid)).toEqual(["member-sid"]);
  });

  it("another tab's newer sign-in isn't removed from the device by this tab's sign-out", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    // another tab signed in again and kept its own
    ls.set("e6ss:v1:ib-creds", JSON.stringify({ username: "some_one", sid: "tab-b-sid", session: null, userId: null }));
    await run(ib.signOut());
    expect(JSON.parse(ls.get("e6ss:v1:ib-creds")!).sid).toBe("tab-b-sid");
  });

  it("scroll places of the account's feeds go with the sign-out", async () => {
    ls.set("e6ss:anchor:ib:x", "1");
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    await run(ib.signOut());
    expect(ls.has("e6ss:anchor:ib:x")).toBe(false);
  });
});

describe("the inbox memory follows the sign-in (Following remembers inbox posts)", () => {
  const KEY = "e621.ib.inbox:some_one";
  const keep = () => ls.set(KEY, JSON.stringify([["10", "2026-11-29 12:00:00.000001"]]));

  it("a deliberate sign-out clears it", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    keep();
    await run(ib.signOut());
    expect(ls.has(KEY)).toBe(false);
  });

  it("another account signing in over it clears the first one's, and only that", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    keep();
    ls.set("e621.ib.inbox:third", "[]");
    await run(ib.signIn("other_one", PASSWORD, true));
    expect(ls.has(KEY)).toBe(false);
    expect(ls.has("e621.ib.inbox:third")).toBe(true);
  });

  it("a session that expires keeps it: signing in again finds Following as it was", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    keep();
    api = (s, f) => (s === "logout" ? inkbunny(s, f) : { body: { error_code: 2, error_message: "Invalid Session ID" } });
    await run(lane.ibCall("search", { n: "1" }).catch(() => null));
    expect(ib.store.get()).toMatchObject({ sid: null, user: null });
    expect(ls.has(KEY)).toBe(true);
  });
});

describe("a session that dies (O3.2)", () => {
  it("is forgotten once, with one toast and a way back in, however many calls met it", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    sent.length = 0;
    api = (s, f) => (s === "logout" ? inkbunny(s, f) : { body: { error_code: 2, error_message: "Invalid Session ID" } });
    const calls = [lane.ibCall("search", { n: "1" }), lane.ibCall("search", { n: "2" })].map((p) => p.catch((e: Error) => e));
    await run(Promise.all(calls));
    expect(ib.store.get()).toMatchObject({ sid: null, user: null });
    expect(ls.has("e6ss:v1:ib-creds")).toBe(false);
    expect(flagsMod.getIbFlags().store.get().user).toBeNull();
    const told = toast.mock.calls.filter((c) => c[0] === "Inkbunny signed you out");
    expect(told).toHaveLength(1);
    const action = (told[0][1] as { action: { label: string; onClick: () => void } }).action;
    expect(action.label).toBe("Sign in again");
    action.onClick();
    expect(openSheet).toHaveBeenCalledWith("ib-sign-in");
    // the website session may live on: it's ended too
    expect(urls()).toContain("/ib/web/logout");
  });

  it("a guest's stale sid says nothing", async () => {
    ss.set("e6ss:v1:ib-guest", "old");
    mod.getIbSession();
    await run(lane.ibCall("search", {}));
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("the password is nowhere else (OD.3)", () => {
  it("not in a refused sign-in's state, storage, console or toasts, whichever way it ends", async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    await run(ib.signOut());
    web = (p) => (p === "login" ? { status: 502, body: { result: "upstream" } } : site(p));
    await run(ib.signIn("some_one", PASSWORD, true));
    web = (p) => (p === "login" ? { body: { result: "robot" } } : site(p));
    await run(ib.signIn("some_one", PASSWORD, false));
    expect(JSON.stringify(ib.store.get())).not.toContain(PASSWORD);
    expectNoPasswordAnywhere();
  });
});

describe("the heart through the session (S2c: OD.4, ENGINEERING §4, §7)", () => {
  const favReplies: Record<string, unknown>[] = [];
  const favs = () => sent.filter((s) => s.url === "/ib/web/fav");
  beforeEach(() => {
    favReplies.length = 0;
    web = (p) => (p === "fav" ? { body: favReplies.shift() ?? { result: "ok" } } : site(p));
  });
  const signedIn = async () => {
    const ib = mod.getIbSession();
    await run(ib.signIn("some_one", PASSWORD, true));
    const heart = await import("@/lib/ib/heart");
    return { ib, heart };
  };

  it("sends the session and the submission; a rotated session replaces the one kept, on the device too", async () => {
    const { ib, heart } = await signedIn();
    favReplies.push({ result: "ok", session: "sealed-blob_2" });
    expect(await run(heart.ibHeart(9001, true))).toBe("ok");
    expect(favs()[0].fields).toEqual({ session: "sealed-blob_1", submission_id: "9001", action: "add" });
    expect(ib.store.get().session).toBe("sealed-blob_2");
    expect(JSON.parse(ls.get("e6ss:v1:ib-creds")!).session).toBe("sealed-blob_2");
    await run(heart.ibHeart(9001, false));
    expect(favs()[1].fields.session).toBe("sealed-blob_2");
    expect(toast).not.toHaveBeenCalled();
  });

  for (const [result, line] of [
    ["friends-only", "Only the artist's friends can favorite this"],
    ["refused", "Inkbunny didn't accept that favorite"],
  ] as const)
    it(`${result}: failed, with its words, and the session is untouched`, async () => {
      const { ib, heart } = await signedIn();
      const err = toastError;
      favReplies.push({ result });
      expect(await run(heart.ibHeart(1, true))).toBe("failed");
      expect(err).toHaveBeenCalledWith(line);
      expect(ib.store.get().session).toBe("sealed-blob_1");
      expect(flagsMod.getIbFlags().store.get().hearts).toBe("ok");
    });

  for (const cause of ["robot", "changed"] as const)
    it(`${cause} at a heart: Reading only (no website session kept, hearts open Inkbunny), the cause said once, the account still signed in`, async () => {
      const { ib, heart } = await signedIn();
      favReplies.push({ result: cause });
      expect(await run(heart.ibHeart(1, true))).toBe("failed");
      expect(ib.store.get()).toMatchObject({ user: "some_one", session: null, reading: cause });
      expect(JSON.parse(ls.get("e6ss:v1:ib-creds")!).session).toBeNull();
      expect(flagsMod.getIbFlags().store.get().hearts).toBe("open");
      expect(toast.mock.calls[0][0]).toBe(heart.READING_LINE[cause]);
      toast.mockClear();
      // the first tap of a visit says the cause once: it was said at the heart, so not again
      heart.readingOnlyTap();
      expect(toast).not.toHaveBeenCalled();
    });

  it("`off` at a heart is Reading only too; the lines are UX §2's, as the sign-in's toast says them", async () => {
    const { READING_LINE } = await import("@/lib/ib/heart");
    const { READING_ONLY_TOAST } = await import("@/screens/ib/IbSignIn");
    for (const c of Object.keys(READING_LINE) as (keyof typeof READING_LINE)[]) expect(READING_ONLY_TOAST[c]).toBe(`Signed in. ${READING_LINE[c]}`);
    const { heart } = await signedIn();
    web = (p) => (p === "fav" ? { status: 503, body: { result: "off" } } : site(p));
    expect(await run(heart.ibHeart(1, true))).toBe("failed");
    expect(flagsMod.getIbFlags().store.get().hearts).toBe("open");
    expect(mod.getIbSession().store.get().reading).toBe("off");
  });

  it("an expired website session: 'sign-in' (the caller offers it), the blob dropped, cause unknown so no line on a tap", async () => {
    const { ib, heart } = await signedIn();
    favReplies.push({ result: "signed-out" });
    expect(await run(heart.ibHeart(1, true))).toBe("sign-in");
    expect(ib.store.get()).toMatchObject({ session: null, reading: null, user: "some_one" });
    // hearts are as they were: the next one asks for the sign-in again (a reload, which knows only that there is no session, is Reading only)
    expect(flagsMod.getIbFlags().store.get().hearts).toBe("ok");
    heart.readingOnlyTap();
    expect(toast).not.toHaveBeenCalled();
  });

  it("a tap in Reading only whose cause this visit knows says it once, with a way to sign in again", async () => {
    const { ib, heart } = await signedIn();
    ib.readingOnly("refused");
    heart.readingOnlyTap();
    heart.readingOnlyTap();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0]).toBe(heart.READING_LINE.refused);
    expect(toast.mock.calls[0][1]).toMatchObject({ action: { label: "Sign in again" } });
  });

  it("busy and unreachable fail the heart with the §12 words, and leave the session alone", async () => {
    const { ib, heart } = await signedIn();
    const err = toastError;
    web = (p) => (p === "fav" ? { body: { result: "busy" } } : site(p));
    expect(await run(heart.ibHeart(1, true))).toBe("failed");
    web = (p) => (p === "fav" ? { status: 502, body: { result: "upstream" } } : site(p));
    expect(await run(heart.ibHeart(1, true))).toBe("failed");
    expect(err.mock.calls.map((c) => c[0])).toEqual(["Inkbunny asked us to slow down. Try again in a minute.", "Couldn't reach Inkbunny"]);
    expect(ib.store.get().session).toBe("sealed-blob_1");
  });

  it("signing out while a heart is in flight: the reply is dropped ('stale'), nothing is put back, and the logout ends the session", async () => {
    const { ib, heart } = await signedIn();
    web = (p) => (p === "fav" ? "hang" : site(p));
    const h = heart.ibHeart(1, true);
    await vi.advanceTimersByTimeAsync(10);
    const out = ib.signOut();
    await vi.advanceTimersByTimeAsync(10);
    gate!({ body: { result: "ok", session: "sealed-blob_9" } });
    expect(await run(h)).toBe("stale");
    await run(out);
    expect(ib.store.get().session).toBeNull();
    // the sign-out ended the newest session the dropped reply brought
    const logout = sent.find((s) => s.url === "/ib/web/logout");
    expect(logout?.fields.session).toBe("sealed-blob_9");
    expect(JSON.parse(ls.get("e6ss:v1:ib-creds") ?? "null")).toBeNull();
  });
});
