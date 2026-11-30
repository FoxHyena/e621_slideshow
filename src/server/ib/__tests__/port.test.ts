import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIp } from "../client";
import { Busy, textInTime } from "../env";
import { HARD_MS, SOFT_MS } from "../handler";
import { KEYS_MAX, memoryLimiter } from "../limiter";
import { serverEnv } from "../server-env";
import { env, fakeUpstream, form, page, post, type Call } from "./helpers";

/** What the port to the app added (PLAN §3b). */

describe("the in-memory limiter", () => {
  it("allows `limit` per key per window, then refuses until the window ends", async () => {
    let t = 0;
    const l = memoryLimiter(2, 1000, () => t);
    const ok = async (key: string) => (await l.limit({ key })).success;
    expect([await ok("a"), await ok("a"), await ok("a")]).toEqual([true, true, false]);
    expect(await ok("b")).toBe(true);
    t = 999;
    expect(await ok("a")).toBe(false);
    t = 1000;
    expect([await ok("a"), await ok("a"), await ok("a")]).toEqual([true, true, false]);
  });

  it("keeps at most 10,000 keys: when full of live windows a new key is refused, never a live count reset", async () => {
    let t = 0;
    const l = memoryLimiter(1, 60_000, () => t);
    expect((await l.limit({ key: "first" })).success).toBe(true);
    for (let i = 1; i < KEYS_MAX; i++) await l.limit({ key: `k${i}` });
    // full: "first" keeps its spent window, and a new key is refused
    expect((await l.limit({ key: "first" })).success).toBe(false);
    expect((await l.limit({ key: "new" })).success).toBe(false);
    // once the windows end, room again
    t = 60_000;
    expect((await l.limit({ key: "new" })).success).toBe(true);
    expect((await l.limit({ key: "first" })).success).toBe(true);
  });
});

describe("server settings", () => {
  it("reads IB_OFF and IB_JAR_KEY from server env, and always has all four limiters", () => {
    const before = { off: process.env.IB_OFF, key: process.env.IB_JAR_KEY };
    process.env.IB_OFF = "1";
    process.env.IB_JAR_KEY = "k";
    const e = serverEnv();
    expect(e.IB_OFF).toBe("1");
    expect(e.JAR_KEY).toBe("k");
    for (const k of ["LOGIN_LIMIT", "SIGNIN_CEILING", "FAV_LIMIT", "ALL_LIMIT"] as const) expect(e[k], k).toBeTruthy();
    process.env.IB_OFF = before.off;
    process.env.IB_JAR_KEY = before.key;
    if (before.off === undefined) delete process.env.IB_OFF;
    if (before.key === undefined) delete process.env.IB_JAR_KEY;
  });
});

describe("the client's address", () => {
  it("x-real-ip first, else the first x-forwarded-for, else none", () => {
    expect(clientIp(new Headers({ "x-real-ip": " 1.2.3.4 ", "x-forwarded-for": "5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 9.9.9.9" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers({ "x-forwarded-for": " , 9.9.9.9" }))).toBeNull();
    expect(clientIp(new Headers())).toBeNull();
  });

  it("only a real IP address counts: anything else is no address", () => {
    expect(clientIp(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    for (const bad of ["not-an-ip", "1.2.3.4:80", "1.2.3", "::g", "1.2.3.4 5.6.7.8"])
      expect(clientIp(new Headers({ "x-real-ip": bad })), bad).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "evil, 1.2.3.4" }))).toBeNull();
  });
});

const result = async (r: Response) => ((await r.json()) as { result: string }).result;
const path = (c: Call) => new URL(c.url).pathname;
const webLogin = () => {
  const f = form({ username: "someone", password: "x" });
  return post("/web/login", f.body, f.headers);
};

describe("the whole-request deadline", () => {
  afterEach(() => vi.useRealTimers());

  it("no new fetch after SOFT_MS before anything is posted: busy", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { calls, handle } = fakeUpstream(() => {
      vi.setSystemTime(Date.now() + SOFT_MS / 2 + 1);
      return new Response(""); // empty: the API route tries again
    });
    const r = await handle(post("/api/search.php", "text=x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.status).toBe(503);
    expect(await result(r)).toBe("busy");
    expect(calls).toHaveLength(2); // the third try would start past SOFT_MS
  });

  it("after the password post, the follow-ups still run past SOFT_MS", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/login.php") return new Response(page());
      if (path(c) === "/login_process.php") {
        vi.setSystemTime(Date.now() + SOFT_MS + 1);
        return new Response("", { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
      }
      return new Response(page({ signedIn: true }));
    });
    expect(await result(await handle(webLogin(), env()))).toBe("ok");
    expect(calls.map(path)).toEqual(["/login.php", "/login_process.php", "/s/1"]);
  });

  it("but none past HARD_MS: busy, so the platform never cuts the function off", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/login.php") return new Response(page());
      if (path(c) === "/login_process.php") {
        vi.setSystemTime(Date.now() + HARD_MS + 1);
        return new Response("", { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
      }
      return new Response(page({ signedIn: true }));
    });
    expect(await result(await handle(webLogin(), env()))).toBe("busy");
    expect(calls.map(path)).toEqual(["/login.php", "/login_process.php"]);
  });
});

describe("an answer's text", () => {
  it("is read whole, across chunks and split characters", async () => {
    const bytes = new TextEncoder().encode("héllo");
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 2)); // splits the é
        c.enqueue(bytes.slice(2));
        c.close();
      },
    });
    expect(await textInTime(new Response(body))).toBe("héllo");
    expect(await textInTime(new Response(null))).toBe("");
  });

  it("a trickled body is Busy(503), and the body is cancelled", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("<html>"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const err = await textInTime(new Response(body), 20).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Busy);
    await Promise.resolve();
    expect(cancelled).toBe(true);
  });
});
