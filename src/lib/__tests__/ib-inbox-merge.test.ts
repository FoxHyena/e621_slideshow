import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { forget, list, remember } from "@/lib/ib/inboxMemory";
import { submission } from "./ib-fixtures";

/**
 * Following remembers the inbox: what the unread search once returned is mixed back in by inbox time, window by window,
 * with no request of its own (the search pages and `api_submissions` stay the only calls). A fake of the lane's calls.
 */
let ib: typeof import("@/lib/ib");
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ib = await import("@/lib/ib");
});

const USER = "some_one";
let ls: Map<string, string>;
interface Call {
  script: string;
  fields: Record<string, string>;
}
let calls: Call[];

/** the inbox time n minutes after a fixed morning, in Inkbunny's spelling; `N` the form the app keeps */
const T = (n: number) => `${new Date(Date.UTC(2026, 10, 1) + n * 60_000).toISOString().slice(0, 19).replace("T", " ")}.50+00`;
const N = (n: number) => `${T(n).slice(0, 19)}.500000`;

interface World {
  /** what the unread search lists, newest first */
  unread: { id: number; t: number }[];
  /** ids `api_submissions` no longer returns */
  gone: Set<number>;
  /** who made a submission (default Some_Artist) */
  artist: Map<number, string>;
}
let world: World;

const call = () =>
  vi.fn(async (script: string, fields: Record<string, string>) => {
    calls.push({ script, fields });
    if (script === "search") {
      const per = Number(fields.submissions_per_page);
      const page = Number(fields.page);
      const slice = world.unread.slice((page - 1) * per, page * per);
      return {
        rid: fields.rid ?? "rid1",
        pages_count: String(Math.ceil(world.unread.length / per)),
        submissions: slice.map((s) => ({ submission_id: String(s.id), unread_datetime: T(s.t) })),
      };
    }
    return {
      submissions: fields.submission_ids
        .split(",")
        .map(Number)
        .filter((id) => !world.gone.has(id))
        .map((id) => submission(id, { username: world.artist.get(id) ?? "Some_Artist" })),
    };
  });

const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };
const inbox = (fake: ReturnType<typeof call>, watching?: (a: string) => boolean | null) =>
  new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, fake as never), { ratings: ALL, media: MEDIA, rules: [], call: fake as never, inbox: true, memory: USER, watching });
const subs = (q: InstanceType<typeof ib.IbQueue>) => q.posts.map((p) => p.ib!.sub);
const remembered = (...rows: [number, number][]) => remember(USER, rows.map(([id, t]) => [String(id), T(t)] as const));
const detailCalls = () => calls.filter((c) => c.script === "submissions");

beforeEach(() => {
  calls = [];
  ls = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
    get length() {
      return ls.size;
    },
    key: (i: number) => [...ls.keys()][i] ?? null,
  });
  world = { unread: [], gone: new Set(), artist: new Map() };
  ib.resetIbCap();
});

describe("the inbox with memory", () => {
  it("remembers every id and time the unread search returns, once its details are in", async () => {
    world.unread = [{ id: 30, t: 300 }, { id: 20, t: 200 }];
    const q = inbox(call());
    await q.ensure(0);
    expect(list(USER)).toEqual([["30", N(300)], ["20", N(200)]]);
  });

  it("mixes remembered posts in by inbox time across two pages, and the rest in once the search is over", async () => {
    // 150 unread at even minutes 3000, 2998 ...; page 1 ends at 2802, page 2 runs 2800 down to 2702
    world.unread = Array.from({ length: 150 }, (_, i) => ({ id: 5000 + i, t: 3000 - 2 * i }));
    remembered([1, 3100], [2, 2999], [3, 2801], [4, 2751], [5, 2000], [6, 1000]);
    const q = inbox(call());
    await q.ensure(0);
    // page 1: the one above every unread post, the one between the first two; 2801 and below belong to later windows
    expect(subs(q).slice(0, 4)).toEqual([1, 5000, 2, 5001]);
    expect(q.posts).toHaveLength(102);
    expect(subs(q)).not.toContain(3);
    // page 2 is the last: 2801 sits above its first unread post (2800), 2751 amid them, and the tail comes in too
    await q.ensure(q.posts.length - 1);
    expect(q.exhausted).toBe(true);
    expect(subs(q).slice(102, 104)).toEqual([3, 5100]);
    expect(subs(q).slice(subs(q).indexOf(5124), subs(q).indexOf(5124) + 3)).toEqual([5124, 4, 5125]);
    expect(subs(q).slice(-2)).toEqual([5, 6]);
    expect(q.posts).toHaveLength(156);
    // newest inbox time first all the way, each remembered post stamped with its remembered time
    const times = q.posts.map((p) => p.ib!.inbox!);
    expect(times).toEqual([...times].sort().reverse());
    expect(q.posts.find((p) => p.ib!.sub === 3)!.ib!.inbox).toBe(N(2801));
    // two search pages and a details call for each, however many came back from memory
    expect(calls.filter((c) => c.script === "search")).toHaveLength(2);
  });

  it("shows the remembered posts when the unread inbox is empty (the feed isn't empty), and the top is theirs", async () => {
    remembered([10, 500], [11, 700], [12, 600]);
    const q = inbox(call());
    await q.ensure(0);
    expect(subs(q)).toEqual([11, 12, 10]);
    expect(q.exhausted).toBe(true);
    expect(q.inboxTop).toBe(N(700));
  });

  it("forgets a remembered id that api_submissions no longer returns", async () => {
    remembered([10, 500], [11, 700], [12, 600]);
    world.gone.add(12);
    const q = inbox(call());
    await q.ensure(0);
    expect(subs(q)).toEqual([11, 10]);
    expect(list(USER).map(([id]) => id)).toEqual(["11", "10"]);
  });

  it("keeps nothing newer than the cutoff after an expired search", async () => {
    world.unread = Array.from({ length: 150 }, (_, i) => ({ id: 5000 + i, t: 3000 - 2 * i }));
    remembered([1, 3100]);
    let expired = false;
    const base = call();
    const fake = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "search" && fields.rid && fields.page === "2" && !expired) {
        expired = true;
        // another tab remembered a post newer than anything this feed had when it began
        remembered([77, 3500]);
        throw new ib.IbError("expired", "rid", 4);
      }
      return base(script, fields);
    });
    const q = inbox(fake as never);
    await q.ensure(0);
    expect(q.inboxTop).toBe(N(3100));
    await q.ensure(95);
    await q.ensure(q.posts.length - 1);
    await q.ensure(q.posts.length - 1);
    expect(expired).toBe(true);
    expect(subs(q)).not.toContain(77);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(q.posts.length);
    expect(q.posts).toHaveLength(151);
    expect(q.inboxTop).toBe(N(3100));
  });

  it("shows a post that is both unread and remembered once, with the unread time, and remembers the newer time", async () => {
    world.unread = [{ id: 30, t: 900 }, { id: 20, t: 800 }];
    remembered([30, 100], [40, 850]);
    const q = inbox(call());
    await q.ensure(0);
    expect(subs(q)).toEqual([30, 40, 20]);
    expect(q.posts[0].ib!.inbox).toBe(N(900));
    expect(list(USER).find(([id]) => id === "30")![1]).toBe(N(900));
    expect(detailCalls().flatMap((c) => c.fields.submission_ids.split(",")).filter((id) => id === "30")).toHaveLength(1);
  });

  it("drops a remembered post of an artist you stopped watching, and forgets it, but not one that is still unread", async () => {
    world.unread = [{ id: 30, t: 900 }];
    world.artist.set(30, "Gone_Artist");
    world.artist.set(40, "Gone_Artist");
    remembered([40, 800], [41, 700]);
    const q = inbox(call(), (a) => a.toLowerCase() !== "gone_artist");
    await q.ensure(0);
    expect(subs(q)).toEqual([30, 41]);
    expect(list(USER).map(([id]) => id)).toEqual(["30", "41"]);
  });

  it("shows them while the watch list isn't known, and drops them when it comes (pruneUnwatched)", async () => {
    world.artist.set(40, "Gone_Artist");
    remembered([40, 800], [41, 700]);
    let known: boolean | null = null;
    const q = inbox(call(), (a) => (known === null ? null : a.toLowerCase() !== "gone_artist"));
    await q.ensure(0);
    expect(subs(q)).toEqual([40, 41]);
    known = true;
    q.pruneUnwatched();
    expect(subs(q)).toEqual([41]);
    expect(list(USER).map(([id]) => id)).toEqual(["41"]);
  });

  it("asks api_submissions for at most 100 ids a call when a window holds more", async () => {
    remembered(...Array.from({ length: 250 }, (_, i) => [100 + i, 100 + i] as [number, number]));
    const q = inbox(call());
    await q.ensure(0);
    expect(detailCalls().map((c) => c.fields.submission_ids.split(",").length)).toEqual([100, 100, 50]);
    expect(q.posts).toHaveLength(250);
    expect(subs(q)[0]).toBe(349);
  });

  it("adds nothing when there is no memory to read (a guest's or another feed's queue)", async () => {
    world.unread = [{ id: 30, t: 900 }];
    remembered([40, 800]);
    const fake = call();
    const plain = new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, fake as never), { ratings: ALL, media: MEDIA, rules: [], call: fake as never, inbox: true });
    await plain.ensure(0);
    expect(subs(plain)).toEqual([30]);
    forget(USER, ["40"]);
  });
});
