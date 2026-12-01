import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { e6Number, isIb, type PostId } from "@/lib/ib/ids";
import { e6Post, hashedFile, hex } from "./ib-bridge-fixtures";
import { submission } from "./ib-fixtures";

/**
 * S3b: Inkbunny favorites as For You's seeds (O-S3b.1–3, PLAN P10): the reader (`readSeeds`) with a fake of the
 * lane's calls and of e621. No request leaves the process.
 */
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_IB_WORKER = "https://ib-worker.test";
});
const session = vi.hoisted(() => ({ creds: { username: "me", apiKey: "k" } as { username: string; apiKey: string } | null }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: session.creds }) } }) }));

let lib: typeof import("@/lib/ib/client");
let seedsLib: typeof import("@/lib/ib/seeds");
let bridgeFeed: typeof import("@/lib/ib/bridgeFeed");
beforeAll(async () => {
  lib = await import("@/lib/ib/client");
  seedsLib = await import("@/lib/ib/seeds");
  bridgeFeed = await import("@/lib/ib/bridgeFeed");
});

interface Call {
  script: string;
  fields: Record<string, string>;
  lane?: string;
}
let calls: Call[];

/** `n` favorites (submission ids 1000 + i, the newest favorited first), 100 a page; each has one file whose hash is `hex(id)`. */
function fake(n: number, opts: { failSearchAtPage?: number; failDetailsAtPage?: number } = {}) {
  return vi.fn(async (script: string, fields: Record<string, string>, o?: { lane?: string }) => {
    calls.push({ script, fields, lane: o?.lane });
    if (script === "username_autosuggest") return { results: [{ id: "77", value: "Some_Fan" }] };
    if (script === "search") {
      const page = Number(fields.page);
      if (opts.failSearchAtPage === page) throw new lib.IbError("Inkbunny asked us to slow down", "busy");
      const ids = Array.from({ length: n }, (_, i) => 1000 + i).slice((page - 1) * 100, page * 100);
      return { rid: "rid1", pages_count: String(Math.ceil(n / 100)), submissions: ids.map((id) => ({ submission_id: String(id) })) };
    }
    const page = calls.filter((c) => c.script === "submissions").length;
    if (opts.failDetailsAtPage === page) throw new lib.IbError("Couldn't reach Inkbunny", "unreachable");
    return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id), { files: [hashedFile(0, { full_file_md5: hex(Number(id)), initial_file_md5: hex(Number(id)), large_file_md5: hex(Number(id)), small_file_md5: hex(Number(id)) })] })) };
  });
}

/** e621 holds a post (id 9000 + the favorite's number) for every favorite `has` accepts. */
const e621 = (has: (sub: number) => boolean, tags: Post["tags"] = { general: ["fox"], artist: ["e6_name"] }) => {
  const asked: string[][] = [];
  const spy = vi.spyOn(client, "searchPosts").mockImplementation(async (q, _p, _l, _c, _s, lane) => {
    asked.push(String(q).replace(/^md5:/, "").split(","));
    expect(lane).toBe("bg");
    return String(q)
      .replace(/^md5:/, "")
      .split(",")
      .flatMap((h) => {
        const sub = Number.parseInt(h.slice(-8), 16);
        return has(sub) ? [e6Post(9000 + sub, h, tags)] : [];
      });
  });
  return { spy, asked };
};

const read = (call: ReturnType<typeof fake>, opts: { max?: number; signal?: AbortSignal; match?: never } = {}) =>
  seedsLib.readSeeds({ name: "Some_Fan", id: "77" }, { signal: opts.signal ?? new AbortController().signal, call: call as never, max: opts.max });

beforeEach(() => {
  calls = [];
  session.creds = { username: "me", apiKey: "k" };
  bridgeFeed.resetBridgeMemo();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("O-S3b.1 · the favorites that are also on e621 become seeds, and only those", () => {
  it("reads favorites newest first by id, a page of 100 and its details call each, on the background lane", async () => {
    e621(() => false);
    const r = await read(fake(250));
    expect(r).toMatchObject({ seeds: [], read: 250, complete: true });
    expect(calls.map((c) => c.script)).toEqual(["search", "submissions", "search", "submissions", "search", "submissions"]);
    expect(calls[0].fields).toMatchObject({ favs_user_id: "77", orderby: "fav_datetime", get_rid: "yes", page: "1", submissions_per_page: "100" });
    expect(calls[2].fields).toEqual({ rid: "rid1", page: "2", submissions_per_page: "100" });
    expect(calls.every((c) => c.lane === "bg")).toBe(true);
    expect(calls[1].fields.submission_ids.split(",")).toHaveLength(100);
  });

  it("a favorite e621 holds adds that e621 post's id, rating and tags, in the favorites' order; the rest add nothing", async () => {
    e621((sub) => sub % 2 === 0, { general: ["fox", "red_fox"], artist: ["e6_name"], species: ["canine"] });
    const r = await read(fake(10));
    expect(r.seeds.map((s) => s.id)).toEqual([9000 + 1000, 9000 + 1002, 9000 + 1004, 9000 + 1006, 9000 + 1008]);
    expect(r.seeds[0]).toEqual({ id: 10_000, rating: "s", tags: { general: ["fox", "red_fox"], artist: ["e6_name"], species: ["canine"] } });
    expect(r.read).toBe(10);
  });

  it("what comes out is e621's alone: every id is a whole e621 number and nothing of Inkbunny's travels on", async () => {
    e621(() => true);
    const r = await read(fake(20));
    expect(r.seeds).toHaveLength(20);
    for (const s of r.seeds) {
      expect(Number.isSafeInteger(s.id) && s.id > 0).toBe(true);
      expect(isIb(s.id as unknown as PostId)).toBe(false);
      expect(Object.keys(s).sort()).toEqual(["id", "rating", "tags"]);
      expect(JSON.stringify(s)).not.toMatch(/inkbunny|ib-/i);
    }
  });

  it("two favorites that match one e621 post count once", async () => {
    vi.spyOn(client, "searchPosts").mockImplementation(async (q) =>
      String(q)
        .replace(/^md5:/, "")
        .split(",")
        .slice(0, 2)
        .map((h) => e6Post(777, h)),
    );
    const r = await read(fake(2));
    expect(r.seeds.map((s) => s.id)).toEqual([777]);
  });

  it("a member with no favorites asks nothing of e621", async () => {
    const { spy } = e621(() => true);
    const r = await read(fake(0));
    expect(r).toEqual({ seeds: [], read: 0, complete: true });
    expect(spy).not.toHaveBeenCalled();
  });

  it("e621 is asked in batches of at most 100 hashes through its own lane", async () => {
    const { asked } = e621(() => true);
    await read(fake(250));
    expect(asked.map((a) => a.length)).toEqual([100, 100, 50]);
  });
});

describe("O-S3b.2 · how much it reads, and what a failure leaves", () => {
  it("stops at the newest `max`, the last page cut to fit (default 500)", async () => {
    e621(() => true);
    const call = fake(900);
    const r = await read(call, { max: 250 });
    expect(r.read).toBe(250);
    expect(r.seeds).toHaveLength(250);
    expect(calls.filter((c) => c.script === "search")).toHaveLength(3);
    expect(calls.filter((c) => c.script === "submissions").pop()!.fields.submission_ids.split(",")).toHaveLength(50);
    expect(seedsLib.SEED_MAX).toBe(500);
  });

  it("Inkbunny failing after a page was read ends the read early: what there is is returned, not complete", async () => {
    e621(() => true);
    const r = await read(fake(300, { failSearchAtPage: 2 }));
    expect(r.complete).toBe(false);
    expect(r.read).toBe(100);
    expect(r.seeds).toHaveLength(100);
  });

  it("Inkbunny failing before anything was read throws, for the caller to leave things as they were", async () => {
    e621(() => true);
    await expect(read(fake(300, { failSearchAtPage: 1 }))).rejects.toMatchObject({ kind: "busy" });
    await expect(read(fake(300, { failDetailsAtPage: 1 }))).rejects.toMatchObject({ kind: "unreachable" });
  });

  it("e621 failing is not a failure of the read but leaves it incomplete, so it is not kept as 'none match'", async () => {
    vi.spyOn(client, "searchPosts").mockRejectedValue(new Error("e621 down"));
    const r = await read(fake(30));
    expect(r.seeds).toEqual([]);
    expect(r.read).toBe(30);
    expect(r.complete).toBe(false);
  });

  it("an abort throws (the account changed, or the feed was left)", async () => {
    e621(() => true);
    const ctl = new AbortController();
    const call = fake(300);
    const p = read(call, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("a favorites list that can't be searched (a name that isn't one) reads nothing and asks nothing", async () => {
    const { spy } = e621(() => true);
    const call = fake(5);
    const r = await seedsLib.readSeeds({ name: "bad name!" }, { signal: new AbortController().signal, call: call as never });
    expect(r).toEqual({ seeds: [], read: 0, complete: false });
    expect(call).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  });

  it("without a user id it finds one by name first", async () => {
    e621(() => false);
    const call = fake(3);
    await seedsLib.readSeeds({ name: "Some_Fan" }, { signal: new AbortController().signal, call: call as never });
    expect(calls.map((c) => c.script)).toEqual(["username_autosuggest", "search", "submissions"]);
    expect(calls[1].fields.favs_user_id).toBe("77");
  });
});

describe("seed shape", () => {
  it("toSeed keeps the e621 id, rating and tags only", () => {
    const p = e6Post(5, hex(5), { general: ["a"] }, { rating: "e" });
    expect(seedsLib.toSeed(p)).toEqual({ id: e6Number(p.id), rating: "e", tags: { general: ["a"] } });
  });
});
