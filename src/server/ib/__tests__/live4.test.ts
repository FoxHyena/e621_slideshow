import { describe, expect, it } from "vitest";
import { seal } from "../seal";
import { loggedInMarker, signedIn, signedOutPage } from "../web";
import { TEST_KEY, TOKEN, env, fakeUpstream, form, post, type Call } from "./helpers";

/**
 * Inkbunny's real page shape (live 2026-11-30, TESTING O2): the header's `general-loggedin` input says
 * yes or no, and the signed-in Logout is `href="#"` with a script that posts the token. The older
 * fixtures (`page()`) keep the href shape; these use today's.
 */
const real = (o: { in: boolean; extra?: string }) =>
  `<html><head><input type='hidden' id='general-loggedin' value='${o.in ? "yes" : "no"}'></head><body>` +
  `<form method="post"><input type="hidden" name="token" value="${TOKEN}" /></form>` +
  (o.in ? `<a href="#">Logout</a>` : `<a href="login.php">Login</a>`) +
  `${o.extra ?? ""}</body></html>`;
const path = (c: Call) => new URL(c.url).pathname;
const result = async (r: Response) => ((await r.json()) as { result: string }).result;
const pg = (text: string, status = 200) => ({ status, text, challenge: false, empty: false, retried: false });

describe("Inkbunny's own signed-in marker", () => {
  it("reads yes and no, and only from an input tag", () => {
    expect(loggedInMarker(real({ in: true }))).toBe("yes");
    expect(loggedInMarker(real({ in: false }))).toBe("no");
    expect(loggedInMarker("<p>id='general-loggedin' value='yes'</p>")).toBeNull();
    expect(loggedInMarker(`<input value="yes" id="general-loggedin">`)).toBe("yes");
  });

  it("the marker decides over a sign-out link in someone's text", () => {
    expect(signedIn(real({ in: true }))).toBe(true);
    expect(signedIn(real({ in: false, extra: '<a href="logout_process.php">x</a>' }))).toBe(false);
    expect(signedOutPage(pg(real({ in: false })))).toBe(true);
    expect(signedOutPage(pg(real({ in: true, extra: '<a href="login.php">x</a>' })))).toBe(false);
    expect(signedOutPage(pg(real({ in: false }), 500))).toBe(false);
  });
});

describe("the website sign-in and sign-out on today's pages", () => {
  it("signs in: ok", async () => {
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/login.php") return new Response(real({ in: false }));
      return new Response(real({ in: true }), { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
    });
    const f = form({ username: "someone", password: "x" });
    expect(await result(await handle(post("/web/login", f.body, f.headers), env()))).toBe("ok");
    expect(calls.map(path)).toEqual(["/login.php", "/login_process.php"]);
  });

  it("a wrong password is refused", async () => {
    const { handle } = fakeUpstream(() => new Response(real({ in: false })));
    const f = form({ username: "someone", password: "x" });
    expect(await result(await handle(post("/web/login", f.body, f.headers), env()))).toBe("refused");
  });

  it("signs out by posting the page's token, once", async () => {
    let out = false;
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/logout_process.php") {
        out = true;
        return new Response(real({ in: false }));
      }
      return new Response(real({ in: !out }));
    });
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    expect(await result(await handle(post("/web/logout", f.body, f.headers), env()))).toBe("ok");
    const sent = calls.filter((c) => path(c) === "/logout_process.php");
    expect(sent).toHaveLength(1);
    expect(sent[0].init.method).toBe("POST");
    expect(new URLSearchParams(sent[0].body).get("token")).toBe(TOKEN);
  });

  it("a sign-out that leaves the page signed in is 'changed'", async () => {
    const { handle } = fakeUpstream(() => new Response(real({ in: true })));
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    expect(await result(await handle(post("/web/logout", f.body, f.headers), env()))).toBe("changed");
  });

  it("a sign-out answered by a page of another shape is 'changed', not 'ok'", async () => {
    const { handle } = fakeUpstream((c) =>
      path(c) === "/logout_process.php" ? new Response("<html>maintenance</html>") : new Response(real({ in: true })),
    );
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY) });
    expect(await result(await handle(post("/web/logout", f.body, f.headers), env()))).toBe("changed");
  });

  it("the heart works on a signed-in page", async () => {
    const { handle } = fakeUpstream((c) =>
      path(c).startsWith("/s/") ? new Response(real({ in: true })) : new Response('/*-secure- {"success":"yes"} */'),
    );
    const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), submission_id: "5", action: "add" });
    expect(await result(await handle(post("/web/fav", f.body, f.headers), env()))).toBe("ok");
  });
});
