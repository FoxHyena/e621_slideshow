import type { Env, RateLimit } from "../src/env";
import { makeHandler } from "../src/index";

export const APP = "https://e621.cumdump.dog";
export const W = "https://ib.example.workers.dev";

export const env = (over: Partial<Env> = {}): Env => ({
  ALLOWED_ORIGINS: "https://e621.cumdump.dog,http://localhost:3630,http://localhost:3640",
  PREVIEW_ORIGIN_RE: "https://e621slideshow-[a-z0-9-]+-foxhyenas-projects\\.vercel\\.app",
  LAN_ORIGIN_RE: "http://(192\\.168|10|172\\.(1[6-9]|2\\d|3[01]))(\\.\\d{1,3}){2,3}:3640",
  IB_OFF: "0",
  ...over,
});

export interface Call {
  url: string;
  init: RequestInit;
  headers: Headers;
  body: string;
}

/** A fake Inkbunny: each call is recorded, and `answer` decides the reply. */
export function fakeUpstream(answer: (c: Call) => Response | Promise<Response> = () => new Response("{}")) {
  const calls: Call[] = [];
  const up = async (url: string, init: RequestInit) => {
    const body = init.body == null ? "" : typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body as ArrayBuffer);
    const c = { url, init, headers: new Headers(init.headers), body };
    calls.push(c);
    return answer(c);
  };
  return { calls, handle: makeHandler(up) };
}

export function limiter(allow: boolean): RateLimit & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }) => {
      keys.push(key);
      return { success: allow };
    },
  };
}

export const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`${W}${path}`, { method: "POST", body, headers: { Origin: APP, ...headers } });

export const form = (fields: Record<string, string>) => {
  const f = new URLSearchParams(fields);
  return { body: f.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } };
};

/** Synthetic Inkbunny pages: no real content, just the markers the Worker reads. */
export const TOKEN = "0123456789abcdef0123456789abcdef";
export const page = (opts: { token?: string; signedIn?: boolean; robot?: boolean } = {}) =>
  `<html><body>${opts.robot ? '<div class="g-recaptcha" data-sitekey="x"></div>' : ""}<form><input type="hidden" name="token" value="${opts.token ?? TOKEN}" /></form>${opts.signedIn ? '<a href="logout_process.php">Logout</a>' : ""}</body></html>`;
