import { describe, expect, it } from "vitest";
import { clientKey } from "../src/origins";
import { seal, unseal } from "../src/seal";
import { logoutLink } from "../src/web";
import { APP, TEST_KEY, TOKEN, W, env, fakeUpstream, form, limiter, page, post, type Call } from "./helpers";

/** Fixes from Gate 0 review round 2 (REVIEWS.md). */

const urlencoded = { "Content-Type": "application/x-www-form-urlencoded" };
const apiLogin = (body: BodyInit, headers: Record<string, string> = urlencoded) => post("/api/login.php", body, headers);

describe("sign-in fields can't be smuggled past the per-username limit (#1)", () => {
  it("refuses a duplicate, a space-prefixed or an extra field with 400, before any limiter or upstream call", async () => {
    for (const body of [
      "username=guest&username=victim&password=x",
      "username=victim&password=x&password=y",
      "username=guest&password=x&%20username=victim",
      "username=victim&password=x&output_mode=json",
      "password=x",
    ]) {
      const login = limiter(true);
      const { calls, handle } = fakeUpstream();
      const r = await handle(apiLogin(body), env({ LOGIN_LIMIT: login }));
      expect(r.status, body).toBe(400);
      expect(login.keys, body).toHaveLength(0);
      expect(calls, body).toHaveLength(0);
    }
  });

  it("refuses a duplicate username in a multipart body too", async () => {
    const f = new FormData();
    f.append("username", "guest");
    f.append("username", "victim");
    f.append("password", "x");
    const { calls, handle } = fakeUpstream();
    const r = await handle(new Request(`${W}/api/login.php`, { method: "POST", body: f, headers: { Origin: APP } }), env());
    expect(r.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("sends Inkbunny exactly the keyed fields: rebuilt, urlencoded, the username trimmed", async () => {
    const f = new FormData();
    f.append("username", "  someone ");
    f.append("password", "x y&z");
    const { calls, handle } = fakeUpstream();
    const r = await handle(new Request(`${W}/api/login.php`, { method: "POST", body: f, headers: { Origin: APP } }), env());
    expect(r.status).toBe(200);
    expect(calls[0].headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(calls[0].body))).toEqual({ username: "someone", password: "x y&z" });
  });

  it("keys a name by its folded form: spaces, case and compatibility forms are one member", async () => {
    const login = limiter(true);
    const { handle } = fakeUpstream();
    for (const u of ["someone", " SomeOne", "ｓｏｍｅｏｎｅ"]) await handle(apiLogin(form({ username: u, password: "x" }).body), env({ LOGIN_LIMIT: login }));
    const users = login.keys.filter((k) => k.startsWith("user:"));
    expect(users).toHaveLength(3);
    expect(new Set(users).size).toBe(1);
  });

  it("refuses a username with a control character", async () => {
    const { calls, handle } = fakeUpstream();
    expect((await handle(apiLogin(form({ username: "some\u0000one", password: "x" }).body), env())).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("still lets the guest sign in with an empty password, limited per client only", async () => {
    const login = limiter(true);
    const ceiling = limiter(true);
    const { calls, handle } = fakeUpstream();
    const r = await handle(apiLogin(form({ username: "guest", password: "" }).body), env({ LOGIN_LIMIT: login, SIGNIN_CEILING: ceiling }));
    expect(r.status).toBe(200);
    expect(calls[0].body).toBe("username=guest&password=");
    expect(login.keys.every((k) => k.startsWith("ip:"))).toBe(true);
    expect(ceiling.keys).toHaveLength(0);
  });
});

describe("fail closed (#2, #7)", () => {
  it("a malformed JAR_KEY answers 503 on every website route before anything goes upstream", async () => {
    for (const key of ["not base64!", btoa("short"), btoa("k".repeat(33))]) {
      for (const p of ["/web/login", "/web/fav", "/web/logout"]) {
        const { calls, handle } = fakeUpstream();
        const f = form({ username: "someone", password: "x", session: "x", submission_id: "1", action: "add" });
        const r = await handle(post(p, f.body, f.headers), env({ JAR_KEY: key }));
        expect(r.status, `${p} ${key}`).toBe(503);
        expect(calls).toHaveLength(0);
      }
    }
  });

  it("no sign-in without the members' ceiling", async () => {
    const { calls, handle } = fakeUpstream();
    expect((await handle(apiLogin(form({ username: "guest", password: "" }).body), env({ SIGNIN_CEILING: undefined }))).status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

/** A signed-in site whose pages carry an embedded challenge script anyway (a CDN default). */
const challengeScript = '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>';
function site(opts: { bigCookie?: boolean; logoutHref?: string; stillSignedIn?: boolean; signedOut?: boolean } = {}) {
  return (c: Call) => {
    const path = new URL(c.url).pathname;
    const cookie = opts.bigCookie ? `PHPSESSID=${"a".repeat(2100)}; path=/` : "PHPSESSID=member; path=/";
    if (path === "/login.php") return new Response(page());
    if (path === "/login_process.php") return new Response(`${page({ signedIn: true })}${challengeScript}`, { headers: { "Set-Cookie": cookie } });
    if (path === "/s/1" && opts.logoutHref !== undefined)
      return new Response(opts.signedOut ? page() : `<a href="${opts.logoutHref}">Logout</a>${page({ signedIn: true })}`);
    if (path === "/logout_process.php") return new Response(page({ signedIn: !!opts.stillSignedIn }));
    if (path.startsWith("/s/")) return new Response(`${page({ signedIn: true })}${challengeScript}`, { headers: { "Set-Cookie": opts.bigCookie ? cookie : "PHPSESSID=rotated; path=/" } });
    if (path === "/submissionfav_process.php") return new Response('/*-secure- {"success":"yes"} */');
    return new Response("nope", { status: 404 });
  };
}
const webPost = async (p: string, fields: Record<string, string>, t?: number) => {
  const f = form({ session: await seal("PHPSESSID=member", TEST_KEY, t), ...fields });
  return post(p, f.body, f.headers);
};

describe("robot checks only where they block us (#4)", () => {
  it("a signed-in page with a form token is not a robot check, whatever scripts it embeds", async () => {
    const { handle } = fakeUpstream(site());
    const f = form({ username: "someone", password: "x" });
    expect(((await (await handle(post("/web/login", f.body, f.headers), env())).json()) as { result: string }).result).toBe("ok");
    expect(((await (await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }), env())).json()) as { result: string }).result).toBe("ok");
  });
});

describe("cookie jars the Worker can't take back (#3)", () => {
  it("a sign-in whose jar is over the cap says 'changed' and ends that session instead of sealing it", async () => {
    const { calls, handle } = fakeUpstream(site({ bigCookie: true, logoutHref: "logout_process.php?token=1" }));
    const f = form({ username: "someone", password: "x" });
    expect(await (await handle(post("/web/login", f.body, f.headers), env())).json()).toEqual({ result: "changed" });
    expect(calls.map((c) => new URL(c.url).pathname)).toContain("/logout_process.php");
  });

  it("a heart whose rotated jar is over the cap ends that session, keeping its own result (rounds 3, 4)", async () => {
    const { calls, handle } = fakeUpstream(site({ bigCookie: true, logoutHref: "logout_process.php?token=1" }));
    expect(await (await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }), env())).json()).toEqual({ result: "ok" });
    expect(calls.map((c) => new URL(c.url).pathname)).toContain("/logout_process.php");
  });
});

describe("sessions (attacker #4)", () => {
  it("a reseal keeps the session's first time, so hearting never extends a blob's life", async () => {
    const first = Date.now() - 3_600_000;
    const { handle } = fakeUpstream(site());
    const j = (await (await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }, first), env())).json()) as { session: string };
    expect(await unseal(j.session, TEST_KEY)).toEqual({ jar: "PHPSESSID=rotated", t: first });
  });

  it("/web/logout follows the page's own sign-out link with the session's cookies", async () => {
    const { calls, handle } = fakeUpstream(site({ logoutHref: `logout_process.php?token=${TOKEN}&amp;x=1` }));
    expect(await (await handle(await webPost("/web/logout", {}), env())).json()).toEqual({ result: "ok" });
    expect(calls.map((c) => `${new URL(c.url).pathname}${new URL(c.url).search}`)).toEqual(["/s/1", `/logout_process.php?token=${TOKEN}&x=1`]);
    expect(calls[1].init.method).toBe("GET");
    expect(calls[1].headers.get("Cookie")).toBe("PHPSESSID=member");
  });

  it("/web/logout: already signed out is ok; a link that doesn't sign out, or none, is 'changed'; a bad session is signed-out", async () => {
    const out = fakeUpstream(site({ logoutHref: "", signedOut: true }));
    expect(await (await out.handle(await webPost("/web/logout", {}), env())).json()).toEqual({ result: "ok" });
    expect(out.calls).toHaveLength(1);
    const stuck = fakeUpstream(site({ logoutHref: "logout_process.php?token=1", stillSignedIn: true }));
    expect(await (await stuck.handle(await webPost("/web/logout", {}), env())).json()).toEqual({ result: "changed" });
    const bad = fakeUpstream(site({ logoutHref: "x" }));
    const f = form({ session: "nope" });
    expect(await (await bad.handle(post("/web/logout", f.body, f.headers), env())).json()).toEqual({ result: "signed-out" });
    expect(bad.calls).toHaveLength(0);
  });

  it("only follows a sign-out link on inkbunny.net's own logout_process.php", () => {
    expect(logoutLink('<a href="logout_process.php?token=ab">')).toBe("/logout_process.php?token=ab");
    expect(logoutLink('<a href="https://inkbunny.net/logout_process.php">')).toBe("/logout_process.php");
    expect(logoutLink('<a href="https://evil.example/logout_process.php">')).toBeNull();
    expect(logoutLink('<a href="//evil.example/logout_process.php">')).toBeNull();
    expect(logoutLink('<a href="/x/logout_process.php.evil">')).toBeNull();
    expect(logoutLink("<p>no link</p>")).toBeNull();
  });
});

describe("smaller items (#6, #8)", () => {
  it("keys an IPv4-mapped IPv6 client as that IPv4 client", () => {
    expect(clientKey("::ffff:1.2.3.4")).toBe("ip:1.2.3.4");
    expect(clientKey("::FFFF:5.6.7.8")).toBe("ip:5.6.7.8");
  });

  it("forwards If-Range on pictures", async () => {
    const { calls, handle } = fakeUpstream(() => new Response("x"));
    await handle(new Request(`${W}/img/files/full/1/1_a.png`, { headers: { Origin: APP, Range: "bytes=0-1", "If-Range": '"e1"' } }), env());
    expect(calls[0].headers.get("If-Range")).toBe('"e1"');
  });

  it("HEAD answers with a null body even when upstream sends one", async () => {
    const { handle } = fakeUpstream(() => new Response("body", { headers: { "Content-Length": "4" } }));
    const r = await handle(new Request(`${W}/img/files/full/1/1_a.png`, { method: "HEAD", headers: { Origin: APP } }), env());
    expect(r.status).toBe(200);
    expect(r.body).toBeNull();
    expect(r.headers.get("Content-Length")).toBe("4");
  });
});
