import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { BRIDGE_WAIT_MS, lookupMatches, resetBridgeMemo, bridgeSubmission, within } from "@/lib/ib/bridgeFeed";
import { IbQueue } from "@/lib/ib/queue";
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

describe("what a visit knows of a post's twin (kept, asked once)", () => {
  it("a match and a clean miss are kept: the second ask costs no request", async () => {
    const spy = e621Has((h) => h === hex(100));
    const [a, b] = [ibPost(1), ibPost(2)];
    const first = await lookupMatches([a, b], { lane: "page" });
    expect([...first.keys()]).toEqual([a.id]);
    expect(spy).toHaveBeenCalledTimes(1);
    const again = await lookupMatches([a, b]);
    expect([...again.keys()]).toEqual([a.id]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("asks in the page lane unless told otherwise, and never raw", async () => {
    const spy = e621Has(() => false);
    await lookupMatches([ibPost(3)]);
    expect(spy.mock.calls[0].slice(-1)[0]).toBe("page");
    resetBridgeMemo();
    await lookupMatches([ibPost(3)], { lane: "bg" });
    expect(spy.mock.calls[1].slice(-1)[0]).toBe("bg");
  });

  it("a lookup that failed is not kept as 'not on e621': it is asked again", async () => {
    const spy = vi.spyOn(client, "searchPosts").mockRejectedValueOnce(new Error("e621 down"));
    const p = ibPost(4);
    expect((await lookupMatches([p])).size).toBe(0);
    spy.mockImplementation(async (q) => md5Of(q).map((h) => e6Post(9100, h)));
    expect((await lookupMatches([p])).size).toBe(1);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("another e621 account starts afresh (its favorite flag is that account's)", async () => {
    const spy = e621Has((h) => h === hex(500));
    const p = ibPost(5);
    await lookupMatches([p]);
    session.creds = { username: "someone", apiKey: "k" };
    await lookupMatches([p]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("an abort throws, even when everything is kept", async () => {
    e621Has(() => false);
    const p = ibPost(6);
    await lookupMatches([p]);
    const ctl = new AbortController();
    ctl.abort();
    await expect(lookupMatches([p], { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("an Inkbunny post with no usable hash costs no request", async () => {
    const spy = e621Has(() => true);
    const bare = ibPost(7);
    bare.ib = { ...bare.ib!, md5: undefined };
    expect((await lookupMatches([bare])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("a post with no hash yet (blocked for guests) is asked once a sign-in brings its file", async () => {
    const spy = e621Has((h) => h === hex(100));
    const blocked = ibPost(1);
    blocked.ib = { ...blocked.ib!, md5: undefined };
    expect((await lookupMatches([blocked])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    // signed in to Inkbunny: the same submission now has its file and hash
    const shown = ibPost(1);
    expect([...(await lookupMatches([shown])).keys()]).toEqual([shown.id]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("a whole submission: every page in one request", () => {
  it("page 2 of 3 carries its own e621 post; the post holds the first page's", async () => {
    const spy = e621Has((h) => h === hex(900) || h === hex(902));
    const post = ibPost(9, 3);
    const joined = await bridgeSubmission(post);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(asked[0]).toEqual([hex(900), hex(901), hex(902)]);
    expect(joined.ib!.e6Id).toBe(9000 + 0x384);
    expect(joined.ib!.pages!.map((p) => p.ib!.e6Id ?? null)).toEqual([9000 + 0x384, null, 9000 + 0x386]);
  });

  it("only a later page matching still joins that page", async () => {
    e621Has((h) => h === hex(1002));
    const joined = await bridgeSubmission(ibPost(10, 3));
    expect(joined.ib!.e6Id).toBeUndefined();
    expect(joined.ib!.pages![2].ib!.e6Id).toBeDefined();
  });

  it("no match gives the post itself", async () => {
    e621Has(() => false);
    const post = ibPost(11);
    expect(await bridgeSubmission(post)).toBe(post);
  });
});

describe("within: a slow answer is left behind and joins when it comes", () => {
  it("answers in time; late carries on; a failure is no answer", async () => {
    vi.useFakeTimers();
    const slow = new Promise<number>((r) => setTimeout(() => r(7), 100));
    const seen: number[] = [];
    const p = within(slow, 50, (v) => seen.push(v));
    await vi.advanceTimersByTimeAsync(50);
    expect(await p).toEqual({ late: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toEqual([7]);
    expect(await within(Promise.resolve(1), 50)).toEqual({ late: false, value: 1 });
    expect(await within(Promise.reject(new Error("x")), 50)).toEqual({ late: false, value: null });
  });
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
const queue = (call: ReturnType<typeof inkbunny>, bridge: IbQueueBridge | undefined, rules = parseBlacklist(""), ratings = ALL) =>
  new IbQueue("q", async () => ({ username: "x" }), { ratings, media: MEDIA, rules, call: call as never, bridge });
type IbQueueBridge = (posts: Post[], signal: AbortSignal) => Promise<ReadonlyMap<PostId, Post>>;

describe("IbQueue with the bridge (matched posts gain e621's tags for the blacklist)", () => {
  const posts = [ibPost(21), ibPost(22), ibPost(23)];

  it("a matched post is hidden by an e621 tag on the blacklist; the others stay (O-S3a.1)", async () => {
    e621Has((h) => h === hex(2200), { general: ["gore"], artist: ["someone_else"] });
    const q = queue(inkbunny(posts), (p, signal) => lookupMatches(p, { signal }), parseBlacklist("gore"));
    await q.ensure(0);
    expect(q.posts.map((p) => p.ib!.sub)).toEqual([21, 23]);
    expect(q.stats.blacklisted).toBe(1);
  });

  it("a matched post keeps Inkbunny's id and gains the e621 post's id and heart state (O-S3a.2)", async () => {
    e621Has((h) => h === hex(2100), { general: ["fox"] }, { stats: { score: { up: 1, down: 0, total: 1 }, fav_count: 42, is_favorited: true } });
    const q = queue(inkbunny(posts), (p, signal) => lookupMatches(p, { signal }));
    await q.ensure(0);
    const first = q.posts.find((p) => p.ib!.sub === 21)!;
    expect(first.id).toBe(ibKey(21, 0));
    expect(first.ib!.e6Id).toBe(9000 + 0x834);
    expect(first.ib!.e6Stats).toEqual({ faved: true, favs: 42, reader: null });
    expect(q.posts.find((p) => p.ib!.sub === 22)!.ib!.e6Id).toBeUndefined();
  });

  it("e621 failing never holds the feed: the posts come, unbridged", async () => {
    const q = queue(inkbunny(posts), async () => {
      throw new Error("e621 down");
    });
    await q.ensure(0);
    expect(q.posts).toHaveLength(3);
    expect(q.error).toBeNull();
  });

  it("no bridge, no lookup", async () => {
    const spy = e621Has(() => true);
    const q = queue(inkbunny(posts), undefined);
    await q.ensure(0);
    expect(q.posts).toHaveLength(3);
    expect(spy).not.toHaveBeenCalled();
  });

  // a page as long as a screen and more: the reader is at the top, so the far end is past where they have got to
  const long = Array.from({ length: 30 }, (_, i) => ibPost(101 + i));
  const subs = (q: IbQueue) => q.posts.map((p) => p.ib!.sub);

  it("a slow e621 is left behind after a second: the page shows without it (P3, was 4 s)", async () => {
    vi.useFakeTimers();
    e621Has(() => false);
    const slow: IbQueueBridge = (p, signal) => new Promise((resolve, reject) => setTimeout(() => lookupMatches(p, { signal }).then(resolve, reject), 6000));
    const q = queue(inkbunny(posts), slow);
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(BRIDGE_WAIT_MS - 50);
    expect(q.posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(subs(q)).toEqual([21, 22, 23]);
  });

  it("a late match never takes a post from under the reader; past where they are, a blacklisted one goes (P3, late adopt)", async () => {
    vi.useFakeTimers();
    // one near the top (index 1), one at the far end (index 28)
    e621Has((h) => h === hex(10200) || h === hex(12900), { general: ["gore"] });
    const slow: IbQueueBridge = (p, signal) => new Promise((resolve, reject) => setTimeout(() => lookupMatches(p, { signal }).then(resolve, reject), 6000));
    const q = queue(inkbunny(long), slow, parseBlacklist("gore"));
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(BRIDGE_WAIT_MS + 1);
    await done;
    expect(q.posts).toHaveLength(30);
    // the first screen shows two cards (FeedView tells the queue the furthest one on screen)
    q.reached(1);
    await vi.advanceTimersByTimeAsync(6000);
    // the one in view stays, now with its e621 twin; the far one goes, and nothing before it moved
    expect(subs(q)).toHaveLength(29);
    expect(subs(q).slice(0, 3)).toEqual([101, 102, 103]);
    expect(subs(q)).not.toContain(129);
    expect(q.posts[1].ib!.e6Id).toBeDefined();
    expect(q.stats.blacklisted).toBe(1);
  });

  it("a late match that e621 rates stricter is held to your ratings, past the reader only", async () => {
    vi.useFakeTimers();
    e621Has((h) => h === hex(10200) || h === hex(12900), { general: ["fox"] }, { rating: "e" });
    const slow: IbQueueBridge = (p) => new Promise((resolve, reject) => setTimeout(() => lookupMatches(p).then(resolve, reject), 6000));
    const q = queue(inkbunny(long), slow, parseBlacklist(""), { s: true, q: true, e: false });
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(BRIDGE_WAIT_MS + 1);
    await done;
    expect(q.posts).toHaveLength(30);
    q.reached(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(subs(q)).toContain(102);
    expect(subs(q)).not.toContain(129);
    expect(q.stats.rated).toBe(1);
  });

  it("a feed cancelled meanwhile doesn't adopt a late match", async () => {
    vi.useFakeTimers();
    e621Has(() => true);
    // a bridge that answers whatever happened meanwhile: only the queue's own guard keeps the match out
    const slow: IbQueueBridge = (p) => new Promise((resolve, reject) => setTimeout(() => lookupMatches(p).then(resolve, reject), 6000));
    const q = queue(inkbunny(posts), slow);
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(4001);
    await done;
    q.cancel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(q.posts.every((p) => p.ib!.e6Id === undefined)).toBe(true);
  });
});

describe("a match that lands in the gap between the cap and the page push", () => {
  it("is applied once the page's posts are pushed: a blacklisted twin does not slip through (follow-up batch 2)", async () => {
    vi.useFakeTimers();
    e621Has((h) => h === hex(2200), { general: ["gore"] });
    // the bridge answers on a timer that sits right behind the cap's own: both fire in one synchronous run, so the answer
    // settles in the same microtask drain that reports "late" and before the page is pushed
    const page = [ibPost(21), ibPost(22), ibPost(23)];
    const found = await lookupMatches(page);
    const gap: IbQueueBridge = () =>
      new Promise((resolve) => {
        queueMicrotask(() => setTimeout(() => resolve(found), BRIDGE_WAIT_MS));
      });
    const q = queue(inkbunny(page), gap, parseBlacklist("gore"));
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(0);
    vi.advanceTimersByTime(BRIDGE_WAIT_MS);
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(q.posts.map((p) => p.ib!.sub)).toEqual([21, 23]);
    expect(q.stats.blacklisted).toBe(1);
  });
});

describe("a cancelled refill does not touch the next one's landing (review round 1)", () => {
  it("cancel then ensure while the old refill still bridges: the new page's gap match is still held until its push", async () => {
    vi.useFakeTimers();
    e621Has((h) => h === hex(2200), { general: ["gore"] });
    const page = [ibPost(21), ibPost(22), ibPost(23)];
    const found = await lookupMatches(page);
    let calls = 0;
    // the first refill's bridge never answers; the second's answers in the cap's own microtask turn
    const bridge: IbQueueBridge = () =>
      ++calls === 1
        ? new Promise(() => {})
        : new Promise((resolve) => {
            queueMicrotask(() => setTimeout(() => resolve(found), BRIDGE_WAIT_MS));
          });
    const q = queue(inkbunny(page), bridge, parseBlacklist("gore"));
    void q.ensure(0);
    await vi.advanceTimersByTimeAsync(0);
    q.cancel();
    const done = q.ensure(0);
    await vi.advanceTimersByTimeAsync(0);
    // the old refill's cap fires first (it was registered first) and its `finally` runs inside the new refill
    vi.advanceTimersByTime(BRIDGE_WAIT_MS);
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(q.posts.map((p) => p.ib!.sub)).toEqual([21, 23]);
  });
});

describe("what a bridged post shows of its artist, and what the blacklist reads", () => {
  it("only the Inkbunny artist is credited; e621's artist tags stay for the blacklist (O-S3a.3)", async () => {
    e621Has((h) => h === hex(3100), { general: ["fox"], artist: ["e6_name", "second"] });
    const q = queue(inkbunny([ibPost(31)]), (p, signal) => lookupMatches(p, { signal }));
    await q.ensure(0);
    const p = q.posts[0];
    expect(p.tags.artist).toEqual(["some_artist", "e6_name", "second"]);
    expect(artists(p)).toEqual(["some_artist"]);
    // an e621 artist on the blacklist hides it
    expect(blacklistedBy(parseBlacklist("second"), p, {})).not.toBeNull();
    // `ib:` is by the Inkbunny artist alone
    expect(blacklistedBy(parseBlacklist("ib:e6_name"), p, {})).toBeNull();
    expect(blacklistedBy(parseBlacklist("ib:Some_Artist"), p, {})).not.toBeNull();
  });
});
