import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { BRIDGE_WAIT_MS, lookupMatches, resetBridgeMemo, bridgeSubmission, within } from "@/lib/ib/bridgeFeed";
import { FIRST_BATCH, IbQueue } from "@/lib/ib/queue";
import { resetSubmissions } from "@/lib/ib/submission";
import { ibKey, type PostId } from "@/lib/ib/ids";
import { artists } from "@/lib/feed/format";
import { blacklistedBy, parseBlacklist } from "@/lib/query/blacklist";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

/**
 * S3a: the bridge as feeds and pages use it (O10.1 wiring, O-S3a.*). The e621 client is a fake (the lane is
 * the only way out; a raw fetch fails the test), so no request leaves the process.
 */

// pictures need the Worker's address, read when the adapter loads
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_IB_WORKER = "https://ib-worker.test";
});

/** The e621 session, as far as the bridge reads it: who is signed in. */
const session = vi.hoisted(() => ({ creds: null as { username: string; apiKey: string } | null }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: session.creds }) } }) }));

const md5Of = (tags: string) => tags.replace(/^md5:/, "").split(",");
let asked: string[][];

/** e621 holds a post for every hash `has` accepts; its id is 9000 + the hash's number, its tags `tags`. */
function e621Has(has: (md5: string) => boolean, tags: Post["tags"] = { general: ["fox"], artist: ["e6_name"] }, over: Partial<Post> = {}) {
  return vi.spyOn(client, "searchPosts").mockImplementation(async (q) => {
    asked.push(md5Of(q));
    return md5Of(q)
      .filter(has)
      .map((h) => e6Post(9000 + Number.parseInt(h.slice(-6), 16), h, tags, over));
  });
}

beforeEach(() => {
  session.creds = null;
  asked = [];
  resetBridgeMemo();
  resetSubmissions();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("raw fetch"))));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ---- the feed ---------------------------------------------------------------------------------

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
import { submission, file } from "./ib-fixtures";
const raw = (p: Post) => submission(p.ib!.sub, { files: [file(0, { full_file_md5: p.ib!.md5!.full })] });
type IbQueueBridge = (posts: Post[], signal: AbortSignal) => Promise<ReadonlyMap<PostId, Post>>;

/**
 * Review proof (P3, DECISIONS 2026-12-07): "a late match hides posts only past the furthest post a screen has asked for plus
 * LATE_KEEP". The screens never ask from where the reader is: FeedView asks `ensure(posts.length - 1)` whenever the end is
 * within PREFETCH_PX (src/feed/FeedView.tsx:276), the merge asks `ensure(child.posts.length)` (merge.ts:493, 516), the player
 * `ensure(posts.length - 1)`. A first batch of 30 is a page and a half of grid on an iPhone, so the end is in reach and the
 * screen asks from index 29 as soon as it shows: the mark covers the whole first batch and 24 more, and a late e621 match
 * then hides nothing of it, though the reader is still at the top.
 */
describe("review: a late match on a feed's first screen", () => {
  const long = Array.from({ length: 30 }, (_, i) => ibPost(101 + i));
  const subs = (q: IbQueue) => q.posts.map((p) => p.ib!.sub);

  it("a blacklisted post at the far end of the first batch still goes when the screen asks for more as FeedView does", async () => {
    vi.useFakeTimers();
    e621Has((h) => h === hex(12900), { general: ["gore"] });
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
    // FeedView's next render: 30 tiles end within PREFETCH_PX of the window, so it asks from the last one (the reader is at the top)
    void q.ensure(q.posts.length - 1);
    await vi.advanceTimersByTimeAsync(6000);
    // index 28: never on the first screen, past where the reader is: the late match should hide it (as the author's own test,
    // which asks only ensure(0), expects)
    expect(subs(q)).not.toContain(129);
  });
});

