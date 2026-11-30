import { describe, expect, it } from "vitest";
import { clientIp } from "../client";
import { memoryLimiter } from "../limiter";
import { serverEnv } from "../server-env";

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

  it("keeps at most 10,000 keys: a flood of new keys drops the oldest, not memory", async () => {
    const t = 0;
    const l = memoryLimiter(1, 60_000, () => t);
    expect((await l.limit({ key: "first" })).success).toBe(true);
    for (let i = 0; i < 10_000; i++) await l.limit({ key: `k${i}` });
    // "first" was dropped, so it starts a fresh window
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
});
