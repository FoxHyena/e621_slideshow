import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { BRIDGE_WAIT_MS, lookupMatches, resetBridgeMemo } from "@/lib/ib/bridgeFeed";
import { FIRST_BATCH, IbQueue } from "@/lib/ib/queue";
import { resetSubmissions } from "@/lib/ib/submission";
import type { PostId } from "@/lib/ib/ids";
import { parseBlacklist } from "@/lib/query/blacklist";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";
import { submission, file } from "./ib-fixtures";

/**
 * A late e621 match on a feed's first screen (P3, DECISIONS 2026-12-07 and its review). The screens ask `ensure` from far
 * ahead of the reader: FeedView `ensure(posts.length - 1)` whenever the end is within PREFETCH_PX (at once for a first batch
 * of 30 in the grid on an iPhone), the merge `ensure(child.posts.length)`, the player `ensure(posts.length - 1)`. So where the
 * reader is comes from `reached` alone (the furthest post on screen), and a late match hides what is past it. The e621 client
 * is a fake, so no request leaves the process.
 */

// pictures need the Worker's address, read when the adapter loads
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_IB_WORKER = "https://ib-worker.test";
});

/** The e621 session, as far as the bridge reads it: who is signed in. */
const session = vi.hoisted(() => ({ creds: null as { username: string; apiKey: string } | null }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: session.creds }) } }) }));

const md5Of = (tags: string) => tags.replace(/^md5:/, "").split(",");

/** e621 holds a post for every hash `has` accepts; its id is 9000 + the hash's number, its tags `tags`. */
function e621Has(has: (md5: string) => boolean, tags: Post["tags"]) {
  return vi.spyOn(client, "searchPosts").mockImplementation(async (q) =>
    md5Of(q)
      .filter(has)
      .map((h) => e6Post(9000 + Number.parseInt(h.slice(-6), 16), h, tags)),
  );
}

beforeEach(() => {
  session.creds = null;
  resetBridgeMemo();
  resetSubmissions();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };

/** Inkbunny with these posts as one page: a search, then the details. */
function inkbunny(posts: Post[]) {
  return vi.fn(async (script: string, fields: Record<string, string>) => {
    if (script === "search") return { rid: "r1", pages_count: "1", submissions: posts.map((p) => ({ submission_id: String(p.ib!.sub) })) };
    const want = new Set(fields.submission_ids.split(","));
    return { submissions: posts.filter((p) => want.has(String(p.ib!.sub))).map((p) => raw(p)) };
  });
}
const raw = (p: Post) => submission(p.ib!.sub, { files: [file(0, { full_file_md5: p.ib!.md5!.full })] });
type IbQueueBridge = (posts: Post[], signal: AbortSignal) => Promise<ReadonlyMap<PostId, Post>>;

describe("a late match on a feed's first screen", () => {
  const long = Array.from({ length: 30 }, (_, i) => ibPost(101 + i));
  const subs = (q: IbQueue) => q.posts.map((p) => p.ib!.sub);
  /** e621 holds index 1 (sub 102) and index 28 (sub 129), tagged gore, and answers in 6 s: well past the bridge's wait */
  async function firstBatch() {
    vi.useFakeTimers();
    e621Has((h) => h === hex(10200) || h === hex(12900), { general: ["gore"] });
    const slow: IbQueueBridge = (p, signal) => new Promise((resolve, reject) => setTimeout(() => lookupMatches(p, { signal }).then(resolve, reject), 6000));
    const q = new IbQueue("q", async () => ({ username: "x" }), {
      ratings: ALL,
      media: MEDIA,
      rules: parseBlacklist("gore"),
      call: inkbunny(long) as never,
      bridge: slow,
      firstBatch: FIRST_BATCH,
    });
    // FeedView's first ask: nothing loaded yet
    const done = q.ensure(-1);
    await vi.advanceTimersByTimeAsync(BRIDGE_WAIT_MS + 1);
    await done;
    expect(q.posts).toHaveLength(30);
    return q;
  }

  it("a blacklisted post at the far end of the first batch still goes when the screen asks for more as FeedView does", async () => {
    const q = await firstBatch();
    // FeedView's next render: 30 tiles end within PREFETCH_PX of the window, so it asks from the last one (the reader is at the top)
    void q.ensure(q.posts.length - 1);
    await vi.advanceTimersByTimeAsync(6000);
    // index 28: never on the first screen, past where the reader is
    expect(subs(q)).not.toContain(129);
  });

  it("what the reader has had on screen stays, whatever `ensure` asked; past it, the blacklisted post goes", async () => {
    const q = await firstBatch();
    // the first screen of the grid: 18 tiles, then the reader scrolls to the 24th
    q.reached(17);
    void q.ensure(q.posts.length - 1);
    q.reached(23);
    // a place further up than one already reached changes nothing
    q.reached(5);
    await vi.advanceTimersByTimeAsync(6000);
    expect(subs(q)).toContain(102);
    expect(q.posts[1].ib!.e6Id).toBeDefined();
    expect(subs(q)).not.toContain(129);
    expect(subs(q).slice(0, 28)).toEqual(long.slice(0, 28).map((p) => p.ib!.sub));
    expect(q.stats.blacklisted).toBe(1);
  });
});
