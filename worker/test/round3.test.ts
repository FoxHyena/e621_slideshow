import { describe, expect, it } from "vitest";
import { foldName } from "../src/index";
import { clientKey } from "../src/origins";
import { seal, unseal } from "../src/seal";
import { robotCheck, signedIn } from "../src/web";
import { TEST_KEY, TOKEN, env, fakeUpstream, form, limiter, page, post, type Call } from "./helpers";

/** Fixes from Gate 0 review round 3 (REVIEWS.md). */

/** Cloudflare's managed challenge, the way it looks: no widget markup, an inline script, 403. */
const CF_CHALLENGE = `<html><head><title>Just a moment...</title></head><body><script>(function(){window._cf_chl_opt={cvId:'3'};var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=x';document.getElementsByTagName('head')[0].appendChild(a);}());</script></body></html>`;

const webPost = async (p: string, fields: Record<string, string> = {}) => {
  const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), ...fields });
  return post(p, f.body, f.headers);
};
const result = async (r: Response) => ((await r.json()) as { result: string }).result;

describe("Cloudflare challenges read as robot, not signed-out (#1)", () => {
  it("detects the managed challenge by its inline markers, but not the background beacon", () => {
    expect(robotCheck(CF_CHALLENGE)).toBe(true);
    expect(robotCheck('<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>')).toBe(false);
  });

  it("a heart, a sign-in and a sign-out that meet a challenge page say robot", async () => {
    const challenge = () => new Response(CF_CHALLENGE, { status: 403 });
    const { handle } = fakeUpstream(challenge);
    expect(await result(await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }), env()))).toBe("robot");
    expect(await result(await handle(await webPost("/web/logout"), env()))).toBe("robot");
    const f = form({ username: "someone", password: "x" });
    expect(await result(await handle(post("/web/login", f.body, f.headers), env()))).toBe("robot");
  });

  it("honours the cf-mitigated: challenge header even on a bare page", async () => {
    const { handle } = fakeUpstream(() => new Response("<html></html>", { status: 403, headers: { "cf-mitigated": "challenge" } }));
    expect(await result(await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }), env()))).toBe("robot");
  });
});

describe("signed-out and sign-out only on a plain Inkbunny page (#2)", () => {
  for (const [what, res] of [
    ["a 404", new Response("<html>not found</html>", { status: 404 })],
    ["a 200 with neither link", new Response("<html>maintenance</html>")],
  ] as const) {
    it(`${what} is 'changed', never 'ok' for a sign-out or 'signed-out' for a heart`, async () => {
      const { handle } = fakeUpstream(() => res.clone());
      expect(await result(await handle(await webPost("/web/logout"), env()))).toBe("changed");
      expect(await result(await handle(await webPost("/web/fav", { submission_id: "5", action: "add" }), env()))).toBe("changed");
    });
  }

  it("a sign-out link that lands on an error page is 'changed' (a 4xx) or 'busy' (a 5xx: round 3 of the live fix)", async () => {
    for (const [status, want] of [
      [404, "changed"],
      [500, "busy"],
    ] as const) {
      const { handle } = fakeUpstream((c: Call) =>
        new URL(c.url).pathname === "/logout_process.php" ? new Response("<html>oops</html>", { status }) : new Response(page({ signedIn: true })),
      );
      expect(await result(await handle(await webPost("/web/logout"), env())), String(status)).toBe(want);
    }
  });

  it("signed in means a sign-out link, not the words in someone's description", () => {
    expect(signedIn("<p>visit logout_process.php for fun</p>")).toBe(false);
    expect(signedIn(`<a href="logout_process.php?token=${TOKEN}">Logout</a>`)).toBe(true);
  });
});

describe("client keys and name keys (#3, #6)", () => {
  it("folds every spelling of an IPv4-mapped address to that IPv4 client", () => {
    for (const ip of ["::ffff:192.0.2.161", "::ffff:c000:2a1", "0:0:0:0:0:ffff:c000:02a1", "::FFFF:C000:2A1"]) expect(clientKey(ip), ip).toBe("ip:192.0.2.161");
    expect(clientKey("2001:db8::ffff:c000:2a1")).toBe("ip6:2001:db8:0:0");
  });

  it("keys a username by a skeleton: accents, invisible characters, dotless i and punctuation don't make a new name", () => {
    const k = foldName("victim");
    for (const u of ["Víctim", "vic­tim", "vic​tim", "VİCTİM", "vıctım", "ｖｉｃｔｉｍ", " victim ", "vic_tim"]) expect(foldName(u), u).toBe(k);
    expect(foldName("victim2")).not.toBe(k);
  });

  it("the per-name limiter sees one key for all those spellings", async () => {
    const login = limiter(true);
    const { handle } = fakeUpstream();
    for (const u of ["victim", "Víctim", "vic­tim"]) {
      const f = form({ username: u, password: "x" });
      await handle(post("/api/login.php", f.body, f.headers), env({ LOGIN_LIMIT: login }));
    }
    expect(new Set(login.keys.filter((k) => k.startsWith("user:"))).size).toBe(1);
  });
});

describe("smaller items", () => {
  it("the website sign-in refuses the guest (a heart needs a member)", async () => {
    const { calls, handle } = fakeUpstream();
    for (const u of ["guest", "Guest", "ｇuest"]) {
      const f = form({ username: u, password: "x" });
      expect((await handle(post("/web/login", f.body, f.headers), env())).status, u).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it("a blob is bound to its use: the same key without the session's tag can't open it", async () => {
    const raw = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(TEST_KEY), (c) => c.charCodeAt(0)), "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: raw }, key, new TextEncoder().encode(JSON.stringify({ j: "a=1", t: Date.now() }))));
    const blob = btoa(String.fromCharCode(...raw, ...ct)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    expect(await unseal(blob, TEST_KEY)).toBeNull();
  });
});
