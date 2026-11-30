import { describe, expect, it } from "vitest";
import { Busy, nonEmpty } from "../src/env";
import { API_TRIES } from "../src/index";
import { seal } from "../src/seal";
import { APP, TEST_KEY, W, env, fakeUpstream, form, limiter, page, post, type Call } from "./helpers";

/** Fixes from Gate 0 live fix, review round 2 (REVIEWS.md). */

const result = async (r: Response) => ((await r.json()) as { result: string }).result;
const path = (c: Call) => new URL(c.url).pathname;
const heart = async () => {
  const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
  return post("/web/fav", f.body, f.headers);
};
const webLogin = () => {
  const f = form({ username: "someone", password: "x" });
  return post("/web/login", f.body, f.headers);
};

describe("an empty answer says nothing sure", () => {
  it("an empty answer to the password post, then a signed-out /s/1, is busy, not a wrong password", async () => {
    const { handle } = fakeUpstream((c) => {
      if (path(c) === "/login_process.php") return new Response("");
      return new Response(page());
    });
    expect(await result(await handle(webLogin(), env()))).toBe("busy");
  });

  it("a real answer to the password post that stays signed out is still refused", async () => {
    const { handle } = fakeUpstream(() => new Response(page()));
    expect(await result(await handle(webLogin(), env()))).toBe("refused");
  });

  it("a heart post that went up twice and then gets a no is busy; sent once, a no is refused", async () => {
    let posts = 0;
    const twice = fakeUpstream((c) => {
      if (path(c).startsWith("/s/")) return new Response(page({ signedIn: true }));
      return ++posts < 2 ? new Response("") : new Response('/*-secure- {"success":"no"} */');
    });
    expect(await result(await twice.handle(await heart(), env()))).toBe("busy");

    const once = fakeUpstream((c) => (path(c).startsWith("/s/") ? new Response(page({ signedIn: true })) : new Response('/*-secure- {"success":"no"} */')));
    expect(await result(await once.handle(await heart(), env()))).toBe("refused");
  });
});

describe("every upstream fetch after the first is charged", () => {
  it("a heart's second fetch costs one more of the everything limit", async () => {
    const all = limiter(true);
    const { calls, handle } = fakeUpstream((c) => (path(c).startsWith("/s/") ? new Response(page({ signedIn: true })) : new Response('/*-secure- {"success":"yes"} */')));
    expect(await result(await handle(await heart(), env({ ALL_LIMIT: all })))).toBe("ok");
    expect(calls).toHaveLength(2);
    expect(all.keys).toHaveLength(2);
  });

  it("a limit spent part way through a website route answers 429 busy and goes no further", async () => {
    let n = 0;
    const tight = { limit: async () => ({ success: ++n < 2 }) };
    const { calls, handle } = fakeUpstream(() => new Response(page()));
    const r = await handle(webLogin(), env({ ALL_LIMIT: tight }));
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ result: "busy" });
    expect(calls).toHaveLength(1);
  });

  it("a website page's empty retries are charged", async () => {
    const all = limiter(true);
    const { calls, handle } = fakeUpstream(() => new Response(""));
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    await handle(post("/web/logout", f.body, f.headers), env({ ALL_LIMIT: all }));
    expect(calls).toHaveLength(3);
    expect(all.keys).toHaveLength(3);
  });

  it("a member's API sign-in retry is charged to the name and the members' ceiling too", async () => {
    const login = limiter(true);
    const ceiling = limiter(true);
    const { calls, handle } = fakeUpstream(() => new Response(""));
    const f = form({ username: "someone", password: "x" });
    await handle(post("/api/login.php", f.body, f.headers), env({ LOGIN_LIMIT: login, SIGNIN_CEILING: ceiling }));
    expect(calls).toHaveLength(API_TRIES);
    expect(login.keys.filter((k) => k.startsWith("user:"))).toHaveLength(API_TRIES);
    expect(ceiling.keys).toHaveLength(API_TRIES);
  });

  it("the storage redirect's hop is charged", async () => {
    const all = limiter(true);
    const { calls, handle } = fakeUpstream((c) =>
      new URL(c.url).hostname === "sf.ib.metapix.net"
        ? new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/files/full/1/1_a.png" } })
        : new Response("x", { headers: { "Content-Type": "image/png" } }),
    );
    const r = await handle(new Request(`${W}/img/files/full/1/1_a.png`, { headers: { Origin: APP } }), env({ ALL_LIMIT: all }));
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(all.keys).toHaveLength(2);
  });
});

describe("smaller items", () => {
  it("the API sign-out is sent once: an empty answer is busy", async () => {
    const { calls, handle } = fakeUpstream(() => new Response(""));
    const f = form({ sid: "s" });
    const r = await handle(post("/api/logout.php", f.body, f.headers), env());
    expect(r.status).toBe(503);
    expect(calls).toHaveLength(1);
  });

  it("the storage redirect must point at a file path too", async () => {
    for (const loc of ["https://tx1.ib.metapix.net/x.png", "https://tx1.ib.metapix.net/admin/files/x.png", "https://tx1.ib.metapix.net/files/a%2F..%2Fb.png", "https://tx1.ib.metapix.net/files//x.png"]) {
      const { calls, handle } = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: loc } }));
      expect((await handle(new Request(`${W}/img/files/full/1/1_a.png`, { headers: { Origin: APP } }), env())).status, loc).toBe(502);
      expect(calls, loc).toHaveLength(1);
    }
  });

  it("an endless run of zero-length chunks counts as empty", async () => {
    const zeros = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(0)) });
    expect(await nonEmpty(zeros)).toBeNull();
  });

  it("a first chunk that never comes is busy (503), not a wait forever", async () => {
    let cancelled = false;
    const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => undefined), cancel: () => void (cancelled = true) });
    const err = await nonEmpty(stalled, 20).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Busy);
    expect((err as Busy).status).toBe(503);
    expect(cancelled).toBe(true);
  });
});
