import { describe, expect, it } from "vitest";
import { BODY_MAX, SCRIPTS } from "../src/index";
import { clientKey } from "../src/origins";
import { APP, W, env, fakeUpstream, form, limiter, post } from "./helpers";

describe("API route", () => {
  it("passes each allowlisted script to inkbunny.net/api_<script>.php with the body untouched", async () => {
    for (const s of SCRIPTS) {
      const { calls, handle } = fakeUpstream(() => new Response('{"sid":"x"}', { headers: { "Content-Type": "application/json" } }));
      const f = form({ username: "guest", password: "" });
      const r = await handle(post(`/api/${s}.php`, f.body, f.headers), env());
      expect(r.status).toBe(200);
      expect(calls[0].url).toBe(`https://inkbunny.net/api_${s}.php`);
      expect(calls[0].body).toBe("username=guest&password=");
      expect(calls[0].headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
      expect(calls[0].init.redirect).toBe("manual");
    }
  });

  it("refuses scripts off the allowlist with 404, and never calls Inkbunny", async () => {
    for (const p of ["/api/delsubmission.php", "/api/../api_login.php", "/api/login", "/api/LOGIN.php", "/api/"]) {
      const { calls, handle } = fakeUpstream();
      const r = await handle(post(p, "x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
      expect(r.status, p).toBe(404);
      expect(calls).toHaveLength(0);
    }
  });

  it("is POST only: GET is 405, so a password can't land in a URL", async () => {
    const { calls, handle } = fakeUpstream();
    const r = await handle(new Request(`${W}/api/login.php?username=a&password=b`, { headers: { Origin: APP } }), env());
    expect(r.status).toBe(405);
    expect(r.headers.get("Allow")).toBe("POST");
    expect(calls).toHaveLength(0);
  });

  it("forwards no Cookie, Authorization or X-Forwarded-* header", async () => {
    const { calls, handle } = fakeUpstream();
    await handle(
      post("/api/search.php", "sid=x", {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: "PHPSESSID=leak",
        Authorization: "Basic leak",
        "X-Forwarded-For": "1.2.3.4",
      }),
      env(),
    );
    const sent = [...calls[0].headers.keys()].sort();
    expect(sent).toEqual(["accept", "content-type", "user-agent"]);
  });

  it("drops Set-Cookie and every other upstream header but Content-Type", async () => {
    const { handle } = fakeUpstream(
      () => new Response("{}", { headers: { "Content-Type": "application/json", "Set-Cookie": "PHPSESSID=abc", Server: "x" } }),
    );
    const r = await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.headers.get("Set-Cookie")).toBeNull();
    expect(r.headers.get("Server")).toBeNull();
    expect(r.headers.get("Content-Type")).toBe("application/json");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses an upstream redirect instead of following it", async () => {
    const { calls, handle } = fakeUpstream(() => new Response(null, { status: 302, headers: { Location: "https://evil.example/" } }));
    const r = await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.status).toBe(502);
    expect(calls).toHaveLength(1);
  });

  it("refuses a body over the cap with 413", async () => {
    const { calls, handle } = fakeUpstream();
    const r = await handle(post("/api/search.php", "x".repeat(BODY_MAX + 1), { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("answers 502 with no detail when Inkbunny is unreachable", async () => {
    const { handle } = fakeUpstream(() => {
      throw new TypeError("network down: secret detail");
    });
    const r = await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.status).toBe(502);
    expect(await r.text()).toBe('{"result":"upstream"}');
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
      const r = await handle(post("/api/search.php", "sid=x", { Origin: o, "Content-Type": "application/x-www-form-urlencoded" }), env());
      expect(r.status, o).toBe(200);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe(o);
      expect(r.headers.get("Vary")).toBe("Origin");
    }
    for (const o of origins.refused) {
      const { calls, handle } = fakeUpstream();
      const r = await handle(post("/api/search.php", "sid=x", { Origin: o, "Content-Type": "application/x-www-form-urlencoded" }), env());
      expect(r.status, o).toBe(403);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(r.headers.get("Vary")).toBe("Origin");
      expect(calls).toHaveLength(0);
    }
  });

  it("needs an Origin on API and website routes (a Referer alone isn't enough)", async () => {
    const { calls, handle } = fakeUpstream();
    for (const p of ["/api/search.php", "/web/login", "/web/fav"]) {
      const r = await handle(new Request(`${W}${p}`, { method: "POST", body: "x", headers: { Referer: `${APP}/following` } }), env());
      expect(r.status, p).toBe(403);
    }
    expect(calls).toHaveLength(0);
  });

  it("answers a preflight for an allowed origin and refuses others", async () => {
    const { handle } = fakeUpstream();
    const ok = await handle(new Request(`${W}/api/login.php`, { method: "OPTIONS", headers: { Origin: APP } }), env());
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(ok.headers.get("Access-Control-Allow-Methods")).toBe("POST");
    const img = await handle(new Request(`${W}/img/files/screen/1/a.jpg`, { method: "OPTIONS", headers: { Origin: APP } }), env());
    expect(img.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD");
    const no = await handle(new Request(`${W}/api/login.php`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), env());
    expect(no.status).toBe(403);
    expect(no.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("anchors the configured regexes", async () => {
    const { handle } = fakeUpstream();
    const loose = env({ PREVIEW_ORIGIN_RE: "https://e621slideshow-[a-z0-9-]+\\.vercel\\.app" });
    const r = await handle(
      post("/api/search.php", "sid=x", { Origin: "https://e621slideshow-a.vercel.app.evil.example", "Content-Type": "application/x-www-form-urlencoded" }),
      loose,
    );
    expect(r.status).toBe(403);
  });
});

describe("unknown paths, kill switch, rate limits", () => {
  it("404s anything outside the three routes", async () => {
    const { calls, handle } = fakeUpstream();
    for (const p of ["/", "/web/logoutx", "/web", "/favicon.ico", "/apix/login.php"]) {
      expect((await handle(post(p, "x"), env())).status, p).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  it("IB_OFF=1 makes every route 503 without calling Inkbunny, readable by the app", async () => {
    const { calls, handle } = fakeUpstream();
    const off = env({ IB_OFF: "1" });
    for (const req of [
      post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }),
      post("/web/login", "x"),
      new Request(`${W}/img/files/screen/1/a.jpg`, { headers: { Origin: APP } }),
    ]) {
      const r = await handle(req, off);
      expect(r.status).toBe(503);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    }
    expect(calls).toHaveLength(0);
  });

  it("429s when the all-routes limiter says no, keyed by the client IP", async () => {
    const { calls, handle } = fakeUpstream();
    const all = limiter(false);
    const r = await handle(
      post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "203.0.113.9" }),
      env({ ALL_LIMIT: all }),
    );
    expect(r.status).toBe(429);
    expect(all.keys).toEqual(["ip:203.0.113.9"]);
    expect(calls).toHaveLength(0);
  });

  it("puts sign-ins (API and website) behind the login limiter, hearts behind the fav limiter", async () => {
    const cases: [string, "LOGIN_LIMIT" | "FAV_LIMIT" | null][] = [
      ["/api/login.php", "LOGIN_LIMIT"],
      ["/web/login", "LOGIN_LIMIT"],
      ["/web/fav", "FAV_LIMIT"],
      ["/api/search.php", null],
    ];
    for (const [p, which] of cases) {
      const { calls, handle } = fakeUpstream();
      const login = limiter(false);
      const fav = limiter(false);
      const r = await handle(post(p, "username=a&password=b", { "Content-Type": "application/x-www-form-urlencoded" }), env({ ALL_LIMIT: limiter(true), LOGIN_LIMIT: login, FAV_LIMIT: fav }));
      if (which) {
        expect(r.status, p).toBe(429);
        expect(calls).toHaveLength(0);
      } else expect(r.status, p).not.toBe(429);
      expect(login.keys.length, p).toBe(which === "LOGIN_LIMIT" ? 1 : 0);
      expect(fav.keys.length, p).toBe(which === "FAV_LIMIT" ? 1 : 0);
    }
  });
});

describe("hardening (Gate 0 review round 1)", () => {
  const login = (username: string, ip = "203.0.113.9") => {
    const f = form({ username, password: "x" });
    return post("/api/login.php", f.body, { ...f.headers, "CF-Connecting-IP": ip });
  };

  it("keys IPv6 clients by their /64", () => {
    expect(clientKey("2001:db8:1:2:aaaa::1")).toBe("ip6:2001:db8:1:2");
    expect(clientKey("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("ip6:2001:db8:1:2");
    expect(clientKey("2001:db8::1")).toBe("ip6:2001:db8:0:0");
    expect(clientKey("198.51.100.7")).toBe("ip:198.51.100.7");
    expect(clientKey(null)).toBe("ip:unknown");
  });

  it("limits member sign-ins per username across clients, and all of them together; guests only per client", async () => {
    const login_ = limiter(true);
    const ceiling = limiter(true);
    const { handle } = fakeUpstream();
    await handle(login("Someone", "198.51.100.1"), env({ LOGIN_LIMIT: login_, SIGNIN_CEILING: ceiling }));
    await handle(login("someone", "198.51.100.2"), env({ LOGIN_LIMIT: login_, SIGNIN_CEILING: ceiling }));
    await handle(login("guest"), env({ LOGIN_LIMIT: login_, SIGNIN_CEILING: ceiling }));
    const users = login_.keys.filter((k) => k.startsWith("user:"));
    expect(users).toHaveLength(2);
    expect(users[0]).toBe(users[1]); // case folded, and the name itself never sent
    expect(users[0]).not.toContain("someone");
    expect(ceiling.keys).toEqual(["members", "members"]);
    expect(login_.keys.filter((k) => k.startsWith("ip:"))).toHaveLength(3);
  });

  it("429s a member sign-in when the username's limit is spent, though the client's isn't", async () => {
    const byUser: RateLimitLike = { keys: [], limit: async ({ key }) => ({ success: !key.startsWith("user:") }) };
    const { calls, handle } = fakeUpstream();
    expect((await handle(login("someone"), env({ LOGIN_LIMIT: byUser }))).status).toBe(429);
    expect((await handle(login("guest"), env({ LOGIN_LIMIT: byUser }))).status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("fails closed: no sign-in without the login limiter", async () => {
    const { calls, handle } = fakeUpstream();
    expect((await handle(login("guest"), env({ LOGIN_LIMIT: undefined }))).status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it("caps a chunked body with no Content-Length while reading it", async () => {
    const { calls, handle } = fakeUpstream();
    let pulled = 0;
    const body = new ReadableStream({
      pull(c) {
        pulled++;
        c.enqueue(new Uint8Array(4096));
        if (pulled > 100) c.close();
      },
    });
    const req = new Request(`${W}/api/search.php`, { method: "POST", body, headers: { Origin: APP, "Content-Type": "application/x-www-form-urlencoded" }, duplex: "half" } as RequestInit);
    expect((await handle(req, env())).status).toBe(413);
    expect(pulled).toBeLessThan(10);
    expect(calls).toHaveLength(0);
  });

  it("refuses a declared Content-Length over the cap without reading", async () => {
    const { calls, handle } = fakeUpstream();
    const r = await handle(post("/api/search.php", "x", { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": "999999" }), env());
    expect(r.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("a limiter that throws gives a clean 502 the app can read, not a crash", async () => {
    const { handle } = fakeUpstream();
    const broken = { limit: async () => { throw new Error("down"); } };
    const r = await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env({ ALL_LIMIT: broken }));
    expect(r.status).toBe(502);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
  });

  it("a config regex that doesn't compile matches nothing instead of crashing", async () => {
    const { handle } = fakeUpstream();
    const r = await handle(post("/api/search.php", "sid=x", { Origin: "http://10.0.0.1:3640", "Content-Type": "application/x-www-form-urlencoded" }), env({ LAN_ORIGIN_RE: "(unclosed" }));
    expect(r.status).toBe(403);
    expect((await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env({ LAN_ORIGIN_RE: "(unclosed" }))).status).toBe(200);
  });

  it("passes API replies through as inert (nosniff, sandboxed)", async () => {
    const { handle } = fakeUpstream(() => new Response("<script>x</script>", { headers: { "Content-Type": "text/html" } }));
    const r = await handle(post("/api/search.php", "sid=x", { "Content-Type": "application/x-www-form-urlencoded" }), env());
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Content-Security-Policy")).toMatch(/^sandbox/);
  });
});

type RateLimitLike = { keys: string[]; limit: (o: { key: string }) => Promise<{ success: boolean }> };
