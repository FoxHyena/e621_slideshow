// The lab's e621 access (docs/pred-mode/GOAL.md §3): one request at a time, 1.1 s apart, every answer kept on disk.
// Never logs a URL, a name or an id: those are private to .lab-cache/.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { IMPLICATIONS_PAGE, type Post, type TagImplication, type TagInfo } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import type { Favoriter } from "../../src/lib/recommend/pred/twins";
import { FAV_PAGE } from "../../src/lib/recommend/sync";

export const CACHE = process.env.BACKTEST_CACHE ?? ".lab-cache";
const HTTP = join(CACHE, "http");
mkdirSync(HTTP, { recursive: true });

const GAP_MS = 1100;
const REST_MS = 5 * 60_000;
const REST_MAX_MS = 30 * 60_000;
/** LAB_OFFLINE=1: a request that isn't on disk is an error (scoring never touches e621) */
const OFFLINE = process.env.LAB_OFFLINE === "1";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;
let line: Promise<unknown> = Promise.resolve();
export const net = { sent: 0, cached: 0 };

interface Kept {
  status: number;
  body: string;
}

/** Posts without what the lab never reads: a page is a third of the size, and holds no one's words. */
function slim(body: string): string {
  try {
    const j: unknown = JSON.parse(body);
    if (!Array.isArray(j) || !j[0]?.files) return body;
    for (const p of j) for (const k of ["description", "sources", "locked_tags", "uploader_name", "approver_id", "has"]) delete p[k];
    return JSON.stringify(j);
  } catch {
    return body;
  }
}

async function send(url: string): Promise<Kept> {
  let rest = REST_MS;
  for (let tries = 0; ; ) {
    await sleep(Math.max(0, last + GAP_MS - Date.now()));
    last = Date.now();
    net.sent++;
    let res: Response;
    try {
      res = await fetch(url, { headers: { "User-Agent": "eLicks21/1.0 (rec backtest)" }, signal: AbortSignal.timeout(45_000) });
      const body = await res.text();
      if (res.status !== 429 && res.status !== 503) return { status: res.status, body: res.ok ? slim(body) : body };
    } catch (e) {
      if (++tries >= 4) throw e;
      await sleep(15_000 * tries);
      continue;
    }
    process.stderr.write(`e621 is busy: resting ${rest / 60_000} min\n`);
    await sleep(rest);
    rest = Math.min(REST_MAX_MS, rest * 2);
  }
}

export function cachePath(url: string): string {
  return join(HTTP, createHash("sha1").update(url).digest("hex") + ".gz");
}

async function read(url: string): Promise<Kept> {
  const file = cachePath(url);
  if (existsSync(file)) {
    net.cached++;
    return JSON.parse(gunzipSync(readFileSync(file)).toString());
  }
  if (OFFLINE) throw new Error("Not collected yet");
  const turn = line.then(async () => {
    const k = await send(url);
    if (k.status < 500) {
      writeFileSync(`${file}.tmp`, gzipSync(JSON.stringify(k)));
      renameSync(`${file}.tmp`, file);
    }
    return k;
  });
  line = turn.catch(() => {});
  return turn;
}

/**
 * The app's own requests (lib/e621/client.ts, same paths and parameters) without its lane: that spaces every call
 * 550 ms apart, too fast for a night of reading and too slow for answers already on disk. An answer that isn't a list
 * is an error for posts and an empty list for the rest.
 */
async function list<T>(path: string, params: Record<string, string | number>, need = false): Promise<T[]> {
  const u = new URL(path, "https://e621.net");
  for (const [k, v] of Object.entries(params)) if (v !== "") u.searchParams.set(k, String(v));
  const k = await read(u.href);
  const j: unknown = k.status < 400 ? JSON.parse(k.body) : null;
  if (Array.isArray(j)) return j as T[];
  if (need) throw new Error(`e621 answered ${k.status}`);
  return [];
}

export const searchPosts = (tags: string, page: number, limit: number) => list<Post>("/posts.json", { tags, page, limit, mode: "extended" }, true);
export const getFavorites = (user: number, page: number) => list<Post>("/favorites.json", { user_id: user, page, limit: FAV_PAGE, mode: "extended" }, true);
export const getTags = (names: string[]) => list<TagInfo>("/tags.json", { "search[name]": names.join(","), limit: 320 });
export const getImplications = (names: string[], page: number) =>
  list<TagImplication>("/tag_implications.json", { "search[antecedent_name]": names.join(","), "search[status]": "active", limit: IMPLICATIONS_PAGE, page }, true);
export const newestPostId = async () => e6Number((await searchPosts("", 1, 1))[0].id);
export const favoriters = async (post: number): Promise<Favoriter[]> =>
  (await list<{ id: number; favorite_count: number }>(`/posts/${post}/favorites.json`, { limit: 100 })).map((r) => ({ id: r.id, favorites: r.favorite_count }));
export const findUser = async (name: string) =>
  (await list<{ id: number; name: string }>("/users.json", { "search[name_matches]": name })).find((x) => x.name.toLowerCase() === name.toLowerCase())?.id;
