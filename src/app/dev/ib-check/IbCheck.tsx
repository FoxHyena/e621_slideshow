"use client";
/**
 * Gate 0's dev check (docs/inkbunny/GOAL.md Phase 2 step 6, PLAN P3/P7, decisions 3–4). It shows only
 * what's safe to read off the screen: yes/no results, result codes, and for the first 5 inbox items the
 * field names and the time format with every digit masked. Never a title, a picture, a sid, a cookie
 * or the password. The sid and the sealed session live in refs (memory) only; nothing is stored,
 * nothing is logged. Sign-in is a fetch, never a form post (`form-action 'self'`).
 */
import { useRef, useState } from "react";
import { IB_API } from "@/lib/ib/api";

type Line = [label: string, value: string];
/** "2026-11-29 22:51:15.375861+00" → "9999-99-99 99:99:99.999999+99" */
const mask = (v: unknown) => String(v).replace(/\d/g, "9");

async function post(
  path: string,
  fields: Record<string, string>,
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const r = await fetch(`${IB_API}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
  let json: Record<string, unknown> | null = null;
  try {
    json = (await r.json()) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: r.status, json };
}

export function IbCheck() {
  const sid = useRef<string | null>(null);
  const session = useRef<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submission, setSubmission] = useState("");
  const [busy, setBusy] = useState(false);
  /** Something is held (a sid or a session): sign out before signing in again, so nothing is orphaned. */
  const [held, setHeld] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [inbox, setInbox] = useState<Line[]>([]);
  const say = (l: Line) =>
    setLines((ls) => [...ls.filter(([k]) => k !== l[0]), l]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch {
      say(["error", "network (no detail shown)"]);
    } finally {
      setBusy(false);
    }
  };

  const signIn = async () => {
    const pw = password;
    setPassword("");
    sid.current = null;
    session.current = null;
    const api = await post("/api/login.php", { username, password: pw });
    const got = typeof api.json?.sid === "string" && api.json.sid !== "";
    if (got) {
      sid.current = api.json!.sid as string;
      setHeld(true);
    }
    say([
      "API sid obtained",
      got
        ? "yes"
        : `no (HTTP ${api.status}, error_code ${String(api.json?.error_code ?? api.json?.result ?? "?")})`,
    ]);
    const web = await post("/web/login", { username, password: pw });
    const result = String(web.json?.result ?? `HTTP ${web.status}`);
    if (result === "ok" && typeof web.json?.session === "string") {
      session.current = web.json.session;
      setHeld(true);
    }
    say([
      "website session obtained",
      result === "ok" ? "yes" : `no (${result})`,
    ]);
    say(["robot check", result === "robot" ? "yes" : "no"]);
  };

  const fav = async (action: "add" | "remove") => {
    if (!session.current)
      return say([
        `${action === "add" ? "fav" : "unfav"} result`,
        "no website session",
      ]);
    const r = await post("/web/fav", {
      session: session.current,
      submission_id: submission,
      action,
    });
    if (typeof r.json?.session === "string") session.current = r.json.session;
    say([
      `${action === "add" ? "fav" : "unfav"} result`,
      String(r.json?.result ?? `HTTP ${r.status}`),
    ]);
  };

  const readInbox = async () => {
    if (!sid.current) return say(["inbox", "no sid"]);
    const s = await post("/api/search.php", {
      sid: sid.current,
      unread_submissions: "yes",
      orderby: "unread_datetime",
      submissions_per_page: "5",
      get_rid: "no",
    });
    const subs =
      (s.json?.submissions as Record<string, unknown>[] | undefined) ?? [];
    const out: Line[] = [
      ["search error_code", String(s.json?.error_code ?? "none")],
      ["items", String(subs.length)],
    ];
    subs.slice(0, 5).forEach((sub, i) => {
      out.push([`#${i + 1} search fields`, Object.keys(sub).sort().join(", ")]);
      for (const [k, v] of Object.entries(sub))
        if (/date|time|updated/i.test(k)) out.push([`#${i + 1} ${k}`, mask(v)]);
    });
    const ids = subs
      .map((x) => String(x.submission_id ?? ""))
      .filter((x) => /^\d+$/.test(x));
    if (ids.length) {
      const d = await post("/api/submissions.php", {
        sid: sid.current,
        submission_ids: ids.join(","),
        show_description: "no",
        show_writing: "no",
      });
      const details =
        (d.json?.submissions as Record<string, unknown>[] | undefined) ?? [];
      out.push(["details error_code", String(d.json?.error_code ?? "none")]);
      details.slice(0, 5).forEach((sub, i) => {
        out.push([
          `#${i + 1} details fields`,
          Object.keys(sub).sort().join(", "),
        ]);
        for (const [k, v] of Object.entries(sub))
          if (/date|time|updated/i.test(k))
            out.push([`#${i + 1} details ${k}`, mask(v)]);
      });
    }
    setInbox(out);
  };

  /**
   * TESTING G1–G4 from where this page is served (on a preview: from Vercel, as production will). A guest
   * sid only, paced 1.2 s apart, signed out at the end. Shows result codes, counts and file host names.
   */
  const guestChecks = async () => {
    const pause = () => new Promise((r) => setTimeout(r, 1200));
    setInbox([]);
    const out: Line[] = [];
    const show = (l: Line) => {
      out.push(l);
      setLines([...out]);
    };
    const t0 = Date.now();
    const login = await post("/api/login.php", { username: "guest", password: "" });
    const gsid = typeof login.json?.sid === "string" && login.json.sid !== "" ? login.json.sid : null;
    show([
      "G1 guest sid",
      gsid
        ? `yes (${Date.now() - t0} ms)`
        : `no (HTTP ${login.status}, ${String(login.json?.error_code ?? login.json?.result ?? "?")})`,
    ]);
    if (!gsid) return;
    try {
      await pause();
      const rating: Record<string, string> = { sid: gsid };
      for (const n of [2, 3, 4, 5]) rating[`tag[${n}]`] = "yes";
      const r = await post("/api/userrating.php", rating);
      show(["G2 adult on", `HTTP ${r.status}, error_code ${String(r.json?.error_code ?? "none")}`]);
      await pause();
      const s = await post("/api/search.php", { sid: gsid, submissions_per_page: "5", get_rid: "no" });
      const subs = (s.json?.submissions as Record<string, unknown>[] | undefined) ?? [];
      show(["G3 search", `HTTP ${s.status}, error_code ${String(s.json?.error_code ?? "none")}, ${subs.length} results`]);
      const hosts = new Set<string>();
      for (const sub of subs)
        for (const [k, v] of Object.entries(sub))
          if (/_url_/.test(k) && typeof v === "string")
            try {
              hosts.add(new URL(v).hostname);
            } catch {
              hosts.add("(not a URL)");
            }
      show(["G5 file hosts", [...hosts].sort().join(", ") || "none"]);
      await pause();
      const bad = await post("/api/search.php", { sid: "notreal", submissions_per_page: "1" });
      show(["G4 made-up sid", `HTTP ${bad.status}, error_code ${String(bad.json?.error_code ?? "none")}`]);
    } finally {
      await pause();
      const o = await post("/api/logout.php", { sid: gsid });
      show(["guest sign-out", String(o.json?.logout ?? o.json?.error_code ?? `HTTP ${o.status}`)]);
    }
  };

  const signOut = async () => {
    const web = session.current
      ? await post("/web/logout", { session: session.current })
      : null;
    const api = sid.current
      ? await post("/api/logout.php", { sid: sid.current })
      : null;
    // forget only what was really ended, so a busy or robot answer can be retried, never orphaned
    if (!session.current || web?.json?.result === "ok") session.current = null;
    // "success", or error 2 (that sid is already invalid)
    if (!sid.current || api?.json?.logout === "success" || Number(api?.json?.error_code) === 2) sid.current = null;
    setHeld(sid.current !== null || session.current !== null);
    setLines([
      [
        "website sign-out",
        web ? String(web.json?.result ?? `HTTP ${web.status}`) : "no session",
      ],
      [
        "API sign-out",
        api
          ? String(
              api.json?.logout ?? api.json?.error_code ?? `HTTP ${api.status}`,
            )
          : "no sid",
      ],
      [
        "still held",
        [sid.current && "sid", session.current && "session"].filter(Boolean).join(", ") || "nothing",
      ],
    ]);
    setInbox([]);
  };

  const field =
    "block w-full rounded-lg bg-neutral-900 px-3 py-2 text-base text-white";
  const button =
    "rounded-full bg-neutral-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";
  return (
    <main
      className="fixed inset-0 z-[1000] overflow-auto bg-black p-4 text-sm text-neutral-100"
      data-testid="ib-check"
    >
      <h1 className="mb-1 text-lg font-semibold">Inkbunny check (dev only)</h1>
      <p className="mb-4 text-neutral-400">Through the app: {IB_API}</p>
      <div className="mb-4 grid max-w-sm gap-2">
        <label>
          Username
          <input
            className={field}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label>
          Password
          <input
            className={field}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
          />
        </label>
        <button
          type="button"
          className={button}
          disabled={busy || held || !username || !password}
          onClick={() => void run(signIn)}
        >
          Sign in
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => void run(guestChecks)}
        >
          Guest checks (G1–G5)
        </button>
        <label>
          Submission id to fav, then unfav
          <input
            className={field}
            inputMode="numeric"
            value={submission}
            onChange={(e) => setSubmission(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            disabled={busy || !submission}
            onClick={() => void run(() => fav("add"))}
          >
            Fav
          </button>
          <button
            type="button"
            className={button}
            disabled={busy || !submission}
            onClick={() => void run(() => fav("remove"))}
          >
            Unfav
          </button>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => void run(readInbox)}
          >
            Inbox fields
          </button>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => void run(signOut)}
          >
            Sign out
          </button>
        </div>
      </div>
      <dl
        className="grid max-w-2xl grid-cols-[max-content_1fr] gap-x-4 gap-y-1"
        data-testid="ib-check-results"
      >
        {[...lines, ...inbox].map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-neutral-400">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
