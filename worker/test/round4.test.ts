import { describe, expect, it } from "vitest";
import { foldName } from "../src/index";
import { seal } from "../src/seal";
import { robotCheck } from "../src/web";
import { TEST_KEY, env, fakeUpstream, form, limiter, page, post, type Call } from "./helpers";

/** Fixes from Gate 0 review round 4 (REVIEWS.md). */

const apiLogin = (username: string) => {
  const f = form({ username, password: "x" });
  return post("/api/login.php", f.body, f.headers);
};

describe("only the exact guest skips the member limits (#2)", () => {
  it("guest_, _guest, Gue_st and g.u.e.s.t are members: per-name limit and the ceiling apply", async () => {
    for (const u of ["guest_", "_guest", "Gue_st", "g.u.e.s.t"]) {
      const login = limiter(true);
      const ceiling = limiter(true);
      const { handle } = fakeUpstream();
      await handle(apiLogin(u), env({ LOGIN_LIMIT: login, SIGNIN_CEILING: ceiling }));
      expect(login.keys.some((k) => k.startsWith("user:")), u).toBe(true);
      expect(ceiling.keys, u).toEqual(["members"]);
    }
  });

  it("the guest itself, in any case or width, stays per client only", async () => {
    for (const u of ["guest", " Guest ", "ＧＵＥＳＴ"]) {
      const login = limiter(true);
      const ceiling = limiter(true);
      const { handle } = fakeUpstream();
      await handle(apiLogin(u), env({ LOGIN_LIMIT: login, SIGNIN_CEILING: ceiling }));
      expect(login.keys.every((k) => k.startsWith("ip:")), u).toBe(true);
      expect(ceiling.keys, u).toHaveLength(0);
    }
  });

  it("a member named like the guest can still sign in on the website", async () => {
    const { calls, handle } = fakeUpstream(() => new Response(page()));
    const f = form({ username: "Gue_st", password: "x" });
    expect((await handle(post("/web/login", f.body, f.headers), env())).status).toBe(200);
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe("the name skeleton (attacker #1, nit)", () => {
  it("spells out letters NFKD keeps whole, and every script's digits as ASCII", () => {
    expect(foldName("Straße")).toBe(foldName("strasse"));
    expect(foldName("Ølaf")).toBe(foldName("olaf"));
    expect(foldName("Łukasz")).toBe(foldName("lukasz"));
    for (const d of ["user٣", "user۳", "user३", "user３", "user𝟑"]) expect(foldName(d), d).toBe("user3");
    expect(foldName("user0")).toBe("user0");
    expect(foldName("user9")).toBe("user9");
  });

  it("a name with no letters or digits keys on itself, not on one shared empty bucket", () => {
    expect(foldName("___")).not.toBe(foldName("..."));
    expect(foldName("___")).not.toBe("");
  });
});

describe("Cloudflare's background beacon is not a robot check (#3)", () => {
  it("ignores the jsd beacon in all its forms, still sees the challenge itself", () => {
    for (const h of [
      '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>',
      '<script>a.src="/cdn-cgi/challenge-platform/h/b/scripts/jsd/abc123/main.js"</script>',
      '<script>a.src="/cdn-cgi/challenge-platform/h/g/jsd/oneshot/abc"</script>',
    ])
      expect(robotCheck(h), h).toBe(false);
    expect(robotCheck("<script>a.src='/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=x'</script>")).toBe(true);
    expect(robotCheck("<script>window._cf_chl_opt={}</script>")).toBe(true);
  });

  it("a sign-in page carrying the beacon still signs in", async () => {
    const beacon = '<script>a.src="/cdn-cgi/challenge-platform/h/b/scripts/jsd/abc/main.js"</script>';
    const { handle } = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path === "/login.php") return new Response(`${page()}${beacon}`);
      return new Response(`${page({ signedIn: true })}${beacon}`, { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
    });
    const f = form({ username: "someone", password: "x" });
    expect(((await (await handle(post("/web/login", f.body, f.headers), env())).json()) as { result: string }).result).toBe("ok");
  });
});

describe("an oversize rotated jar at a heart (#4)", () => {
  it("keeps the heart's own result, sends no session, and ends that session on Inkbunny", async () => {
    const { calls, handle } = fakeUpstream((c: Call) => {
      const path = new URL(c.url).pathname;
      if (path === "/s/1") return new Response('<a href="logout_process.php?token=1">Logout</a>');
      if (path === "/logout_process.php") return new Response(page());
      if (path.startsWith("/s/")) return new Response(page({ signedIn: true }), { headers: { "Set-Cookie": `PHPSESSID=${"a".repeat(2100)}; path=/` } });
      return new Response('/*-secure- {"success":"yes"} */');
    });
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    expect(await (await handle(post("/web/fav", f.body, f.headers), env())).json()).toEqual({ result: "ok" });
    expect(calls.map((c) => new URL(c.url).pathname)).toContain("/logout_process.php");
  });
});
