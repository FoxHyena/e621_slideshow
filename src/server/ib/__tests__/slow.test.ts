import { afterEach, describe, expect, it, vi } from "vitest";
import { API_TRIES, API_TRY_MS } from "../handler";
import { env, fakeUpstream, form, post } from "./helpers";

/** A slow Inkbunny costs the app's lane seconds, not a minute, and isn't read as "slow down" (DECISIONS 2026-12-07, P2). */

const search = () => {
  const f = form({ sid: "s", text: "x" });
  return post("/api/search.php", f.body, f.headers);
};
const never = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_, fail) => init?.signal?.addEventListener("abort", () => fail(new Error("aborted"))));

describe("a slow API answer", () => {
  afterEach(() => vi.useRealTimers());

  it("is tried once more at most", () => {
    expect(API_TRIES).toBe(2);
  });

  it("headers that don't come in API_TRY_MS: `slow` (503), and not tried again", async () => {
    vi.useFakeTimers();
    const { calls, handle } = fakeUpstream((c) => never(c.url, c.init));
    const out = handle(search(), env());
    await vi.advanceTimersByTimeAsync(API_TRY_MS + 10);
    const r = await out;
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ result: "slow" });
    expect(calls).toHaveLength(1);
  });

  it("a first chunk that doesn't come within the same try's time: `slow`", async () => {
    vi.useFakeTimers();
    const { calls, handle } = fakeUpstream(async () => {
      await new Promise((r) => setTimeout(r, API_TRY_MS - 1000));
      return new Response(new ReadableStream({ pull: () => new Promise(() => undefined) }));
    });
    const out = handle(search(), env());
    await vi.advanceTimersByTimeAsync(API_TRY_MS + 10);
    const r = await out;
    expect(await r.json()).toEqual({ result: "slow" });
    expect(calls).toHaveLength(1);
  });

  it("the website routes keep their 'busy' for the same", async () => {
    vi.useFakeTimers();
    const { handle } = fakeUpstream((c) => never(c.url, c.init));
    const f = form({ username: "someone", password: "x" });
    const out = handle(post("/web/login", f.body, f.headers), env());
    // the sealing key's check is real crypto (not a timer): keep the clock going until the answer is in
    let done = false;
    void out.then(() => (done = true));
    for (let n = 0; n < 200 && !done; n++) await vi.advanceTimersByTimeAsync(1000);
    expect(await (await out).json()).toEqual({ result: "busy" });
  });
});
