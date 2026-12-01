import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IbError } from "@/lib/ib/client";
import { webLogin, webLogout } from "@/lib/ib/web";

/** The website half of the sign-in: the app's own /ib/web routes (S2a: OD.3, OW.5's app side, ENGINEERING §7). */
let calls: { url: string; init: RequestInit }[];
let reply: () => Response | Promise<Response>;
const j = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  calls = [];
  reply = () => j({ result: "ok", session: "sealed_blob-1" });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(reply());
  });
});
afterEach(() => vi.unstubAllGlobals());

const kind = async (p: Promise<unknown>) => (await p.catch((e: unknown) => e)) as IbError;

describe("webLogin", () => {
  it("POSTs the name and password in the body of the app's own route, nowhere else (OD.3)", async () => {
    expect(await webLogin("some_one", "pw")).toEqual({ result: "ok", session: "sealed_blob-1" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/ib/web/login");
    expect(calls[0].init.method).toBe("POST");
    expect(Object.fromEntries(new URLSearchParams(calls[0].init.body as URLSearchParams))).toEqual({ username: "some_one", password: "pw" });
    expect(calls[0].init.credentials).toBe("same-origin");
    expect(calls[0].url).not.toMatch(/pw|some_one/);
  });

  for (const cause of ["robot", "refused", "changed"] as const)
    it(`${cause} is the website's answer: signed in for reading`, async () => {
      reply = () => j({ result: cause });
      expect(await webLogin("a", "b")).toEqual({ result: cause });
    });

  it("a server that can't keep a website session says off: Reading only, not a failure", async () => {
    reply = () => j({ result: "off" }, 503);
    expect(await webLogin("a", "b")).toEqual({ result: "off" });
  });

  it("busy (the server's, or in the website's own 200), and its 429 or 503, throw 'busy': nothing is known of the website", async () => {
    for (const r of [() => j({ result: "busy" }), () => j({ result: "busy" }, 429), () => j({}, 503), () => j({}, 429)]) {
      reply = r;
      expect((await kind(webLogin("a", "b"))).kind).toBe("busy");
    }
  });

  it("an upstream failure, an odd status, an HTML page and a network error are 'unreachable'", async () => {
    for (const r of [() => j({ result: "upstream" }, 502), () => new Response("<html>", { status: 200 }), () => j({}, 500), () => j({ result: "unknown" })]) {
      reply = r;
      expect((await kind(webLogin("a", "b"))).kind).toBe("unreachable");
    }
    reply = () => Promise.reject(new TypeError("offline"));
    const e = await kind(webLogin("a", "b"));
    expect(e.kind).toBe("unreachable");
    expect(e.message).not.toMatch(/offline/);
  });

  it("a refused form is a bug here, not Inkbunny's", async () => {
    reply = () => j({ result: "bad-request" }, 400);
    expect((await kind(webLogin("a", "b"))).kind).toBe("bug");
  });

  it("a session that isn't the sealed shape is no session ('changed'): the blob goes into storage, so only its alphabet does", async () => {
    for (const session of ["", "has space", "<script>", "x".repeat(4097), 5, null]) {
      reply = () => j({ result: "ok", session });
      expect(await webLogin("a", "b")).toEqual({ result: "changed" });
    }
  });

  it("the caller's abort is an AbortError", async () => {
    const ac = new AbortController();
    reply = () => new Promise(() => {});
    vi.stubGlobal("fetch", (_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("x", "AbortError")))));
    const p = kind(webLogin("a", "b", ac.signal));
    ac.abort();
    expect(((await p) as unknown as DOMException).name).toBe("AbortError");
  });
});

describe("webLogout", () => {
  it("sends only the session, and reports what the server said", async () => {
    reply = () => j({ result: "signed-out" });
    expect(await webLogout("blob_1")).toBe("signed-out");
    expect(calls[0].url).toBe("/ib/web/logout");
    expect(Object.fromEntries(new URLSearchParams(calls[0].init.body as URLSearchParams))).toEqual({ session: "blob_1" });
  });

  it("never throws: the sign-out forgets the session whatever this says", async () => {
    reply = () => Promise.reject(new TypeError("offline"));
    expect(await webLogout("blob_1")).toBe("busy");
    reply = () => new Response("<html>", { status: 500 });
    expect(await webLogout("blob_1")).toBe("busy");
    reply = () => j({ result: "robot" });
    expect(await webLogout("blob_1")).toBe("robot");
  });
});

describe("the sign-in path never leaves the page's own POST (OD.3, a source scan)", () => {
  const read = (p: string) => readFileSync(join(__dirname, "../../..", p), "utf8");
  const sheet = read("src/screens/ib/IbSignIn.tsx");

  it("the sheet is a fetch, never a form post: no action or method on the form", () => {
    // (`method="post"` only so a regression could never send the password as a GET; there is no `action`)
    expect(sheet).not.toMatch(/<form[^>]*\baction=/);
    expect(sheet).not.toMatch(/<form[^>]*\bmethod="get"/);
    expect(sheet).toMatch(/e\.preventDefault\(\)/);
  });

  it("the password field is a password field, and the password is handed to nothing but the session store's sign-in", () => {
    expect(sheet).toMatch(/type=\{show \? "text" : "password"\}/);
    expect(sheet.match(/\bpassword\b/g)?.length).toBeGreaterThan(3);
    // the sheet's own storage, toasts and navigation never see it
    expect(sheet).not.toMatch(/(localStorage|sessionStorage|storage\.|toast\([^)]*password|history\.|location\.|URLSearchParams|searchParams)/);
  });

  it("the store and the web calls put the password in no URL, key, log or storage write", () => {
    for (const file of ["src/state/ib.ts", "src/lib/ib/web.ts"]) {
      const src = read(file);
      expect(src, file).not.toMatch(/console\./);
      expect(src, file).not.toMatch(/(localStorage|sessionStorage)/);
    }
    // the one place that writes the sign-in names its fields, and the password isn't one
    expect(read("src/state/ib.ts")).toMatch(/saveIbCreds\(\{ username: s\.user, sid: s\.sid, session: s\.session, userId: s\.userId \}\)/);
  });
});
