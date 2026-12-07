import { describe, expect, it } from "vitest";
import { API_TRIES } from "../handler";
import { TEST_KEY, env, fakeUpstream, form, limiter, page, post, type Call } from "./helpers";
import { seal } from "../seal";

/** Fixes from Gate 0's live checks (TESTING.md, 2026-11-29). */

const search = () => {
  const f = form({ sid: "s", submissions_per_page: "1" });
  return post("/api/search.php", f.body, f.headers);
};

describe("empty 200s from Inkbunny are tried again", () => {
  it("an API call that comes back empty is sent again, the same, and the first real answer is passed on", async () => {
    let n = 0;
    const { calls, handle } = fakeUpstream(() => (++n < API_TRIES ? new Response("") : new Response('{"submissions":[]}', { headers: { "Content-Type": "application/json" } })));
    const r = await handle(search(), env());
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('{"submissions":[]}');
    expect(calls).toHaveLength(API_TRIES);
    expect(new Set(calls.map((c) => c.body)).size).toBe(1);
  });

  it(`after ${API_TRIES} empty answers the app gets "slow": a failed call, not "slow down" (2026-12-07)`, async () => {
    const { calls, handle } = fakeUpstream(() => new Response(""));
    const r = await handle(search(), env());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ result: "slow" });
    expect(calls).toHaveLength(API_TRIES);
  });

  it("the sign-in is retried with the same rebuilt body", async () => {
    let n = 0;
    const { calls, handle } = fakeUpstream(() => (++n < 2 ? new Response("") : new Response('{"sid":"x"}')));
    const f = form({ username: "guest", password: "" });
    expect((await handle(post("/api/login.php", f.body, f.headers), env())).status).toBe(200);
    expect(calls.map((c) => c.body)).toEqual(["username=guest&password=", "username=guest&password="]);
  });

  it("only an empty 200 is retried: an error status or a real body is passed on at once", async () => {
    for (const res of [() => new Response("", { status: 500 }), () => new Response('{"error_code":2}'), () => new Response(null, { status: 204 })]) {
      const { calls, handle } = fakeUpstream(res);
      await handle(search(), env());
      expect(calls).toHaveLength(1);
    }
  });

  it("a website page (GET) that comes back empty is fetched again; so is the heart's post, which is safe to repeat", async () => {
    let pages = 0;
    const { calls, handle } = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path.startsWith("/s/")) return ++pages < 2 ? new Response("") : new Response(page({ signedIn: true }));
      return new Response('/*-secure- {"success":"yes"} */');
    });
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    expect(await (await handle(post("/web/fav", f.body, f.headers), env())).json()).toEqual({ result: "ok" });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/s/5", "/s/5", "/submissionfav_process.php"]);

    // a heart post that stays empty: tried 3 times in all, then "busy" (it says nothing either way)
    const empty = fakeUpstream((c: Call) => (new URL(c.url).pathname.startsWith("/s/") ? new Response(page({ signedIn: true })) : new Response("")));
    const g = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    expect(await (await empty.handle(post("/web/fav", g.body, g.headers), env())).json()).toEqual({ result: "busy" });
    expect(empty.calls.filter((c) => new URL(c.url).pathname === "/submissionfav_process.php")).toHaveLength(3);
  });

  it("the sign-in's password post is never repeated on an empty answer; the /s/1 check decides", async () => {
    const { calls, handle } = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path === "/login.php") return new Response(page());
      if (path === "/login_process.php") return new Response("", { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
      return new Response(page({ signedIn: true }));
    });
    const f = form({ username: "someone", password: "x" });
    expect(((await (await handle(post("/web/login", f.body, f.headers), env())).json()) as { result: string }).result).toBe("ok");
    expect(calls.filter((c) => new URL(c.url).pathname === "/login_process.php")).toHaveLength(1);
  });

  it("a page that stays empty stops after two more tries; an empty page after a redirect is tried again too", async () => {
    const stays = fakeUpstream(() => new Response(""));
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    await stays.handle(post("/web/logout", f.body, f.headers), env());
    expect(stays.calls).toHaveLength(3);

    let n = 0;
    const after = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path === "/s/1") return new Response(null, { status: 302, headers: { Location: "/home.php" } });
      return ++n < 2 ? new Response("") : new Response(page());
    });
    const g = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    expect(await (await after.handle(post("/web/logout", g.body, g.headers), env())).json()).toEqual({ result: "ok" });
    expect(after.calls.map((c) => new URL(c.url).pathname)).toEqual(["/s/1", "/home.php", "/home.php"]);
  });

  it("each extra API try is charged to the client's limits; a spent limit stops the retries", async () => {
    const all = limiter(true);
    const { handle } = fakeUpstream(() => new Response(""));
    await handle(search(), env({ ALL_LIMIT: all }));
    expect(all.keys).toHaveLength(API_TRIES); // the request, plus one per extra try

    let charged = 0;
    const tight = { limit: async () => ({ success: ++charged < 2 }) };
    const spent = fakeUpstream(() => new Response(""));
    expect((await spent.handle(search(), env({ ALL_LIMIT: tight }))).status).toBe(429);
    expect(spent.calls).toHaveLength(1);

    const login = limiter(true);
    const signIn = fakeUpstream(() => new Response(""));
    const h = form({ username: "guest", password: "" });
    await signIn.handle(post("/api/login.php", h.body, h.headers), env({ LOGIN_LIMIT: login }));
    expect(login.keys.filter((k) => k.startsWith("ip:"))).toHaveLength(API_TRIES);
  });

  it("a non-empty reply streams through, not read whole first", async () => {
    let pulls = 0;
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls++;
        if (pulls > 3) c.close();
        else c.enqueue(new TextEncoder().encode(pulls === 1 ? '{"a":' : pulls === 2 ? '"b"' : "}"));
      },
    });
    const { handle } = fakeUpstream(() => new Response(big, { headers: { "Content-Type": "application/json" } }));
    const r = await handle(search(), env());
    expect(pulls).toBeLessThan(3); // only the first chunk was read before answering
    expect(await r.text()).toBe('{"a":"b"}');
  });
});
