import { connection } from "next/server";

/**
 * QUESTIONS Q8's test (docs/inkbunny/TESTING.md): does Inkbunny keep a session used from a Vercel
 * Function, where it ends one used through the Cloudflare Worker? One guest sign-in, three searches
 * 1.5 s apart, one website page, then sign-out. Takes no input; answers only on a preview deploy (behind
 * Vercel's sign-in) and in development. Shows statuses, error codes and timings; never the sid.
 * Throwaway: deleted once Q8 is settled.
 */
export const maxDuration = 30;

const IB = "https://inkbunny.net";
const UA = "eLicks21-pass-through/1";
const nap = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Step = { step: string; status: number; ms: number; bytes: number; error_code?: unknown; results?: number; sid?: boolean };

async function api(script: string, fields: Record<string, string>): Promise<{ step: Omit<Step, "step">; json: Record<string, unknown> | null }> {
  const t = Date.now();
  const r = await fetch(`${IB}/api_${script}.php`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, Accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
    cache: "no-store",
  });
  const text = await r.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { step: { status: r.status, ms: Date.now() - t, bytes: text.length }, json };
}

export async function GET(): Promise<Response> {
  if (process.env.VERCEL_ENV !== "preview" && process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  await connection();
  const steps: Step[] = [];
  const login = await api("login", { username: "guest", password: "" });
  const sid = typeof login.json?.sid === "string" ? login.json.sid : "";
  steps.push({ step: "login", ...login.step, sid: !!sid, error_code: login.json?.error_code });
  if (sid) {
    for (let i = 1; i <= 3; i++) {
      await nap(1500);
      const s = await api("search", { sid, submissions_per_page: "2", get_rid: "no" });
      const subs = s.json?.submissions;
      steps.push({ step: `search ${i}`, ...s.step, error_code: s.json?.error_code ?? "none", results: Array.isArray(subs) ? subs.length : undefined });
    }
    await nap(1500);
    const t = Date.now();
    const page = await fetch(`${IB}/s/1`, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "manual", cache: "no-store" });
    const html = await page.text();
    steps.push({ step: "website page", status: page.status, ms: Date.now() - t, bytes: html.length });
    await nap(1200);
    const out = await api("logout", { sid });
    steps.push({ step: "logout", ...out.step, error_code: out.json?.error_code ?? "none" });
  }
  return Response.json({ where: process.env.VERCEL_REGION ?? "local", at: new Date().toISOString(), steps }, { headers: { "Cache-Control": "no-store" } });
}
