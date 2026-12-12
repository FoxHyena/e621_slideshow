import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { submission } from "@/lib/__tests__/ib-fixtures";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import { e6Id } from "@/lib/ib/ids";
import { buildQuery } from "@/lib/query/build";
import { DEFAULT_SEARCH } from "@/lib/settings";
import { PostQueue, type PageFetcher } from "@/lib/slideshow/queue";

/** Following leaves a snoozed artist's posts out (UX "Snooze"): e621's feed, Inkbunny's inbox, Both. */

let ls: Map<string, string>;
let ib: typeof import("@/lib/ib");
let merge: typeof import("@/lib/ib/merge");
let ibFeeds: typeof import("@/lib/ib/feeds");
let snoozes: typeof import("../snoozes");
let feeds: typeof import("../feeds");

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ls = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
  });
  ib = await import("@/lib/ib");
  merge = await import("@/lib/ib/merge");
  ibFeeds = await import("@/lib/ib/feeds");
  snoozes = await import("../snoozes");
  feeds = await import("../feeds");
});

beforeEach(() => {
  ls.clear();
  snoozes.resetSnoozes();
  ib.resetIbCap();
  ib.resetSubmissions();
});

const env = { ratings: { s: true, q: true, e: true }, creds: null, user: null };
const following = { kind: "search" as const, tags: "search:subscriptions", filters: DEFAULT_FILTERS };
/** ids 10..1 by fox_artist (even) and otter_artist (odd), newest first */
const e6Posts = () => Array.from({ length: 10 }, (_, i) => makePost({ id: e6Id(10 - i), tags: { artist: [(10 - i) % 2 ? "otter_artist" : "fox_artist"], general: ["wolf"] } }));
const idsOf = (q: { posts: { id: unknown }[] }) => q.posts.map((p) => Number(p.id));

describe("e621's Following", () => {
  it("leaves the snoozed artist's posts out as it fills, and counts them apart from the blacklist", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const fetcher: PageFetcher = async () => e6Posts();
    const s = DEFAULT_SEARCH;
    const q = new PostQueue(buildQuery(s), s.media, fetcher, {}, () => {}, snoozes.hideSnoozed);
    await q.ensure(0);
    expect(idsOf(q)).toEqual([9, 7, 5, 3, 1]);
    expect(q.stats).toMatchObject({ snoozed: 5, blacklisted: 0 });
    // what is the highest id e621 sent is still the raw one: marking seen covers what is snoozed
    expect(q.rawMax).toBe(10);
  });

  it("counts new posts without the snoozed artist's (the pill)", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const s = DEFAULT_SEARCH;
    const fetcher = vi.fn<PageFetcher>(async (tags) => (tags.includes("id:>") ? e6Posts().slice(0, 4) : [makePost({ id: e6Id(0 + 1), tags: { artist: ["otter_artist"] } })]));
    const q = new PostQueue(buildQuery(s), s.media, fetcher, {}, () => {}, snoozes.hideSnoozed);
    await q.ensure(0);
    // 4 posts above what is loaded: ids 10 and 8 are the fox's
    expect((await q.countNewer(30)).count).toBe(2);
  });

  it("hides what is loaded in place when an artist is snoozed, and keeps the rest where it was", async () => {
    const s = DEFAULT_SEARCH;
    const onChange = vi.fn();
    const q = new PostQueue(buildQuery(s), s.media, async () => e6Posts(), {}, onChange, snoozes.hideSnoozed);
    await q.ensure(0);
    expect(idsOf(q)).toHaveLength(10);
    snoozes.getSnoozes().snooze("e6", "otter_artist");
    onChange.mockClear();
    q.rehide();
    expect(idsOf(q)).toEqual([10, 8, 6, 4, 2]);
    expect(q.stats.snoozed).toBe(5);
    expect(onChange).toHaveBeenCalledOnce();
    // nothing more to hide: nothing changes
    q.rehide();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("a saved first page is filtered too", () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const s = DEFAULT_SEARCH;
    const q = new PostQueue(buildQuery(s), s.media, async () => [], {}, () => {}, snoozes.hideSnoozed);
    q.seed(e6Posts().slice(0, 4), 10);
    expect(idsOf(q)).toEqual([9, 7]);
    expect(q.rawMax).toBe(10);
  });

  it("the first page kept for the next launch holds the snoozed artist's posts too, so a wake after that launch finds them: no refetch", async () => {
    const sn = snoozes.getSnoozes();
    sn.snooze("e6", "fox_artist");
    const s = DEFAULT_SEARCH;
    const first = new PostQueue(buildQuery(s), s.media, async () => e6Posts(), {}, () => {}, snoozes.hideSnoozed);
    await first.ensure(0);
    expect(idsOf(first)).toEqual([9, 7, 5, 3, 1]);
    const kept = first.headPosts(10);
    expect(kept.map((p) => Number(p.id))).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    // the next launch paints the kept page (still snoozed: left out)...
    const fetcher = vi.fn<PageFetcher>(async () => []);
    const next = new PostQueue(buildQuery(s), s.media, fetcher, {}, () => {}, snoozes.hideSnoozed);
    next.seed(kept, 10);
    expect(idsOf(next)).toEqual([9, 7, 5, 3, 1]);
    // ...and a wake puts the artist's posts back in place
    sn.wake("e6", "fox_artist");
    next.restore();
    expect(idsOf(next)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("the kept first page doesn't count a snoozed artist's new posts for the pill, but keeps them", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const s = DEFAULT_SEARCH;
    const q = new PostQueue(buildQuery(s), s.media, async () => e6Posts(), {}, () => {}, snoozes.hideSnoozed);
    q.seed(e6Posts().slice(5), 5); // ids 5..1 loaded
    const fresh = await q.freshHead();
    expect(fresh.posts).toHaveLength(10);
    // above 5: 10 (fox) 9 8 (fox) 7 6 (fox): two are not the sleeping artist's
    expect(fresh.newer.count).toBe(2);
  });

  it("the registry gives only Following's search the filter: the artist's page, Search and Favorites show them", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const r = feeds.createRegistry(() => async () => e6Posts());
    const f = r.get(following, env);
    const page = r.get({ ...following, tags: "fox_artist" }, env);
    await Promise.all([f.queue.ensure(0), page.queue.ensure(0)]);
    expect(idsOf(f.queue)).toEqual([9, 7, 5, 3, 1]);
    expect(idsOf(page.queue)).toHaveLength(10);
  });

  it("the registry hides in place when a snooze starts, and puts the posts back in place when it ends: no refetch, the same feed", async () => {
    const fetcher = vi.fn(async () => e6Posts());
    const r = feeds.createRegistry(() => fetcher);
    const f = r.get(following, env);
    const page = r.get({ ...following, tags: "fox_artist" }, env);
    await Promise.all([f.queue.ensure(0), page.queue.ensure(0)]);
    const calls = fetcher.mock.calls.length;
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    r.rehide();
    expect(idsOf(f.queue)).toEqual([9, 7, 5, 3, 1]);
    // the artist's own page is never touched
    expect(idsOf(page.queue)).toHaveLength(10);
    expect(r.get(following, env)).toBe(f);
    // a wake: they come back where their time puts them, with nothing asked of e621
    snoozes.getSnoozes().wake("e6", "fox_artist");
    r.rehide();
    expect(r.get(following, env)).toBe(f);
    expect(idsOf(f.queue)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(f.queue.stats.snoozed).toBe(0);
    expect(fetcher.mock.calls.length).toBe(calls);
    expect(r.get({ ...following, tags: "fox_artist" }, env)).toBe(page);
  });

  it("a snooze Undone at once is as if it never was: the same posts in the same order, snoozing again hides them again", async () => {
    const r = feeds.createRegistry(() => async () => e6Posts());
    const f = r.get(following, env);
    await f.queue.ensure(0);
    for (let i = 0; i < 3; i++) {
      snoozes.getSnoozes().snooze("e6", "otter_artist");
      r.rehide();
      expect(idsOf(f.queue)).toEqual([10, 8, 6, 4, 2]);
      snoozes.getSnoozes().wake("e6", "otter_artist");
      r.rehide();
      expect(idsOf(f.queue)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    }
  });

  it("only the woken artist's posts come back while another stays asleep", async () => {
    const r = feeds.createRegistry(() => async () => e6Posts());
    const f = r.get(following, env);
    await f.queue.ensure(0);
    snoozes.getSnoozes().snooze("e6", "otter_artist");
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    r.rehide();
    expect(idsOf(f.queue)).toEqual([]);
    snoozes.getSnoozes().wake("e6", "fox_artist");
    r.rehide();
    expect(idsOf(f.queue)).toEqual([10, 8, 6, 4, 2]);
    expect(f.queue.stats.snoozed).toBe(5);
  });

  it("a wake that hid nothing leaves the feed as it is", async () => {
    const r = feeds.createRegistry(() => async () => e6Posts());
    const f = r.get(following, env);
    await f.queue.ensure(0);
    r.rehide();
    expect(r.get(following, env)).toBe(f);
  });

  it("posts that loaded while snoozed come back after it ends too, even from a page that came later", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    const r = feeds.createRegistry(() => async () => e6Posts());
    const f = r.get(following, env);
    await f.queue.ensure(0);
    expect(idsOf(f.queue)).toEqual([9, 7, 5, 3, 1]);
    snoozes.getSnoozes().wake("e6", "fox_artist");
    r.rehide();
    expect(idsOf(f.queue)).toHaveLength(10);
  });
});

/** An inbox with `n` submissions, newest first, by Odd_One (odd ids) and Even_One (even ids). */
function inboxCall(n: number) {
  const at = (i: number) => `2026-11-29 23:${String(59 - i).padStart(2, "0")}:00.5+00`;
  return vi.fn(async (script: string, fields: Record<string, string>) => {
    if (script === "search") {
      return {
        rid: "r1",
        pages_count: "1",
        submissions: Array.from({ length: n }, (_, i) => ({ submission_id: String(1000 + i), unread_datetime: at(i) })).slice((Number(fields.page) - 1) * Number(fields.submissions_per_page)),
      };
    }
    return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id), { username: Number(id) % 2 ? "Odd_One" : "Even_One" })) };
  });
}
const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };

describe("Inkbunny's inbox", () => {
  const inbox = (call: ReturnType<typeof inboxCall>) =>
    new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, inbox: true, hide: snoozes.hideSnoozed });

  it("leaves the snoozed artist's submissions out, and the newest time is still the inbox's (marking seen covers them)", async () => {
    snoozes.getSnoozes().snooze("ib", "even_one");
    const q = inbox(inboxCall(6));
    await q.ensure(0);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1001, 1003, 1005]);
    expect(q.stats.snoozed).toBe(3);
    // 1000 is the newest in the inbox and the snoozed artist's
    expect(q.inboxTop).toBe("2026-11-29 23:59:00.500000");
  });

  it("an e621 artist of the same name doesn't snooze an Inkbunny one", async () => {
    snoozes.getSnoozes().snooze("e6", "even_one");
    const q = inbox(inboxCall(4));
    await q.ensure(0);
    expect(q.posts).toHaveLength(4);
    expect(q.stats.snoozed ?? 0).toBe(0);
  });

  it("hides what is loaded in place when an artist is snoozed", async () => {
    const q = inbox(inboxCall(6));
    await q.ensure(0);
    expect(q.posts).toHaveLength(6);
    snoozes.getSnoozes().snooze("ib", "Odd_One");
    q.rehide();
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1000, 1002, 1004]);
    expect(q.stats.snoozed).toBe(3);
  });

  it("the post the reader reached stays the reached one as posts above it go and come back (a late match must not take out a card in view)", async () => {
    const q = inbox(inboxCall(6));
    await q.ensure(0);
    const mark = () => (q as unknown as { mark: number }).mark;
    q.reached(4); // 1004 is on screen
    snoozes.getSnoozes().snooze("ib", "Odd_One"); // 1001, 1003, 1005 leave
    q.rehide();
    // 1004 is now the third card
    expect(q.posts[mark()].ib?.sub).toBe(1004);
    snoozes.getSnoozes().wake("ib", "Odd_One");
    q.restore();
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1000, 1001, 1002, 1003, 1004, 1005]);
    expect(q.posts[mark()].ib?.sub).toBe(1004);
  });

  it("a reached post that itself is hidden is stood for by the one before it", async () => {
    const q = inbox(inboxCall(6));
    await q.ensure(0);
    const mark = () => (q as unknown as { mark: number }).mark;
    q.reached(3); // 1003, an Odd_One's
    snoozes.getSnoozes().snooze("ib", "Odd_One");
    q.rehide();
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1000, 1002, 1004]);
    expect(q.posts[mark()].ib?.sub).toBe(1002);
  });

  it("Undo puts them back by inbox time, and asks Inkbunny for nothing", async () => {
    const call = inboxCall(6);
    const q = inbox(call);
    await q.ensure(0);
    const asked = call.mock.calls.length;
    snoozes.getSnoozes().snooze("ib", "Odd_One");
    q.rehide();
    expect(q.posts).toHaveLength(3);
    snoozes.getSnoozes().wake("ib", "Odd_One");
    expect(q.restore().map((p) => p.ib?.sub)).toEqual([1001, 1003, 1005]);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1000, 1001, 1002, 1003, 1004, 1005]);
    expect(q.stats.snoozed).toBe(0);
    expect(call.mock.calls.length).toBe(asked);
  });

  it("other feeds of Inkbunny's own (an artist's gallery) are not asked to hide", async () => {
    snoozes.getSnoozes().snooze("ib", "Odd_One");
    const q = ibFeeds.ibQueue({ kind: "artist", name: "Odd_One" }, { ratings: ALL, media: MEDIA, user: null }, [], () => {}, inboxCall(2) as never);
    await q.ensure(0);
    expect(q.posts).toHaveLength(2);
  });
});

describe("Both's Following", () => {
  it("leaves the snoozed artist out on each side, and sums what each left out", async () => {
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    snoozes.getSnoozes().snooze("ib", "Even_One");
    const s = DEFAULT_SEARCH;
    const e6Side = new PostQueue(buildQuery(s), s.media, async () => e6Posts(), {}, () => {}, snoozes.hideSnoozed);
    const call = inboxCall(6);
    const ibSide = new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, inbox: true, hide: snoozes.hideSnoozed });
    const q = new merge.MergedQueue("both:test", () => [
      { site: "e6", queue: e6Side, key: (p) => `0|${String(p.id).padStart(6, "0")}` },
      { site: "ib", queue: ibSide, key: (p) => `0|${p.ib?.inbox ?? ""}` },
    ]);
    for (let n = 0; n < 50 && !q.exhausted; n++) await q.ensure(q.posts.length);
    expect(q.posts.filter((p) => !p.ib).map((p) => Number(p.id)).sort((a, b) => b - a)).toEqual([9, 7, 5, 3, 1]);
    expect(q.posts.filter((p) => p.ib).map((p) => p.ib?.sub).sort()).toEqual([1001, 1003, 1005]);
    expect(q.stats.snoozed).toBe(8);

    // an artist snoozed now goes in place, on both sides
    snoozes.getSnoozes().snooze("e6", "otter_artist");
    q.rehide();
    expect(q.posts.filter((p) => !p.ib)).toHaveLength(0);
    expect(q.posts.filter((p) => p.ib)).toHaveLength(3);
  });

  it("an Undo puts the posts back among the shown ones in the merge's own order, and asks neither site for anything", async () => {
    const s = DEFAULT_SEARCH;
    const e6Fetch = vi.fn<PageFetcher>(async () => e6Posts());
    const e6Side = new PostQueue(buildQuery(s), s.media, e6Fetch, {}, () => {}, snoozes.hideSnoozed);
    const call = inboxCall(6);
    const ibSide = new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, inbox: true, hide: snoozes.hideSnoozed });
    const mk = () =>
      new merge.MergedQueue("both:test2", () => [
        { site: "e6", queue: e6Side, key: (p) => `0|${String(p.id).padStart(6, "0")}` },
        { site: "ib", queue: ibSide, key: (p) => `0|${p.ib?.inbox ?? ""}` },
      ]);
    const q = mk();
    for (let n = 0; n < 50 && !q.exhausted; n++) await q.ensure(q.posts.length);
    const before = q.posts.map((p) => p.id);
    const asked = e6Fetch.mock.calls.length + call.mock.calls.length;
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    snoozes.getSnoozes().snooze("ib", "Even_One");
    q.rehide();
    expect(q.posts.length).toBeLessThan(before.length);
    snoozes.getSnoozes().wake("e6", "fox_artist");
    snoozes.getSnoozes().wake("ib", "Even_One");
    q.restore();
    expect(q.posts.map((p) => p.id)).toEqual(before);
    expect(e6Fetch.mock.calls.length + call.mock.calls.length).toBe(asked);
  });
});

describe("an unfollow ends the snooze (owner, 2026-12-07)", () => {
  const row = { id: 1, tag_id: 1001, tag_name: "fox_artist", category: 1, created_at: "" };
  const start = async (unsubscribe: () => Promise<void>, list: () => unknown[] = () => [row]) => {
    const { createFollows } = await import("../follows");
    snoozes.getSnoozes(); // (listens for unfollows)
    const f = createFollows({ say: () => {}, signIn: () => {} }, { list: vi.fn(async () => list()), subscribe: vi.fn(), unsubscribe: vi.fn(unsubscribe) } as never);
    f.setAccount({ username: "me", apiKey: "k" }, "me", false);
    await f.ensure();
    return f;
  };

  it("an artist you stop following is woken once e621 has said yes, and their posts come back in place", async () => {
    const f = await start(async () => {});
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    snoozes.getSnoozes().snooze("e6", "otter_artist");
    f.setFollowed("fox_artist", false);
    await vi.waitFor(() => expect(f.store.get().changed).toBe(1));
    expect(snoozes.getSnoozes().until("e6", "fox_artist")).toBeNull();
    expect(snoozes.getSnoozes().until("e6", "otter_artist")).not.toBeNull();
  });

  it("an unfollow e621 refuses leaves the snooze (the follow is back)", async () => {
    const { E621Error } = await import("@/lib/e621/client");
    const f = await start(async () => void (await Promise.reject(new E621Error("no", 500))));
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    f.setFollowed("fox_artist", false);
    await vi.waitFor(() => expect(f.store.get().followed.has("fox_artist")).toBe(true));
    expect(snoozes.getSnoozes().until("e6", "fox_artist")).not.toBeNull();
  });

  it("a list read again that is short (or empty) wakes nobody: it isn't known to come whole", async () => {
    let rows: unknown[] = [row];
    const f = await start(async () => {}, () => rows);
    snoozes.getSnoozes().snooze("e6", "fox_artist");
    // (a read that came back without the follow: the shown list changes, the snooze doesn't)
    rows = [];
    f.store.set((x) => ({ ...x, followed: new Set<string>() }));
    await f.ensure();
    expect(f.store.get().followed.has("fox_artist")).toBe(false);
    expect(snoozes.getSnoozes().until("e6", "fox_artist")).not.toBeNull();
  });
});
