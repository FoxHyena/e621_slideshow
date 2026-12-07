import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { submission } from "./ib-fixtures";

/**
 * "A lot of inkbunny interactions are really jank" (owner, 2026-12-07; DECISIONS 2026-12-07): a feed's first details call is
 * small, so a new feed doesn't spend a page of the hour's limit at open; a slow call is asked once more quietly; a preview
 * reads a few posts in the background lane.
 */
let ib: typeof import("@/lib/ib");
let visit: typeof import("@/lib/ib/visit");
let FIRST_BATCH: number;
let ibQueue: typeof import("@/lib/ib/feeds").ibQueue;
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ib = await import("@/lib/ib");
  visit = await import("@/lib/ib/visit");
  ({ FIRST_BATCH } = await import("@/lib/ib/queue"));
  ({ ibQueue } = await import("@/lib/ib/feeds"));
});

interface Call {
  script: string;
  fields: Record<string, string>;
  lane?: string;
}
let calls: Call[];
/** Inkbunny with `n` submissions (ids 1000 + i), `submissions_per_page` a page; `slowOnce` fails the first details call slowly. */
function fake(n: number, opts: { slow?: number } = {}) {
  let slow = opts.slow ?? 0;
  return vi.fn(async (script: string, fields: Record<string, string>, o?: { lane?: string }) => {
    calls.push({ script, fields, lane: o?.lane });
    if (script === "search") {
      const per = Number(fields.submissions_per_page);
      const page = Number(fields.page);
      const ids = Array.from({ length: n }, (_, i) => 1000 + i).slice((page - 1) * per, page * per);
      return { rid: "rid1", pages_count: String(Math.ceil(n / per)), submissions: ids.map((id) => ({ submission_id: String(id) })) };
    }
    if (slow > 0) {
      slow--;
      throw new ib.IbError("Couldn't reach Inkbunny", "unreachable", undefined, true);
    }
    return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id))) };
  });
}
const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };
const queue = (call: ReturnType<typeof fake>, over = {}) =>
  new ib.IbQueue("q", ib.searchFields({ kind: "artist", name: "Some_Artist" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, firstBatch: FIRST_BATCH, ...over });
const ids = (c: Call) => c.fields.submission_ids.split(",");
const subs = (posts: Post[]) => posts.map((p) => p.ib!.sub);

beforeEach(() => {
  calls = [];
  ib.resetIbCap();
  ib.setIbClock(null);
  ib.resetSubmissions();
});

describe("a feed's first screen (P1)", () => {
  it("asks for details of the first 30 of a 100-id page, and counts only those against the hour", async () => {
    const q = queue(fake(250));
    await q.ensure(0);
    expect(calls.map((c) => c.script)).toEqual(["search", "submissions"]);
    expect(calls[0].fields.submissions_per_page).toBe("100");
    expect(ids(calls[1])).toHaveLength(FIRST_BATCH);
    expect(q.posts).toHaveLength(FIRST_BATCH);
    expect(visit.ibCounted()).toBe(FIRST_BATCH);
    // nearing the end: the rest of the page, with no second search
    await q.ensure(q.posts.length - 5);
    expect(calls.map((c) => c.script)).toEqual(["search", "submissions", "submissions"]);
    expect(ids(calls[2])).toHaveLength(100 - FIRST_BATCH);
    expect(subs(q.posts)).toEqual(Array.from({ length: 100 }, (_, i) => 1000 + i));
    // then the next page as before, a whole one
    await q.ensure(q.posts.length - 5);
    expect(calls.slice(3).map((c) => c.script)).toEqual(["search", "submissions"]);
    expect(calls[3].fields).toMatchObject({ rid: "rid1", page: "2" });
    expect(ids(calls[4])).toHaveLength(100);
    await q.ensure(q.posts.length - 5);
    expect(q.posts).toHaveLength(250);
    expect(q.exhausted).toBe(true);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(250);
  });

  it("the app's feeds are made with the small first call", async () => {
    const call = fake(250);
    const q = ibQueue({ kind: "popular", days: 7 }, { ratings: ALL, media: MEDIA, user: null, bridge: false }, [], () => {}, call as never);
    await q.ensure(0);
    expect(ids(calls[1])).toHaveLength(FIRST_BATCH);
  });

  it("a preview (an 'Inkbunny suggests' card) reads a few posts, one page, in the background lane", async () => {
    const q = queue(fake(250), { pageSize: 6, lane: "bg", maxPages: 1 });
    await q.ensure(2);
    expect(calls.map((c) => c.script)).toEqual(["search", "submissions"]);
    expect(calls[0].fields.submissions_per_page).toBe("6");
    expect(ids(calls[1])).toHaveLength(6);
    expect(calls.every((c) => c.lane === "bg")).toBe(true);
    expect(visit.ibCounted()).toBe(6);
  });
});

describe("a slow call (P2)", () => {
  it("is asked once more, quietly, before the feed says it couldn't reach Inkbunny", async () => {
    const q = queue(fake(50, { slow: 1 }));
    await q.ensure(0);
    expect(q.error).toBeNull();
    expect(q.posts).toHaveLength(FIRST_BATCH);
  });

  it("twice in a row is the feed's error, with Retry; no pause is asked for", async () => {
    const q = queue(fake(50, { slow: 2 }));
    await q.ensure(0);
    expect(q.cause).toBe("unreachable");
    expect(q.resumeAt).toBeNull();
    q.retry();
    await q.ensure(0);
    expect(q.error).toBeNull();
    expect(q.posts.length).toBeGreaterThan(0);
  });
});

describe("a heart and a watch (P6)", () => {
  it("a heart that landed shows in what is kept at once: a feed reusing it within minutes reads the new heart and count", async () => {
    const { heartLanded, freshSubmission } = await import("@/lib/ib/submission");
    const q = queue(fake(3));
    await q.ensure(0);
    const before = freshSubmission(1001)!;
    expect(before.stats.is_favorited).toBe(false);
    heartLanded(1001, true);
    const after = freshSubmission(1001)!;
    expect(after.stats.is_favorited).toBe(true);
    expect(after.stats.fav_count).toBe(before.stats.fav_count + 1);
    // still fresh: a second feed reuses it, with the heart
    calls = [];
    const again = queue(fake(3));
    await again.ensure(0);
    expect(calls.map((c) => c.script)).toEqual(["search"]);
    expect(again.posts.find((p) => p.ib!.sub === 1001)!.stats.is_favorited).toBe(true);
  });

  it("an artist's id comes with their submissions, so Watch needn't ask for it", async () => {
    const { knownArtistId, resetArtistIds } = await import("@/lib/ib/artistIds");
    resetArtistIds();
    const call = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "search") return { rid: "r", pages_count: "1", submissions: [{ submission_id: "1000" }] };
      return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id), { user_id: "4321" })) };
    });
    await queue(call as never).ensure(0);
    expect(knownArtistId("some_artist")).toBe("4321");
  });
});
