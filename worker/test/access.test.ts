import { describe, expect, it, vi } from "vitest";
import { Busy, patient } from "../src/env";
import { clientKey } from "../src/origins";
import { APP, W, env, fakeUpstream, img, limiter, type Call } from "./helpers";

/**
 * Who gets in, the kill switch, limits and storage redirects: kept from Gate 0's rounds (REVIEWS) when
 * the Worker was stripped to pictures only (Phase 4, S1).
 */

describe("pictures only", () => {
  it("404s everything outside /img/, the old API and website routes included, without calling Inkbunny", async () => {
    const { calls, handle } = fakeUpstream();
    for (const p of ["/", "/api/login.php", "/api/search.php", "/web/login", "/web/fav", "/web/logout", "/favicon.ico", "/imgx/files/a.jpg"]) {
      for (const method of ["GET", "POST"]) {
        const r = await handle(new Request(`${W}${p}`, { method, headers: { Origin: APP }, body: method === "POST" ? "username=a&password=b" : undefined }), env());
        expect(r.status, `${method} ${p}`).toBe(404);
      }
    }
    expect(calls).toHaveLength(0);
  });
});

describe("who gets in", () => {
  const origins = {
    allowed: [
      "https://e621.cumdump.dog",
      "http://localhost:3630",
      "http://localhost:3640",
      "https://e621slideshow-b6asbn8nh-foxhyenas-projects.vercel.app",
      "https://e621slideshow-git-claude-x-foxhyenas-projects.vercel.app",
      "http://192.168.1.21:3640",
      "http://10.0.0.5:3640",
      "http://172.16.4.2:3640",
      "http://172.31.255.255:3640",
    ],
    refused: [
      "https://evil.example",
      "https://e621.cumdump.dog.evil.example",
      "http://e621.cumdump.dog",
      "http://localhost:3000",
      "https://e621slideshow-x-otherteam.vercel.app",
      "https://e621slideshow-x-foxhyenas-projects.vercel.app.evil.example",
      "http://192.168.1.21:3630",
      "http://172.32.0.1:3640",
      "http://8.8.8.8:3640",
      "http://10.1.2:3640",
      "http://192.168.1.1.1:3640",
      "http://192.168.1.256:3640",
      "http://10.999.1.1:3640",
      "https://e621slideshow-abc123xyz-evil-foxhyenas-projects.vercel.app",
      "null",
    ],
  };

  it("echoes Access-Control-Allow-Origin for allowed origins only, always with Vary: Origin", async () => {
    for (const o of origins.allowed) {
      const { handle } = fakeUpstream();
      const r = await handle(img(undefined, { Origin: o }), env());
      expect(r.status, o).toBe(200);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe(o);
      expect(r.headers.get("Vary")).toBe("Origin");
    }
    for (const o of origins.refused) {
      const { calls, handle } = fakeUpstream();
      const r = await handle(img(undefined, { Origin: o }), env());
      expect(r.status, o).toBe(403);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(r.headers.get("Vary")).toBe("Origin");
      expect(calls).toHaveLength(0);
    }
  });

  it("answers a preflight for an allowed origin and refuses others", async () => {
    const { calls, handle } = fakeUpstream();
    const ok = await handle(img(undefined, { Origin: APP }, "OPTIONS"), env());
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(ok.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD");
    expect(ok.headers.get("Access-Control-Allow-Headers")).toBe("Range");
    expect(ok.headers.get("Access-Control-Max-Age")).toBe("600");
    expect(ok.headers.get("Vary")).toBe("Origin");
    const no = await handle(img(undefined, { Origin: "https://evil.example" }, "OPTIONS"), env());
    expect(no.status).toBe(403);
    expect(no.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("anchors the configured regexes", async () => {
    const { handle } = fakeUpstream();
    const loose = env({ PREVIEW_ORIGIN_RE: "https://e621slideshow-[a-z0-9-]+\\.vercel\\.app" });
    expect((await handle(img(undefined, { Origin: "https://e621slideshow-a.vercel.app.evil.example" }), loose)).status).toBe(403);
  });

  it("a config regex that doesn't compile matches nothing instead of crashing", async () => {
    const { handle } = fakeUpstream();
    const broken = env({ LAN_ORIGIN_RE: "(unclosed" });
    expect((await handle(img(undefined, { Origin: "http://10.0.0.1:3640" }), broken)).status).toBe(403);
    expect((await handle(img(), broken)).status).toBe(200);
  });
});

describe("kill switch and limits", () => {
  it("IB_OFF=1 makes every picture 503 without calling Inkbunny, readable by the app", async () => {
    const { calls, handle } = fakeUpstream();
    const r = await handle(img(), env({ IB_OFF: "1" }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ result: "off" });
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(calls).toHaveLength(0);
  });

  it("429s when the limiter says no, keyed by the client IP", async () => {
    const { calls, handle } = fakeUpstream();
    const all = limiter(false);
    const r = await handle(img(undefined, { Origin: APP, "CF-Connecting-IP": "203.0.113.9" }), env({ ALL_LIMIT: all }));
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ result: "busy" });
    expect(all.keys).toEqual(["ip:203.0.113.9"]);
    expect(calls).toHaveLength(0);
  });

  it("a refused path or a hotlink costs nothing", async () => {
    const all = limiter(true);
    const { handle } = fakeUpstream();
    expect((await handle(img("files/%2e%2e/x"), env({ ALL_LIMIT: all }))).status).toBe(404);
    await handle(img(undefined, { Referer: "https://evil.example/" }), env({ ALL_LIMIT: all }));
    expect(all.keys).toHaveLength(0);
  });

  it("the storage redirect's hop is charged; a limit spent at the hop is busy", async () => {
    const hop = (c: Call) =>
      new URL(c.url).hostname === "sf.ib.metapix.net"
        ? new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/files/full/1/1_a.png" } })
        : new Response("x", { headers: { "Content-Type": "image/png" } });
    const all = limiter(true);
    const ok = fakeUpstream(hop);
    expect((await ok.handle(img(), env({ ALL_LIMIT: all }))).status).toBe(200);
    expect(ok.calls).toHaveLength(2);
    expect(all.keys).toHaveLength(2);

    let n = 0;
    const once = { limit: async () => ({ success: n++ === 0 }) };
    const spent = fakeUpstream(hop);
    expect((await spent.handle(img(), env({ ALL_LIMIT: once }))).status).toBe(429);
    expect(spent.calls).toHaveLength(1);
  });

  it("a limiter that throws gives a clean 502 the app can read, not a crash", async () => {
    const { handle } = fakeUpstream();
    const broken = { limit: async () => { throw new Error("down"); } };
    const r = await handle(img(), env({ ALL_LIMIT: broken }));
    expect(r.status).toBe(502);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
  });

  it("Inkbunny unreachable is a 502 with no detail", async () => {
    const { handle } = fakeUpstream(() => {
      throw new TypeError("network down at sf.ib.metapix.net");
    });
    const r = await handle(img(), env());
    expect(r.status).toBe(502);
    expect(await r.text()).toBe('{"result":"upstream"}');
  });
});

describe("pinned edges (round 1, attacker #4)", () => {
  it("a POST with a body is 405 and its body is never read", async () => {
    const { calls, handle } = fakeUpstream();
    const req = new Request(`${W}/img/files/full/1/1_a.png`, { method: "POST", body: "username=a&password=b", headers: { Origin: APP } });
    const r = await handle(req, env());
    expect(r.status).toBe(405);
    expect(req.bodyUsed).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("drops the query string: Inkbunny gets the path alone", async () => {
    const { calls, handle } = fakeUpstream();
    await handle(new Request(`${W}/img/files/full/1/1_a.png?x=https://evil.example/`, { headers: { Origin: APP } }), env());
    expect(calls[0].url).toBe("https://sf.ib.metapix.net/files/full/1/1_a.png");
  });

  it("an escaped NUL or slash in a file name stays one literal path segment", async () => {
    const { calls, handle } = fakeUpstream();
    for (const p of ["files/full/1/a%00.png", "files/full/1/a%2Fb.png"]) await handle(img(p), env());
    expect(calls.map((c) => c.url)).toEqual(["https://sf.ib.metapix.net/files/full/1/a%00.png", "https://sf.ib.metapix.net/files/full/1/a%2Fb.png"]);
  });

  it("a preflight answers while IB_OFF=1, and neither it nor a hotlink touches the limiter", async () => {
    const all = limiter(true);
    const { calls, handle } = fakeUpstream();
    expect((await handle(img(undefined, { Origin: APP }, "OPTIONS"), env({ IB_OFF: "1", ALL_LIMIT: all }))).status).toBe(204);
    expect((await handle(img(undefined, { Origin: APP }, "OPTIONS"), env({ ALL_LIMIT: all }))).status).toBe(204);
    expect((await handle(img(undefined, { Referer: "https://evil.example/" }), env({ ALL_LIMIT: all }))).status).toBe(403);
    expect(all.keys).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe("round 2 (attacker #1, #2)", () => {
  it("refuses a double-escaped path, here and in a storage redirect", async () => {
    const { calls, handle } = fakeUpstream();
    expect((await handle(img("files/%252e%252e%252fx.png"), env())).status).toBe(404);
    expect(calls).toHaveLength(0);
    const hop = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/files/%252e%252e/x.png" } }));
    expect((await hop.handle(img(), env())).status).toBe(502);
  });

  it("keeps Inkbunny's Cache-Control for 200, 206 and 304 only; an upstream error is no-store", async () => {
    for (const [status, want] of [[200, "max-age=60"], [206, "max-age=60"], [304, "max-age=60"], [403, "no-store"], [429, "no-store"], [503, "no-store"]] as const) {
      const { handle } = fakeUpstream(() => new Response(status === 304 ? null : "x", { status, headers: { "Cache-Control": "max-age=60" } }));
      expect((await handle(img(), env())).headers.get("Cache-Control"), String(status)).toBe(want);
    }
  });
});

describe("client keys", () => {
  it("keys IPv6 clients by their /64", () => {
    expect(clientKey("2001:db8:1:2:aaaa::1")).toBe("ip6:2001:db8:1:2");
    expect(clientKey("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("ip6:2001:db8:1:2");
    expect(clientKey("2001:db8::1")).toBe("ip6:2001:db8:0:0");
    expect(clientKey("198.51.100.7")).toBe("ip:198.51.100.7");
    expect(clientKey(null)).toBe("ip:unknown");
  });

  it("folds every spelling of an IPv4-mapped address to that IPv4 client", () => {
    for (const ip of ["::ffff:1.2.3.4", "::FFFF:1.2.3.4"]) expect(clientKey(ip), ip).toBe("ip:1.2.3.4");
    for (const ip of ["::ffff:192.0.2.161", "::ffff:c000:2a1", "0:0:0:0:0:ffff:c000:02a1", "::FFFF:C000:2A1"]) expect(clientKey(ip), ip).toBe("ip:192.0.2.161");
    expect(clientKey("2001:db8::ffff:c000:2a1")).toBe("ip6:2001:db8:0:0");
  });
});

describe("full files redirect to a storage node", () => {
  const toTx1 = (name = "1_a.png") => (c: Call) =>
    new URL(c.url).hostname === "sf.ib.metapix.net"
      ? new Response(null, { status: 302, headers: { Location: `https://tx1.ib.metapix.net/files/full/1/${name}` } })
      : new Response("x", { status: 206, headers: { "Content-Type": "image/png", "Content-Range": "bytes 0-0/9" } });

  it("follows sf → tx1.ib.metapix.net with the same Referer and Range, and passes the file on", async () => {
    const { calls, handle } = fakeUpstream(toTx1());
    const r = await handle(img(undefined, { Origin: APP, Range: "bytes=0-0" }), env());
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe("bytes 0-0/9");
    expect(calls.map((c) => c.url)).toEqual(["https://sf.ib.metapix.net/files/full/1/1_a.png", "https://tx1.ib.metapix.net/files/full/1/1_a.png"]);
    expect(calls[1].headers.get("Referer")).toBe("https://inkbunny.net/");
    expect(calls[1].headers.get("Range")).toBe("bytes=0-0");
    expect(calls[1].init.redirect).toBe("manual");
  });

  it("follows a storage redirect to a %-escaped file name", async () => {
    const { calls, handle } = fakeUpstream(toTx1("my%20pic.png"));
    expect((await handle(img("files/full/1/my%20pic.png"), env())).status).toBe(206);
    expect(calls).toHaveLength(2);
  });

  it("refuses a redirect anywhere but an https file host and a file path, and more than two of them", async () => {
    for (const loc of [
      "https://evil.example/x.png",
      "http://tx1.ib.metapix.net/x.png",
      "https://ib.metapix.net.evil.example/x.png",
      "https://metapix.net/x.png",
      "https://tx1.ib.metapix.net:8443/x.png",
      "https://u:p@tx1.ib.metapix.net/x.png",
      "https://inkbunny.net/x.png",
      "https://tx1.ib.metapix.net/x.png",
      "https://tx1.ib.metapix.net/admin/files/x.png",
      "https://tx1.ib.metapix.net/files/a%2F..%2Fb.png",
      "https://tx1.ib.metapix.net/files//x.png",
    ]) {
      const { calls, handle } = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: loc } }));
      expect((await handle(img(), env())).status, loc).toBe(502);
      expect(calls, loc).toHaveLength(1);
    }
    let k = 0;
    const loop = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: `https://tx${++k}.ib.metapix.net/files/full/1/again.png` } }));
    expect((await loop.handle(img(), env())).status).toBe(502);
    expect(loop.calls).toHaveLength(3);
  });

  it("refuses a redirect with no Location, an empty one, or one back to the same URL, without fetching again", async () => {
    for (const headers of [{}, { Location: "" }, { Location: "https://sf.ib.metapix.net/files/full/1/1_a.png" }] as Record<string, string>[]) {
      const { calls, handle } = fakeUpstream(() => new Response(null, { status: 302, headers }));
      expect((await handle(img(), env())).status).toBe(502);
      expect(calls).toHaveLength(1);
    }
  });

  it("HEAD follows the redirect as HEAD and answers with no body", async () => {
    const { calls, handle } = fakeUpstream(toTx1());
    const r = await handle(img(undefined, { Origin: APP }, "HEAD"), env());
    expect(r.body).toBeNull();
    expect(calls.map((c) => c.init.method)).toEqual(["HEAD", "HEAD"]);
  });
});

describe("small items", () => {
  it("forwards If-Range", async () => {
    const { calls, handle } = fakeUpstream(() => new Response("x"));
    await handle(img(undefined, { Origin: APP, Range: "bytes=0-1", "If-Range": '"e1"' }), env());
    expect(calls[0].headers.get("If-Range")).toBe('"e1"');
  });

  it("HEAD answers with a null body even when upstream sends one", async () => {
    const { handle } = fakeUpstream(() => new Response("body", { headers: { "Content-Length": "4" } }));
    const r = await handle(img(undefined, { Origin: APP }, "HEAD"), env());
    expect(r.status).toBe(200);
    expect(r.body).toBeNull();
    expect(r.headers.get("Content-Length")).toBe("4");
  });

  it("a picture whose headers don't come in 10 s is 503 busy, readable by the app's probe", async () => {
    vi.useFakeTimers();
    try {
      const { handle } = fakeUpstream((c) => new Promise((_, fail) => c.init.signal?.addEventListener("abort", () => fail(new Error("aborted")))));
      const pending = handle(img(), env());
      await vi.advanceTimersByTimeAsync(10_000);
      const r = await pending;
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ result: "busy" });
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    } finally {
      vi.useRealTimers();
    }
  });

  it("headers that never come are Busy(503), and the fetch is aborted", async () => {
    let aborted = false;
    const stuck = patient(
      (_url, init) =>
        new Promise((_, fail) =>
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            fail(new Error("aborted"));
          }),
        ),
      20,
    );
    const err = await stuck("https://sf.ib.metapix.net/", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Busy);
    expect(aborted).toBe(true);
    const fine = patient(async () => new Response("x"), 20);
    expect(await (await fine("https://sf.ib.metapix.net/", {})).text()).toBe("x");
  });
});
