import { describe, expect, it } from "vitest";
import { Busy, inTime, patient } from "../src/env";
import { seal } from "../src/seal";
import { busyStatus } from "../src/web";
import { APP, TEST_KEY, W, env, fakeUpstream, form, page, post, type Call } from "./helpers";

/** Fixes from Gate 0 live fix, review round 3 (REVIEWS.md). */

const result = async (r: Response) => ((await r.json()) as { result: string }).result;
const path = (c: Call) => new URL(c.url).pathname;
const session = () => seal("PHPSESSID=member", TEST_KEY);
const heart = async () => {
  const f = form({ session: await session(), submission_id: "5", action: "add" });
  return post("/web/fav", f.body, f.headers);
};
const signOut = async () => {
  const f = form({ session: await session() });
  return post("/web/logout", f.body, f.headers);
};
const webLogin = () => {
  const f = form({ username: "someone", password: "x" });
  return post("/web/login", f.body, f.headers);
};
const signedInSite = (fav: () => Response) => (c: Call) => (path(c).startsWith("/s/") ? new Response(page({ signedIn: true })) : fav());

describe("a page that stays empty is busy, never 'changed'", () => {
  it("the sign-in form, the heart's page and the sign-out's page", async () => {
    const empty = () => new Response("");
    expect(await result(await fakeUpstream(empty).handle(webLogin(), env()))).toBe("busy");
    expect(await result(await fakeUpstream(empty).handle(await heart(), env()))).toBe("busy");
    expect(await result(await fakeUpstream(empty).handle(await signOut(), env()))).toBe("busy");
  });
});

describe("the heart says refused only for Inkbunny's own no", () => {
  it("a 5xx, 504 or 408 answer to the post is busy", async () => {
    for (const status of [500, 504, 408]) {
      const { handle } = fakeUpstream(signedInSite(() => new Response("oops", { status })));
      expect(await result(await handle(await heart(), env())), String(status)).toBe("busy");
    }
  });

  it("a 4xx page that isn't a robot check is changed", async () => {
    const { handle } = fakeUpstream(signedInSite(() => new Response("<html>forbidden</html>", { status: 403 })));
    expect(await result(await handle(await heart(), env()))).toBe("changed");
  });

  it("a no on a page that only looked signed in (someone's sign-out link in a description) is signed-out once /s/1 says so", async () => {
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/s/1") return new Response(page());
      if (path(c).startsWith("/s/")) return new Response(page({ signedIn: true }));
      return new Response('/*-secure- {"success":"no"} */');
    });
    expect(await result(await handle(await heart(), env()))).toBe("signed-out");
    expect(calls.map(path)).toEqual(["/s/5", "/submissionfav_process.php", "/s/1"]);
  });
});

describe("the sign-in says refused only when Inkbunny plainly answered", () => {
  it("a 4xx answer to the password post, then signed out, is changed, not a wrong password", async () => {
    const { handle } = fakeUpstream((c) => (path(c) === "/login_process.php" ? new Response("<html>no</html>", { status: 403 }) : new Response(page())));
    expect(await result(await handle(webLogin(), env()))).toBe("changed");
  });

  it("a 5xx answer to the password post is busy", async () => {
    const { handle } = fakeUpstream((c) => (path(c) === "/login_process.php" ? new Response("", { status: 504 }) : new Response(page())));
    expect(await result(await handle(webLogin(), env()))).toBe("busy");
  });

  it("busyStatus: any 5xx, 408 and 429; not a 4xx", () => {
    for (const s of [408, 429, 500, 502, 504, 520, 599]) expect(busyStatus(s), String(s)).toBe(true);
    for (const s of [200, 400, 403, 404]) expect(busyStatus(s), String(s)).toBe(false);
  });
});

describe("what has been posted is finished, not lost", () => {
  it("a limit spent after the password post still lets the sign-in finish", async () => {
    let n = 0;
    const tight = { limit: async () => ({ success: ++n <= 2 }) }; // the request and the password post only
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/login.php") return new Response(page());
      if (path(c) === "/login_process.php") return new Response("", { headers: { "Set-Cookie": "PHPSESSID=member; path=/" } });
      return new Response(page({ signedIn: true }));
    });
    const r = await handle(webLogin(), env({ ALL_LIMIT: tight }));
    expect(await result(r)).toBe("ok");
    expect(calls.map(path)).toEqual(["/login.php", "/login_process.php", "/s/1"]);
    expect(n).toBe(3); // the request, the post, and /s/1: charged though spent
  });

  it("the sign-out link is not repeated on an empty answer: busy", async () => {
    const { calls, handle } = fakeUpstream((c) => (path(c) === "/logout_process.php" ? new Response("") : new Response(page({ signedIn: true }))));
    expect(await result(await handle(await signOut(), env()))).toBe("busy");
    expect(calls.filter((c) => path(c) === "/logout_process.php")).toHaveLength(1);
  });

  it("a post's redirect hop is not repeated on an empty answer", async () => {
    const { calls, handle } = fakeUpstream((c) => {
      if (path(c) === "/login.php") return new Response(page());
      if (path(c) === "/login_process.php") return new Response(null, { status: 303, headers: { Location: "/home.php" } });
      if (path(c) === "/home.php") return new Response("");
      return new Response(page());
    });
    expect(await result(await handle(webLogin(), env()))).toBe("busy");
    expect(calls.filter((c) => path(c) === "/home.php")).toHaveLength(1);
  });
});

describe("time limits", () => {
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
    const err = await stuck("https://inkbunny.net/", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Busy);
    expect(aborted).toBe(true);
  });

  it("a timely answer passes through patient untouched; inTime gives up on a slow promise", async () => {
    const fine = patient(async () => new Response("x"), 20);
    expect(await (await fine("https://inkbunny.net/", {})).text()).toBe("x");
    expect(await inTime(Promise.resolve(1), 20)).toBe(1);
    expect(await inTime(new Promise(() => undefined), 20).catch((e: unknown) => e)).toBeInstanceOf(Busy);
  });
});

describe("pictures", () => {
  it("follows a storage redirect to a %-escaped file name", async () => {
    const { calls, handle } = fakeUpstream((c) =>
      new URL(c.url).hostname === "sf.ib.metapix.net"
        ? new Response(null, { status: 302, headers: { Location: "https://tx1.ib.metapix.net/files/full/1/my%20pic.png" } })
        : new Response("x", { headers: { "Content-Type": "image/png" } }),
    );
    expect((await handle(new Request(`${W}/img/files/full/1/my%20pic.png`, { headers: { Origin: APP } }), env())).status).toBe(200);
    expect(calls).toHaveLength(2);
  });
});
