import { readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { absorb, parseJar, serializeJar } from "../src/cookies";
import { formToken, robotCheck, signedIn, unwrapSecure } from "../src/web";
import { TOKEN, env, fakeUpstream, form, page, post, type Call } from "./helpers";

const PASSWORD = "hunter2-not-real";

/** A fake inkbunny.net website: login.php → login_process.php (302 + cookie) → a signed-in page. */
function site(opts: { robotAtForm?: boolean; robotAfter?: boolean; refuse?: boolean; favReply?: string; signedOut?: boolean; redirectTo?: string } = {}) {
  return (c: Call) => {
    const path = new URL(c.url).pathname;
    if (path === "/login.php") return new Response(page({ robot: opts.robotAtForm }), { headers: { "Set-Cookie": "PHPSESSID=pre; path=/" } });
    if (path === "/login_process.php") {
      if (opts.redirectTo) return new Response(null, { status: 302, headers: { Location: opts.redirectTo } });
      return new Response(null, { status: 302, headers: { Location: "/home.php", "Set-Cookie": "PHPSESSID=member; path=/; HttpOnly" } });
    }
    if (path === "/home.php" || path === "/s/1") return new Response(page({ signedIn: !opts.refuse, robot: opts.robotAfter }));
    if (path.startsWith("/s/")) return new Response(page({ signedIn: !opts.signedOut }), { headers: { "Set-Cookie": "PHPSESSID=rotated; path=/" } });
    if (path === "/submissionfav_process.php") return new Response(opts.favReply ?? '/*-secure- {"success":"yes"} */');
    return new Response("nope", { status: 404 });
  };
}

const login = (fields = { username: "someone", password: PASSWORD }) => {
  const f = form(fields);
  return post("/web/login", f.body, f.headers);
};
const fav = (fields: Record<string, string>) => {
  const f = form({ cookie: "PHPSESSID=member", submission_id: "123", action: "add", ...fields });
  return post("/web/fav", f.body, f.headers);
};

describe("/web/login", () => {
  it("reads the form token, posts the sign-in with the cookies, follows the on-host redirect, returns the session", async () => {
    const { calls, handle } = fakeUpstream(site());
    const r = await handle(login(), env());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ result: "ok", cookie: "PHPSESSID=member" });
    expect(r.headers.get("Set-Cookie")).toBeNull();
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/login.php", "/login_process.php", "/home.php"]);
    const sent = new URLSearchParams(calls[1].body);
    expect(sent.get("token")).toBe(TOKEN);
    expect(sent.get("username")).toBe("someone");
    expect(sent.get("password")).toBe(PASSWORD);
    expect(calls[1].headers.get("Cookie")).toBe("PHPSESSID=pre");
    expect(calls[2].init.method).toBe("GET");
    expect(calls[2].body).toBe("");
    expect(calls.every((c) => c.init.redirect === "manual")).toBe(true);
  });

  it("stops at a robot check on the form, before sending the password", async () => {
    const { calls, handle } = fakeUpstream(site({ robotAtForm: true }));
    expect(await (await handle(login(), env())).json()).toEqual({ result: "robot" });
    expect(calls).toHaveLength(1);
  });

  it("reports a robot check after sign-in, and a refusal otherwise", async () => {
    const robot = fakeUpstream(site({ refuse: true, robotAfter: true }));
    expect(await (await robot.handle(login(), env())).json()).toEqual({ result: "robot" });
    const refused = fakeUpstream(site({ refuse: true }));
    expect(await (await refused.handle(login(), env())).json()).toEqual({ result: "refused" });
  });

  it("refuses a redirect off inkbunny.net, without following it", async () => {
    const { calls, handle } = fakeUpstream(site({ redirectTo: "https://evil.example/steal" }));
    const r = await handle(login(), env());
    expect(r.status).toBe(502);
    expect(calls.some((c) => c.url.startsWith("https://evil.example"))).toBe(false);
  });

  it("says 'changed' when the page carries no form token", async () => {
    const { handle } = fakeUpstream(() => new Response("<html>new layout</html>"));
    expect(await (await handle(login(), env())).json()).toEqual({ result: "changed" });
  });

  it("refuses an empty or oversized username/password, and a non-form body", async () => {
    const { calls, handle } = fakeUpstream(site());
    expect((await handle(login({ username: "", password: "x" }), env())).status).toBe(400);
    expect((await handle(login({ username: "a", password: "" }), env())).status).toBe(400);
    expect((await handle(login({ username: "a".repeat(65), password: "x" }), env())).status).toBe(400);
    expect((await handle(post("/web/login", JSON.stringify({ username: "a", password: "b" }), { "Content-Type": "application/json" }), env())).status).toBe(415);
    expect(calls).toHaveLength(0);
  });
});

describe("/web/fav", () => {
  it("reads a fresh token from the submission page, then sends the star form", async () => {
    const { calls, handle } = fakeUpstream(site());
    const r = await handle(fav({}), env());
    expect(await r.json()).toEqual({ result: "ok", cookie: "PHPSESSID=rotated" });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/s/123", "/submissionfav_process.php"]);
    expect(calls[0].headers.get("Cookie")).toBe("PHPSESSID=member");
    const sent = Object.fromEntries(new URLSearchParams(calls[1].body));
    expect(sent).toEqual({ token: TOKEN, stars: "1", add: "true", remove: "", submission_id: "123" });
    expect(calls[1].headers.get("Cookie")).toBe("PHPSESSID=rotated");
  });

  it("sends remove for an unfav", async () => {
    const { calls, handle } = fakeUpstream(site());
    await handle(fav({ action: "remove" }), env());
    expect(Object.fromEntries(new URLSearchParams(calls[1].body))).toMatchObject({ stars: "", add: "", remove: "true" });
  });

  it("maps the replies: mod → friends-only, signed out, robot, anything else → refused", async () => {
    const cases: [Parameters<typeof site>[0], string][] = [
      [{ favReply: '/*-secure- {"success":"mod"} */' }, "friends-only"],
      [{ signedOut: true }, "signed-out"],
      [{ favReply: '<div class="g-recaptcha"></div>' }, "robot"],
      [{ favReply: '/*-secure- {"success":"no"} */' }, "refused"],
      [{ favReply: "garbage" }, "refused"],
    ];
    for (const [opts, want] of cases) {
      const { handle } = fakeUpstream(site(opts));
      expect((await (await handle(fav({}), env())).json()).result, want).toBe(want);
    }
  });

  it("takes digits-only submission ids, add/remove only, and a well-formed cookie jar", async () => {
    const { calls, handle } = fakeUpstream(site());
    const bad: Record<string, string>[] = [
      { submission_id: "12a" },
      { submission_id: "../login.php" },
      { submission_id: "0" },
      { submission_id: "12345678901" },
      { submission_id: "" },
      { action: "toggle" },
      { cookie: "" },
      { cookie: "a=b\r\nX-Injected: 1" },
      { cookie: "a=b;c=d" },
      { cookie: `a=${"x".repeat(2100)}` },
    ];
    for (const f of bad) {
      expect((await handle(fav(f), env())).status, JSON.stringify(f)).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
});

describe("helpers", () => {
  it("finds the form token only in a token input with 32+ hex chars", () => {
    expect(formToken(page())).toBe(TOKEN);
    expect(formToken(`<input name='token' value='${TOKEN.toUpperCase()}'>`)).toBe(TOKEN.toUpperCase());
    expect(formToken('<input name="token" value="short">')).toBe("");
    expect(formToken('<input name="other" value="0123456789abcdef0123456789abcdef">')).toBe("");
  });

  it("detects robot checks by their live markers", () => {
    for (const h of ['<div class="g-recaptcha">', 'data-sitekey="x"', "https://www.google.com/recaptcha/api.js", "hcaptcha", "cf-turnstile"]) expect(robotCheck(h), h).toBe(true);
    expect(robotCheck("<script>// no robot check needed</script>")).toBe(false);
    expect(signedIn(page({ signedIn: true }))).toBe(true);
    expect(signedIn(page())).toBe(false);
  });

  it("unwraps /*-secure- … */", () => {
    expect(unwrapSecure('/*-secure- {"success":"yes"} */')).toEqual({ success: "yes" });
    expect(unwrapSecure('  /*-secure-\n{"success":"mod"}\n*/  ')).toEqual({ success: "mod" });
    expect(unwrapSecure('{"success":"yes"}')).toEqual({ success: "yes" });
    expect(unwrapSecure("not json")).toBeNull();
  });

  it("keeps a cookie jar: set, replace, delete on expiry", () => {
    const jar = parseJar("a=1; b=2")!;
    absorb(jar, ["a=3; path=/", "b=deleted; expires=Thu, 01 Jan 1970 00:00:00 GMT", "c=4; Max-Age=0", "d=5; Max-Age=60"]);
    expect(serializeJar(jar)).toBe("a=3; d=5");
    expect(parseJar("a=1;b=2")).toBeNull();
    expect(parseJar("bad")).toBeNull();
  });
});

describe("nothing logged", () => {
  const spies: ReturnType<typeof vi.spyOn>[] = [];
  beforeEach(() => {
    for (const m of ["log", "info", "warn", "error", "debug"] as const) spies.push(vi.spyOn(console, m).mockImplementation(() => {}));
  });
  afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()));

  it("a full sign-in, a fav and a failure write nothing to the console", async () => {
    await fakeUpstream(site()).handle(login(), env());
    await fakeUpstream(site()).handle(fav({}), env());
    await fakeUpstream(() => {
      throw new Error(PASSWORD);
    }).handle(login(), env());
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it("the source has no console call, and the config turns Cloudflare's logs off", () => {
    const dir = new URL("../src/", import.meta.url);
    for (const f of readdirSync(dir)) expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/console\./);
    const config = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    expect(config).toMatch(/"observability":\s*\{\s*"enabled":\s*false\s*\}/);
  });

  it("never echoes the password in any reply", async () => {
    for (const s of [site(), site({ refuse: true }), site({ robotAtForm: true })]) {
      const r = await fakeUpstream(s).handle(login(), env());
      expect(await r.text()).not.toContain(PASSWORD);
    }
  });
});
