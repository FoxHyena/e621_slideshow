import { readFileSync } from "node:fs";
import type { Env, RateLimit } from "../src/env";
import { makeHandler } from "../src/handler";

export const APP = "https://e621.cumdump.dog";
export const W = "https://ib.example.workers.dev";

/** wrangler.jsonc as deployed (its comments are whole lines), so the tests check the real origin rules. */
export const config = JSON.parse(
  readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n"),
) as { vars: Record<string, string>; ratelimits: { name: string }[] };

export const env = (over: Partial<Env> = {}): Env => ({
  ...config.vars,
  ALL_LIMIT: limiter(true),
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

/** A picture request, from the app's page by default. */
export const img = (path = "files/full/1/1_a.png", headers: Record<string, string> = { Origin: APP }, method = "GET") =>
  new Request(`${W}/img/${path}`, { method, headers });
