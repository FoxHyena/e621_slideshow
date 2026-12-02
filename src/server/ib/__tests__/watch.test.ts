import { describe, expect, it } from "vitest";
import { seal, unseal } from "../seal";
import { memberIcon, parseMembers } from "../web";
import { TEST_KEY, TOKEN, env, fakeUpstream, form, page, post, type Call } from "./helpers";

/** Made-up members, in the shape of the owner's measured sample (QUESTIONS Q11). No real names. */
const FRAGMENT = [
  ["mossyfern", "https://sf.ib.metapix.net/usericons/large/1/mossyfern_noti.png"],
  ["tidepool_otter", "https://nl.ib.metapix.net/usericons/large/2/tidepool_otter.jpg"],
  ["cinder-fox", "https://sf.ib.metapix.net/usericons/large/3/cinder.gif"],
]
  .map(([n, src]) => `<div class='widget_userNameSmall'><a href='https://inkbunny.net/${n}'><img src='${src}' alt='${n}' width='50'></a><br/>${n}</div>`)
  .join("\n");

type Opts = { watchReply?: string; suggestReply?: string; signedOut?: boolean; robotPage?: boolean };
/** A fake inkbunny.net: the artist's page, the watch and suggestion calls, /s/1. */
function site(o: Opts = {}) {
  return (c: Call) => {
    const path = new URL(c.url).pathname;
    if (path === "/s/1") return new Response(page({ signedIn: !o.signedOut }));
    if (path === "/watchuser_process.php") return new Response(o.watchReply ?? '/*-secure-\n{"success":"yes"}\n*/');
    if (path === "/suggestedmembers_process.php")
      return new Response(o.suggestReply ?? `/*-secure-\n${JSON.stringify({ success: "yes", results: FRAGMENT })}\n*/`);
    if (path === "/pastelbat") return new Response(page({ signedIn: !o.signedOut, robot: o.robotPage }), { headers: { "Set-Cookie": "PHPSESSID=rotated; path=/" } });
    return new Response("nope", { status: 404 });
  };
}
const watch = async (fields: Record<string, string> = {}) => {
  const f = form({ session: await seal("PHPSESSID=member", TEST_KEY), name: "pastelbat", user_id: "4242", mode: "add", ...fields });
  return post("/web/watch", f.body, f.headers);
};
const paths = (calls: Call[]) => calls.map((c) => new URL(c.url).pathname);

describe("/web/watch", () => {
  it("reads the token from the artist's page, then sends the watch as the page's own script does", async () => {
    const { calls, handle } = fakeUpstream(site());
    const r = await handle(await watch(), env());
    expect(r.headers.get("Set-Cookie")).toBeNull();
    const j = (await r.json()) as { result: string; session?: string; members?: unknown };
    expect(j.result).toBe("ok");
    expect(j.members).toBeUndefined();
    expect((await unseal(j.session!, TEST_KEY))?.jar).toBe("PHPSESSID=rotated");
    expect(paths(calls)).toEqual(["/pastelbat", "/watchuser_process.php"]);
    expect(calls[0].headers.get("Cookie")).toBe("PHPSESSID=member");
    expect(Object.fromEntries(new URLSearchParams(calls[1].body))).toEqual({ token: TOKEN, mode: "add", user_id: "4242" });
    expect(calls[1].headers.get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(calls[1].headers.get("Referer")).toBe("https://inkbunny.net/pastelbat");
    expect(calls[1].headers.get("Accept")).toBe("application/json");
  });

  it("sends mode=remove for an unwatch, and never asks for suggestions then", async () => {
    const { calls, handle } = fakeUpstream(site());
    const j = await (await handle(await watch({ mode: "remove", suggest: "yes" }), env())).json();
    expect(j.result).toBe("ok");
    expect(paths(calls)).toEqual(["/pastelbat", "/watchuser_process.php"]);
    expect(new URLSearchParams(calls[1].body).get("mode")).toBe("remove");
  });

  it("after a watch with suggest=yes, asks for suggested members and returns names and icons only", async () => {
    const { calls, handle } = fakeUpstream(site());
    const j = await (await handle(await watch({ suggest: "yes" }), env())).json();
    expect(paths(calls)).toEqual(["/pastelbat", "/watchuser_process.php", "/suggestedmembers_process.php"]);
    expect(Object.fromEntries(new URLSearchParams(calls[2].body))).toEqual({ token: TOKEN, user_id: "4242" });
    expect(j).toMatchObject({
      result: "ok",
      members: [
        { name: "mossyfern", icon: "https://sf.ib.metapix.net/usericons/large/1/mossyfern_noti.png" },
        { name: "tidepool_otter", icon: "https://nl.ib.metapix.net/usericons/large/2/tidepool_otter.jpg" },
        { name: "cinder-fox", icon: "https://sf.ib.metapix.net/usericons/large/3/cinder.gif" },
      ],
    });
    expect(JSON.stringify(j)).not.toContain("<");
  });

  it("a failed or odd suggestion answer costs the watch nothing", async () => {
    for (const suggestReply of ["garbage", '/*-secure-\n{"success":"no"}\n*/', '/*-secure-\n{"success":"yes","results":5}\n*/']) {
      const { handle } = fakeUpstream(site({ suggestReply }));
      expect(await (await handle(await watch({ suggest: "yes" }), env())).json()).toMatchObject({ result: "ok", members: [] });
    }
  });

  it("maps the answers: signed out, robot, a JSON no → refused, anything else → changed", async () => {
    const cases: [Opts, string][] = [
      [{ signedOut: true }, "signed-out"],
      [{ signedOut: true, robotPage: true }, "robot"],
      [{ watchReply: '<div class="g-recaptcha"></div>' }, "robot"],
      [{ watchReply: '/*-secure-\n{"success":"no"}\n*/' }, "refused"],
      [{ watchReply: "garbage" }, "changed"],
    ];
    for (const [opts, want] of cases) {
      const { handle } = fakeUpstream(site(opts));
      expect((await (await handle(await watch(), env())).json()).result, want).toBe(want);
    }
  });

  it("takes a digits-only user id, a member name, add/remove, and suggest yes or nothing", async () => {
    const { calls, handle } = fakeUpstream(site());
    const bad: Record<string, string>[] = [
      { user_id: "12a" },
      { user_id: "0" },
      { user_id: "" },
      { name: "../login.php" },
      { name: "a/b" },
      { name: "" },
      { name: "a".repeat(65) },
      { mode: "change" },
      { suggest: "no" },
    ];
    for (const f of bad) expect((await handle(await watch(f), env())).status, JSON.stringify(f)).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("asks for a sign-in again with a session it didn't seal", async () => {
    const { calls, handle } = fakeUpstream(site());
    const f = form({ session: "forged", name: "pastelbat", user_id: "4242", mode: "add" });
    expect(await (await handle(post("/web/watch", f.body, f.headers), env())).json()).toEqual({ result: "signed-out" });
    expect(calls).toHaveLength(0);
  });
});

describe("parseMembers", () => {
  it("keeps only on-host member links with an icon on Inkbunny's picture hosts", () => {
    const html = [
      `<a href='https://evil.example/x'><img src='https://sf.ib.metapix.net/usericons/large/1/a.png'></a>`,
      `<a href='https://inkbunny.net/offhost'><img src='https://evil.example/usericons/a.png'></a>`,
      `<a href='https://inkbunny.net/notanicon'><img src='https://sf.ib.metapix.net/files/full/1/a.png'></a>`,
      `<a href='https://inkbunny.net/plainhttp'><img src='http://sf.ib.metapix.net/usericons/large/1/a.png'></a>`,
      `<a href='https://inkbunny.net/bad name'><img src='https://sf.ib.metapix.net/usericons/large/1/a.png'></a>`,
      `<script>alert(1)</script>`,
      `<a href='https://inkbunny.net/pastelbat'><img src='https://sf.ib.metapix.net/usericons/large/1/self.png'></a>`,
      `<a href="https://inkbunny.net/okay_one"><img alt="x" src="https://sf.ib.metapix.net/usericons/large/9/ok.png"></a>`,
      `<a href='https://inkbunny.net/Okay_One'><img src='https://sf.ib.metapix.net/usericons/large/9/dup.png'></a>`,
    ].join("");
    expect(parseMembers(html, "PastelBat")).toEqual([{ name: "okay_one", icon: "https://sf.ib.metapix.net/usericons/large/9/ok.png" }]);
  });

  it("keeps at most 12", () => {
    const html = Array.from({ length: 20 }, (_, i) => `<a href='https://inkbunny.net/m${i}'><img src='https://sf.ib.metapix.net/usericons/large/1/${i}.png'></a>`).join("");
    expect(parseMembers(html)).toHaveLength(12);
  });

  it("an icon URL must be https on *.ib.metapix.net under /usericons/, with no credentials or port", () => {
    expect(memberIcon("https://sf.ib.metapix.net/usericons/large/1/a.png")).toBe("https://sf.ib.metapix.net/usericons/large/1/a.png");
    expect(memberIcon("https://ib.metapix.net.evil.example/usericons/a.png")).toBeNull();
    expect(memberIcon("https://u:p@sf.ib.metapix.net/usericons/a.png")).toBeNull();
    expect(memberIcon("https://sf.ib.metapix.net:8443/usericons/a.png")).toBeNull();
    expect(memberIcon("javascript:alert(1)")).toBeNull();
  });
});
