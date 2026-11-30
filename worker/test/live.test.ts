import { describe, expect, it } from "vitest";
import { API_TRIES } from "../src/index";
import { APP, TEST_KEY, W, env, fakeUpstream, form, page, post, type Call } from "./helpers";
import { seal } from "../src/seal";

/** Fixes from Gate 0's live checks (TESTING.md, 2026-11-29). */

const search = () => {
  const f = form({ sid: "s", submissions_per_page: "1" });
  return post("/api/search.php", f.body, f.headers);
};

describe("empty 200s from Inkbunny are tried again", () => {
  it("an API call that comes back empty is sent again, the same, and the first real answer is passed on", async () => {
    let n = 0;
    const { calls, handle } = fakeUpstream(() => (++n < 3 ? new Response("") : new Response('{"submissions":[]}', { headers: { "Content-Type": "application/json" } })));
    const r = await handle(search(), env());
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('{"submissions":[]}');
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((c) => c.body)).size).toBe(1);
  });

  it(`after ${API_TRIES} empty answers the app gets busy (Inkbunny is resting)`, async () => {
    const { calls, handle } = fakeUpstream(() => new Response(""));
    const r = await handle(search(), env());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ result: "busy" });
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

  it("a website page (GET) that comes back empty is fetched again; a form post is not", async () => {
    let pages = 0;
    const { calls, handle } = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path.startsWith("/s/")) return ++pages < 2 ? new Response("") : new Response(page({ signedIn: true }));
      return new Response('/*-secure- {"success":"yes"} */');
    });
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    expect(await (await handle(post("/web/fav", f.body, f.headers), env())).json()).toEqual({ result: "ok" });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/s/5", "/s/5", "/submissionfav_process.php"]);

    const empty = fakeUpstream((c: Call) => (new URL(c.url).pathname.startsWith("/s/") ? new Response(page({ signedIn: true })) : new Response("")));
    const g = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    await empty.handle(post("/web/fav", g.body, g.headers), env());
    expect(empty.calls.filter((c) => new URL(c.url).pathname === "/submissionfav_process.php")).toHaveLength(1);
  });
});

describe("full files redirect to a storage node", () => {
  const img = (path = "files/full/1/1_a.png", headers: Record<string, string> = {}) =>
    new Request(`${W}/img/${path}`, { headers: { Origin: APP, ...headers } });

  it("follows sf → tx1.ib.metapix.net with the same Referer and Range, and passes the file on", async () => {
    const { calls, handle } = fakeUpstream((c: Call) =>
      new URL(c.url).hostname === "sf.ib.metapix.net"
        ? new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/files/full/1/1_a.png" } })
        : new Response("x", { status: 206, headers: { "Content-Type": "image/png", "Content-Range": "bytes 0-0/9" } }),
    );
    const r = await handle(img(undefined, { Range: "bytes=0-0" }), env());
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe("bytes 0-0/9");
    expect(calls.map((c) => c.url)).toEqual(["https://sf.ib.metapix.net/files/full/1/1_a.png", "https://tx1.ib.metapix.net/files/full/1/1_a.png"]);
    expect(calls[1].headers.get("Referer")).toBe("https://inkbunny.net/");
    expect(calls[1].headers.get("Range")).toBe("bytes=0-0");
    expect(calls[1].init.redirect).toBe("manual");
  });

  it("refuses a redirect anywhere but an https file host, and more than two of them", async () => {
    for (const loc of [
      "https://evil.example/x.png",
      "http://tx1.ib.metapix.net/x.png",
      "https://ib.metapix.net.evil.example/x.png",
      "https://metapix.net/x.png",
      "https://tx1.ib.metapix.net:8443/x.png",
      "https://u:p@tx1.ib.metapix.net/x.png",
      "https://inkbunny.net/x.png",
    ]) {
      const { calls, handle } = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: loc } }));
      expect((await handle(img(), env())).status, loc).toBe(502);
      expect(calls, loc).toHaveLength(1);
    }
    const loop = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/again.png" } }));
    expect((await loop.handle(img(), env())).status).toBe(502);
    expect(loop.calls).toHaveLength(3);
  });
});
