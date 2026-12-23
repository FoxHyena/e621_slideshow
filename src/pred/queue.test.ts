import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, e6Number } from "@/lib/ib/ids";
import { parseBlacklist } from "@/lib/query/blacklist";
import { emptyKept, type Kept } from "@/lib/recommend/pred/memory";
import type { LooksFit } from "@/lib/recommend/pred/model";
import { moodOf } from "@/lib/recommend/pred/mood";
import { askFor, ASK_MAX, firstDay } from "@/lib/recommend/pred/twins";
import { RecommendedQueue } from "@/lib/recommend/stream";
import { POPULAR } from "@/lib/recommend/pred/blend";
import { IdListQueue } from "@/lib/recommend/restore";
import { PredListQueue, PredQueue, type PredOptions, type QueueArgs } from "./queue";
import type { Vote } from "./twinSync";

const NOW = Date.now();
const today = Math.floor(NOW / 86_400_000);
const post = (id: number, tagList = ["fox"], over: object = {}) => makePost({ id: e6Id(id), tagList, ...over } as never);
const ids = (q: { posts: { id: unknown }[] }) => q.posts.map((p) => e6Number(p.id as never));
const WINDOW = "date:>=7_days_ago score:>=5 order:score";

function make({ kept = emptyKept("e"), votes = [] as Vote[], muted = [] as string[], blacklist = "", found = [post(1), post(2), post(3)], twinPosts = [] as ReturnType<typeof post>[], fail = false, no = {} as Kept["no"] } = {}) {
  const fetch = vi.fn(async (q: string) => {
    if (q.includes("id:")) {
      if (fail) throw new Error("down");
      return twinPosts;
    }
    return q.startsWith("~") ? found : [];
  });
  const args: QueueArgs = [
    [{ tag: "candidates", query: "~fox ~wolf", pages: 1 }, { tag: "popular", query: WINDOW, pages: 1 }],
    fetch,
    new Map([["fox", 1]]),
    { media: { image: true, gif: true, video: true }, rules: parseBlacklist(blacklist), ctx: {} } as unknown as QueueArgs[3],
    new Set(muted),
  ];
  return { fetch, args, pred: (k: Kept = kept, how: Partial<PredOptions> = {}) => new PredQueue({ kept: () => ({ ...k, no: { ...k.no, ...no } }), votes, looks: null, pinned: new Set(), ...how }, ...args) };
}

describe("Pred mode's queue", () => {
  it("with nothing kept and no twins, asks the same as today's and orders the same but for popularity, which counts less", async () => {
    const found = Array.from({ length: 40 }, (_, i) => post(i + 1, i % 3 ? ["fox"] : ["fox", "solo"], { created_at: new Date(NOW - i * 7e6).toISOString() }));
    const [a, b] = [make({ found }), make({ found })];
    const [fetch, w, filter, muted] = a.args.slice(1) as [QueueArgs[1], QueueArgs[2], QueueArgs[3], QueueArgs[4]];
    const [today, pred] = [new RecommendedQueue(a.args[0], fetch, w, filter, muted, undefined, null, null, POPULAR.week), b.pred()];
    await Promise.all([today.ensure(), pred.ensure()]);
    expect([today.error, pred.error]).toEqual([null, null]);
    expect(ids(today)).toHaveLength(40);
    expect(ids(pred)).toEqual(ids(today));
    expect(b.fetch.mock.calls).toEqual(a.fetch.mock.calls);
  });

  it("puts what fits you over what everyone favorites, where plain For You doesn't, and says so in its working", async () => {
    // the best fit is nobody's favorite; the most favorited fits about half as well as the rest
    const found = Array.from({ length: 21 }, (_, i) => post(i + 1, [`t${i}`, "fox"], { stats: { ...post(1).stats, fav_count: 10 * i }, created_at: new Date(NOW - 3600_000).toISOString() } as never));
    const learned = new Map(found.map((_, i) => [`t${i}`, i === 0 ? 5 : i === 20 ? 2.5 : 4 - i * 0.15]));
    const { args } = make({ found });
    const today = new RecommendedQueue(args[0], args[1], args[2], args[3], args[4], undefined, learned);
    const pred = new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set() }, args[0], args[1], args[2], args[3], args[4], undefined, learned);
    await Promise.all([today.ensure(), pred.ensure()]);
    expect(ids(today).indexOf(20 + 1)).toBeLessThan(ids(today).indexOf(1));
    expect(ids(pred).indexOf(20 + 1)).toBeGreaterThan(ids(pred).indexOf(1));
    expect(pred.inside()).toMatchObject({ quality: POPULAR.week, pred: { plain: 1 } });
    // Tune's slider still moves it
    // (the same share, however much later)
    const later = vi.spyOn(Date, "now").mockReturnValue(NOW + 20 * 86_400_000);
    pred.reweigh(2);
    later.mockRestore();
    expect(pred.inside()).toMatchObject({ quality: 2 * POPULAR.week, pred: { plain: 2 } });
  });

  it("applies the same ratings and blacklist to fresh and restored rankings in both modes", async () => {
    const found = [
      post(1, ["fox"], { rating: "s" }),
      post(2, ["fox"], { rating: "q" }),
      post(3, ["fox", "rain"], { rating: "s" }),
      post(4, ["fox"], { rating: "e" }),
    ];
    const m = make({ found, blacklist: "rain" });
    const filter = { ...m.args[3], ratings: { s: true, q: false, e: false } };
    m.args[3] = filter;
    const saved = [4, 3, 2, 1];
    const fetch = async () => found;
    const queues = [
      new RecommendedQueue(...m.args),
      m.pred(),
      new IdListQueue(saved, fetch, filter),
      new PredListQueue(() => emptyKept("e"), null, { ids: saved }, { muted: new Set() }, fetch, filter),
    ];
    for (const q of queues) {
      await q.ensure(0);
      expect(ids(q)).toEqual([1]);
      q.setRules(parseBlacklist("fox"));
      expect(ids(q)).toEqual([]);
    }
  });

  it("leaves out what was seen or said no to", async () => {
    const kept: Kept = { ...emptyKept("e"), seen: { 1: NOW }, no: { 2: { at: NOW, feats: [] } } } as never;
    const q = make({ found: [post(1), post(2), post(3), post(4, ["fox", "adult_focus"], { rating: "q" })] }).pred(kept);
    await q.ensure();
    expect(ids(q).sort()).toEqual([3, 4]);
  });

  it("asks for twins' posts in the feed's window, and passes them through every filter", async () => {
    const votes: Vote[] = [[10, 3, today - 1], [11, 2, today - 1], [12, 2, today - 1], [13, 2, today - 1], [14, 2, today - 1], [15, 9, today - 30], [16, 2, today - 1]];
    const m = make({
      votes,
      muted: ["bird"],
      blacklist: "gore",
      kept: { ...emptyKept("e"), seen: { 13: NOW } } as never,
      twinPosts: [post(10, ["cat"]), post(11, ["bird"]), post(12, ["gore"]), post(13, ["cat"]), post(14, ["adult_focus"], { rating: "q" }), post(16, ["cat"], { rating: "e" })],
    });
    m.args[3] = { ...m.args[3], ratings: { s: true, q: true, e: false } };
    const q = m.pred();
    await q.ensure();
    const asked = m.fetch.mock.calls.map((c) => c[0]).filter((s) => s.includes("id:"));
    expect(asked).toEqual(["date:>=7_days_ago score:>=5 id:10,11,12,13,14,16"]);
    expect(ids(q).sort((a, b) => a - b)).toEqual([1, 2, 3, 10, 14]);
  });

  it("goes on without them when their search fails", async () => {
    const q = make({ votes: [[10, 1, today]], fail: true }).pred();
    await q.ensure();
    expect(q.error).toBeNull();
    expect(ids(q)).toHaveLength(3);
  });

  it("a Not interested said while it's still searching counts in it", async () => {
    const no: Kept["no"] = {};
    const q = make({ no }).pred();
    no[2] = { at: NOW, feats: [] };
    await q.ensure();
    expect(ids(q).sort()).toEqual([1, 3]);
  });

  it("skips dismissed posts when replaying a saved ranking", async () => {
    const kept = { ...emptyKept("e"), no: { 1: { at: NOW, feats: [] } } };
    const filter = { media: { image: true, gif: true, video: true }, rules: [], ctx: {} } as never;
    let now: Kept = kept;
    const q = new PredListQueue(() => now, null, { ids: [1, 2, 3, 4] }, { muted: new Set() }, async () => [post(1), post(2, ["fox", "adult_focus"], { rating: "q" }), post(3), post(4)], filter);
    // said in another tab before this batch came
    now = { ...kept, no: { ...kept.no, 4: { at: NOW, feats: [] } } };
    await q.ensure(0);
    expect(ids(q)).toEqual([2, 3]);
  });

  it("gives twins who have earned less a smaller lift", async () => {
    const found = Array.from({ length: 30 }, (_, i) => post(i + 1, ["fox"], { stats: { score: { up: 1, down: 0, total: 1 }, fav_count: 10 + i, is_favorited: false } }));
    const known = { stats: { score: { up: 1, down: 0, total: 1 }, fav_count: 900, is_favorited: false } };
    const place = async (trust: number) => {
      const q = make({ found, votes: [[90, 6, today - 1]], twinPosts: [post(90, ["cat"], known)] }).pred(undefined, { trust });
      await q.ensure();
      return ids(q).indexOf(90);
    };
    expect(await place(0.1)).toBeGreaterThan(await place(1));
  });

  it("Undo doesn't put back what a blacklist line added since hides", async () => {
    const m = make({ found: [post(1), post(2, ["fox", "mud"]), post(3)] });
    const q = m.pred();
    await q.ensure();
    const id = e6Id(2);
    q.dismiss(id);
    q.setRules(parseBlacklist("mud"));
    q.undismiss(id);
    expect(ids(q)).not.toContain(2);
  });

  it("takes a post out and puts it back in its place", async () => {
    const q = make().pred();
    await q.ensure();
    const before = ids(q);
    q.dismiss(e6Id(before[1]));
    expect(ids(q)).toEqual([before[0], before[2]]);
    q.undismiss(e6Id(before[1]));
    expect(ids(q)).toEqual(before);
  });
});

describe("the mix, the reasons and the older posts", () => {
  const by = (id: number, artist: string, over: object = {}) => post(id, ["fox"], { tags: { general: ["fox"], artist: [artist] }, ...over });
  it("no more than two in twenty by one artist, unless pinned", async () => {
    const found = Array.from({ length: 40 }, (_, i) => by(i + 1, i > 35 ? "big" : `a${i}`));
    const most = async (pinned: string[]) => {
      const q = make({ found }).pred(undefined, { pinned: new Set(pinned) });
      await q.ensure();
      expect(q.posts).toHaveLength(40);
      return Math.max(...Array.from({ length: 21 }, (_, i) => q.posts.slice(i, i + 20).filter((p) => p.tags.artist![0] === "big").length));
    };
    expect(await most([])).toBeLessThanOrEqual(2);
    expect(await most(["big"])).toBeGreaterThan(2);
  });

  it("says when twins brought a post, and nothing for one that's here for its tags", async () => {
    const q = make({ votes: [[10, 6, today - 1]], twinPosts: [post(10, ["cat"])] }).pred();
    await q.ensure();
    const at = (id: number) => q.posts.find((p) => e6Number(p.id) === id)!;
    expect(q.why(at(10))).toEqual({ kind: "twins", tags: [] });
    expect(q.why(at(10))).toBe(q.why(at(10)));
    expect(q.why(at(1))).toBeNull();
  });

  const older = (seen: string[] = []) => (i: number) => {
    seen.push(String(i));
    return i > 1 ? null : [{ tag: "candidates", query: `~fox older${i}`, pages: 1 }, { tag: "popular", query: `older${i}`, pages: 1 }];
  };
  /** the week has 1 to 3; the weeks before it nothing; the months before 3 again and 20 to 21 */
  const long = () => {
    const m = make();
    const fetch = vi.fn(async (q: string) => (q === "~fox ~wolf" ? [post(1), post(2), post(3)] : q === "~fox older1" ? [post(3), post(20), post(21)] : []));
    m.args[1] = fetch;
    return { ...m, fetch };
  };

  it("goes on into older posts at the end, each once", async () => {
    const m = long();
    const q = m.pred(undefined, { older: older() });
    await RecommendedQueue.prototype.ensure.call(q);
    expect([ids(q).length, q.complete, q.exhausted]).toEqual([3, true, false]);
    expect(m.fetch.mock.calls.some((c) => c[0].includes("older"))).toBe(false);
    const first = ids(q);
    await q.ensure(2);
    expect(ids(q).slice(0, 3)).toEqual(first);
    expect(ids(q).slice(3).sort()).toEqual([20, 21]);
    await q.ensure(4);
    expect([q.exhausted, ids(q).length]).toEqual([true, 5]);
  });

  it("the older ones follow a blacklist line added since, a no and its undo, and a failed search can be tried again", async () => {
    const m = long();
    let down = true;
    const real = m.fetch.getMockImplementation()!;
    m.fetch.mockImplementation(async (q) => {
      if (q.includes("older") && down) throw new Error("down");
      return real(q);
    });
    const q = m.pred(undefined, { older: older() });
    await q.ensure(2);
    expect([q.error, ids(q).length]).toEqual(["down", 3]);
    down = false;
    q.retry();
    await q.ensure(2);
    expect(ids(q)).toHaveLength(5);
    const before = ids(q);
    q.dismiss(e6Id(20));
    expect(ids(q)).not.toContain(20);
    q.undismiss(e6Id(20));
    expect(ids(q)).toEqual(before);
    q.setRules(parseBlacklist("fox"));
    expect(ids(q)).toEqual([]);
  });

  it("without older posts to look for, it ends as today", async () => {
    const q = make().pred();
    await q.ensure(2);
    expect(q.exhausted).toBe(true);
  });
});

describe("older posts mixed in", () => {
  const DAY = 86_400_000;
  const at = (days: number) => ({ created_at: new Date(NOW - days * DAY).toISOString() });
  const fresh = Array.from({ length: 80 }, (_, i) => post(i + 1, ["fox", "new"], { ...at(1), tags: { general: ["fox"], artist: [`n${i}`] } }));
  const old = Array.from({ length: 60 }, (_, i) => post(100 + i, ["fox"], { ...at(900), tags: { general: i === 7 ? ["fox", "best"] : ["fox"], artist: [`o${i}`] } }));
  const open = async (how: Partial<PredOptions> = {}, down = false, few?: number) => {
    const fetch = vi.fn(async (q: string) => {
      if (q.startsWith("OLD") && down) throw new Error("down");
      return q === "OLD best" ? old.slice(0, few ?? 40) : q === "OLD artists" ? (few ? [] : old.slice(30)) : q.startsWith("~") ? fresh : [];
    });
    const { args } = make();
    const q = new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set(), old: { queries: ["OLD best", "OLD artists"], pages: 1 }, ...how }, args[0], fetch, new Map([["fox", 1]]), args[3], args[4], undefined, new Map([["fox", 1], ["best", 2]]));
    await q.ensure();
    return q;
  };
  const isOld = (id: number) => id >= 100;

  it("applies the user's ratings and blacklist to older candidates", async () => {
    const { args } = make({ blacklist: "rain" });
    args[1] = async (query) => query === "OLD best" ? [
      post(100, ["fox", "adult_focus"], { ...at(900), rating: "q" }),
      post(101, ["fox", "rain"], { ...at(900), rating: "q" }),
      post(102, ["fox"], { ...at(900), rating: "e" }),
    ] : fresh;
    args[3] = { ...args[3], ratings: { s: true, q: true, e: false } };
    const q = new PredQueue({ kept: () => emptyKept("e"), votes: [], looks: null, pinned: new Set(), old: { queries: ["OLD best"], pages: 1 } }, ...args);
    await q.ensure();
    expect(ids(q).filter(isOld)).toEqual([100]);
  });

  it("are three in ten, spread evenly, from the best of them on, and then whatever is left", async () => {
    const q = await open();
    const all = ids(q);
    expect(all).toHaveLength(140);
    for (let i = 0; i < 100; i += 10) expect(all.slice(i, i + 10).filter(isOld)).toHaveLength(3);
    expect(isOld(all[0])).toBe(false);
    expect(all.find(isOld)).toBe(107);
  });
  it("are fewer when only a few were found: the best of six isn't much", async () => {
    const all = ids(await open({}, false, 6));
    expect(all.slice(0, 30).some(isOld)).toBe(false);
    expect(all.filter(isOld)).toHaveLength(6);
  });
  it("leave what popularity counts for this week alone, and have their own", async () => {
    const q = await open();
    expect(q.inside()).toMatchObject({ quality: POPULAR.week, pred: { old: { quality: POPULAR.older } } });
  });
  it("whose search fails are left out, and the ranking goes on", async () => {
    const q = await open({}, true);
    expect([q.error, ids(q).length, ids(q).some(isOld)]).toEqual([null, 80, false]);
  });
  it("are looked for further while most of them are known", async () => {
    const page = (n: number) => Array.from({ length: 320 }, (_, i) => post(1000 * n + i, ["fox"], at(900)));
    const asked: number[] = [];
    const run = async (known: number) => {
      asked.length = 0;
      const { args } = make();
      const fetch = vi.fn(async (q: string, n: number) => (q === "OLD best" ? (asked.push(n), page(n)) : q.startsWith("~") ? fresh : []));
      const seen = Object.fromEntries(Array.from({ length: known }, (_, n) => page(n + 1).map((p) => [e6Number(p.id), [Date.now(), 5, 0]])).flat());
      const q = new PredQueue({ kept: () => ({ ...emptyKept("e"), seen: seen as unknown as Kept["seen"] }), votes: [], looks: null, pinned: new Set(), old: { queries: ["OLD best"], pages: 6, enough: { pages: 2, posts: 150 } } }, args[0], fetch, new Map([["fox", 1]]), args[3], args[4]);
      await q.ensure();
      expect(q.error).toBeNull();
      return [...asked];
    };
    expect(await run(0)).toEqual([1, 2]);
    expect(await run(3)).toEqual([1, 2, 3, 4]);
    expect(await run(6)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("seen or said no to stay out", async () => {
    const q = await open({ kept: () => ({ ...emptyKept("e"), no: { 107: 1 } as unknown as Kept["no"], seen: { 108: [Date.now(), 3, 1] } as Kept["seen"] }) });
    expect(ids(q)).not.toContain(107);
    expect(ids(q)).not.toContain(108);
    expect(ids(q).filter(isOld)).toHaveLength(58);
  });
  it("aren't plain For You's picks when the two are compared", async () => {
    const q = await open({ coin: () => false });
    expect([...q.teams!].filter(([id, t]) => isOld(id) && t === "today")).toEqual([]);
    expect(ids(q).some(isOld)).toBe(true);
  });
  it("keep their share when tonight's mood moves what's below", async () => {
    const q = await open();
    const before = ids(q);
    expect(q.feel(moodOf(Array.from({ length: 12 }, (_, i) => ({ feats: ["n5", "o3"], said: i % 3 ? ("long" as const) : null, fav: false }))))).toBe(true);
    expect(ids(q)).not.toEqual(before);
    expect([...ids(q)].sort()).toEqual([...before].sort());
    const there = ids(q).slice(40, 100).filter(isOld).length;
    expect(there).toBeGreaterThanOrEqual(12);
    expect(there).toBeLessThanOrEqual(24);
  });
});

describe("a newer ranking going on from the list on show", () => {
  const list = (from: number, n: number, over: (i: number) => object = () => ({})) => Array.from({ length: n }, (_, i) => post(from + i, ["fox"], { tags: { general: ["fox"], artist: [`a${from + i}`] }, ...over(i) }));
  const ranked = async (found: ReturnType<typeof post>[], how: Partial<PredOptions> = {}, k = emptyKept("e")) => {
    const q = make({ found }).pred(k, how);
    await q.ensure();
    return q;
  };

  it("keeps what you've come near, in its order, and puts the rest after it without repeats", async () => {
    const was = await ranked(list(1, 40));
    const shown = ids(was);
    was.reached(5, 2);
    const next = await ranked(list(20, 60));
    const alone = ids(next);
    next.follow(was.head());
    // the sixth and two screens (of three at least) after it
    expect(ids(next).slice(0, 12)).toEqual(shown.slice(0, 12));
    expect(new Set(ids(next)).size).toBe(ids(next).length);
    expect(ids(next).slice(12)).toEqual(alone.filter((id) => !shown.slice(0, 12).includes(id)));
    // and it is still a list of its own: a post leaves it, comes back, and what's near stays put
    next.dismiss(e6Id(shown[1]));
    expect(ids(next)[1]).toBe(shown[2]);
    next.undismiss(e6Id(shown[1]));
    expect(ids(next)[1]).toBe(shown[1]);
    expect(next.matchFor(e6Id(shown[0]))).toBeDefined();
  });
  it("leaves out what you've seen since it began, and holds an artist to the limit across the join", async () => {
    let kept = emptyKept("e");
    const same = (i: number) => ({ tags: { general: ["fox"], artist: [i < 4 ? "one" : `x${i}`] } });
    const next = make({ found: list(100, 30, same) });
    const q = new PredQueue({ kept: () => kept, votes: [], looks: null, pinned: new Set() }, ...next.args);
    await q.ensure();
    kept = { ...kept, seen: { 110: [NOW, 1, 1] } };
    q.follow({ posts: list(1, 2, () => ({ tags: { general: ["fox"], artist: ["one"] } })), kinds: new Map([[1, "twins"]]) });
    expect(ids(q)).not.toContain(110);
    expect(ids(q).slice(2, 19).filter((id) => id < 104)).toEqual([]);
    expect(ids(q).filter((id) => id >= 100 && id < 104)).toHaveLength(4);
    expect(q.kinds.get(1)).toBe("twins");
  });
  it("scores what it kept for dev mode, each among its own, though this ranking left those out", async () => {
    const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
    const seen = [1, 2].map((id) => ({ ...post(id), created_at: id === 1 ? day(1) : day(900) }));
    const k = { ...emptyKept("e"), seen: { 1: [NOW, 2, 1], 2: [NOW, 2, 1] } } as ReturnType<typeof emptyKept>;
    const next = await ranked([...list(1, 2), ...list(100, 30, () => ({ created_at: day(3) }))], {}, k);
    expect(ids(next)).not.toContain(1);
    const share = next.inside().quality;
    next.follow({ posts: seen, kinds: new Map() });
    const x = next.inside();
    expect([1, 2].map((id) => x.pred!.parts.has(id))).toEqual([true, true]);
    expect(x.ranked.slice(0, 2).map((r) => x.pred!.old.has(r.post))).toEqual([false, true]);
    expect(x.pred!.parts.size).toBe(x.ranked.length);
    const values = [...x.pred!.parts.values()].map((p) => p.value);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    // the same each time it's asked, and an old one among them doesn't make this week's count as old
    expect(next.inside().pred!.parts).toBe(x.pred!.parts);
    next.reweigh(2);
    expect(next.inside().quality).toBe(2 * share);
    // with nothing new to go by, none of them is called old
    const none = await ranked([], {}, k);
    none.follow({ posts: seen, kinds: new Map() });
    const y = none.inside();
    expect(y.ranked.map((r) => y.pred!.old.has(r.post))).toEqual([false, false]);
    expect([...y.pred!.parts.values()].every((p) => Number.isFinite(p.value))).toBe(true);
  });
  it("while comparing, what was already near is nobody's pick, and every other post is one side's", async () => {
    const was = await ranked(list(1, 40));
    was.reached(3, 2);
    const next = await ranked(list(1, 60), { coin: (r) => r % 2 === 0 });
    const head = ids(was).slice(0, 10);
    next.follow(was.head());
    expect(ids(next).slice(0, 10)).toEqual(head);
    expect(head.some((id) => next.teams!.has(id))).toBe(false);
    expect(ids(next).slice(10).every((id) => next.teams!.has(id))).toBe(true);
    const by = ids(next).slice(10, 30).map((id) => next.teams!.get(id));
    expect(Math.abs(by.filter((t) => t === "today").length - 10)).toBeLessThanOrEqual(5);
  });
  it("from nothing seen yet, is the newer one whole", async () => {
    const [was, next] = [await ranked(list(1, 10)), await ranked(list(50, 10))];
    const alone = ids(next);
    next.follow(was.head());
    expect(ids(next)).toEqual(alone);
  });
  it("a kept list hands over the same way, and leaves out what was muted or favorited since", async () => {
    const all = [post(1), post(2, ["fox", "hat"]), post(3, ["fox"], { stats: { ...post(3).stats, is_favorited: true } }), post(4), post(5)];
    const { args } = make();
    const open = async (fresh: boolean) => {
      const q = new PredListQueue(() => emptyKept("e"), null, { ids: [1, 2, 3, 4, 5], by: [[4, "try"]] }, { muted: new Set(["hat"]), fresh }, async () => all, args[3]);
      await q.ensure(0);
      return q;
    };
    expect(ids(await open(false))).toEqual([1, 3, 4, 5]);
    const q = await open(true);
    expect(ids(q)).toEqual([1, 4, 5]);
    expect(q.every()).toEqual([1, 2, 3, 4, 5]);
    q.reached(0, 1);
    const next = await ranked(list(50, 10));
    next.follow(q.head());
    expect(ids(next).slice(0, 3)).toEqual([1, 4, 5]);
    expect(next.kinds.get(4)).toBe("try");
  });
});

describe("tonight's mood in the list, and the comparison", () => {
  const found = Array.from({ length: 60 }, (_, i) => post(i + 1, ["fox"], { tags: { general: ["fox", i % 2 ? "scarf" : "hat"], artist: [`a${i}`] } }));
  const scarf = moodOf(Array.from({ length: 12 }, (_, i) => ({ feats: ["scarf"], said: i % 3 ? ("long" as const) : null, fav: false })));

  it("moves nothing at or above two screens past the furthest seen, and loses nothing", async () => {
    const q = make({ found }).pred();
    await q.ensure();
    const before = ids(q);
    q.reached(6, 4);
    q.reached(2, 4);
    expect(q.feel(scarf)).toBe(true);
    const after = ids(q);
    expect(after.slice(0, 15)).toEqual(before.slice(0, 15));
    expect(after).not.toEqual(before);
    expect([...after].sort((a, b) => a - b)).toEqual([...before].sort((a, b) => a - b));
    expect(q.moved).toBe(1);
    // the same mood again has nothing to move
    expect(q.feel(scarf)).toBe(false);
    q.reached(59, 4);
    expect(q.feel(moodOf([{ feats: ["hat"], said: "long", fav: true }]))).toBe(false);
  });

  it("weaves in plain For You's picks, says whose each is, and leaves the places alone", async () => {
    const m = make({ found, votes: [[90, 6, today - 1]], twinPosts: [post(90, ["cat"])] });
    const q = m.pred(undefined, { coin: (r) => r % 2 === 0 });
    const plain = new RecommendedQueue(...make({ found }).args);
    await Promise.all([q.ensure(), plain.ensure()]);
    expect(ids(q)).toHaveLength(61);
    // its picks come in its own order
    const its = (id: number) => q.teams!.get(id) === "today";
    const theirs = ids(q).filter(its);
    expect(theirs).toEqual(ids(plain).filter(its));
    expect(theirs.length).toBeGreaterThan(20);
    expect(its(90)).toBe(false);
    // as many places each
    expect([...q.teams!.values()].filter((t) => t === "pred")).toHaveLength(theirs.length);
    expect(q.feel(scarf)).toBe(false);
  });

  it("against itself without your looks: only where the two differ is anyone's, and with nothing learned that's nowhere", async () => {
    const coin = (r: number) => r % 2 === 0;
    const none = make({ found }).pred(undefined, { coin, against: "looks" });
    const plain = make({ found }).pred();
    await Promise.all([none.ensure(), plain.ensure()]);
    expect(ids(none)).toEqual(ids(plain));
    expect(none.teams!.size).toBe(0);

    const looks: LooksFit = { n: 400, nos: 0, long: [["scarf", 2]], pass: [], sure: { long: 1, pass: 1 } };
    const q = make({ found }).pred(undefined, { coin, against: "looks", looks });
    const seeing = make({ found }).pred(undefined, { looks });
    await Promise.all([q.ensure(), seeing.ensure()]);
    expect(ids(q)).toHaveLength(60);
    const of = (t: string) => ids(q).filter((id) => q.teams!.get(id) === t);
    // each side's picks come in its own order, as many each
    expect(of("looks")).toEqual(ids(seeing).filter((id) => of("looks").includes(id)));
    expect(of("blind")).toEqual(ids(plain).filter((id) => of("blind").includes(id)));
    expect(of("looks").length).toBeGreaterThan(10);
    expect(of("blind")).toHaveLength(of("looks").length);
    // what the other placed isn't here for your looks
    expect(of("blind").filter((id) => q.kinds.get(id) === "looks")).toEqual([]);
    expect(of("looks").some((id) => q.kinds.get(id) === "looks")).toBe(true);
    expect(q.feel(scarf)).toBe(false);

    // the older posts are woven the same way
    const old = Array.from({ length: 30 }, (_, i) => post(i + 101, ["fox"], { tags: { general: ["fox", i % 2 ? "scarf" : "hat"], artist: [`b${i}`] } }));
    const m = make({ found });
    m.args[1] = async (query) => (query === "older" ? old : query.startsWith("~") ? found : []);
    const on = m.pred(undefined, { coin, against: "looks", looks, older: (i) => (i ? null : [{ tag: "candidates", query: "older", pages: 1 }]) });
    await on.ensure();
    await on.ensure(59);
    expect(ids(on)).toHaveLength(90);
    const later = ids(on).slice(60).map((id) => on.teams!.get(id));
    expect(later.filter((t) => t === "looks").length).toBeGreaterThan(3);
    expect(later.filter((t) => t === "blind")).toHaveLength(later.filter((t) => t === "looks").length);

    // and a reload knows whose each was
    const saved = { looks: of("looks"), blind: of("blind") };
    const back = new PredListQueue(() => emptyKept("e"), looks, { ids: ids(q), teams: saved }, { muted: new Set() }, async () => found, m.args[3]);
    expect([...back.teams!].sort()).toEqual([...q.teams!].sort());
  });
});

describe("askFor", () => {
  it("stops at its most, 100 to a search", () => {
    const votes = Array.from({ length: 1000 }, (_, i) => [i + 1, 1, today] as Vote);
    const lists = askFor(votes, WINDOW, NOW);
    expect(lists).toHaveLength(ASK_MAX / 100);
    expect(lists.every((l) => l.split("id:")[1].split(",").length === 100)).toBe(true);
  });
  it("reads each kind of date term", () => {
    expect(firstDay("date:>=2_weeks_ago", NOW)).toBe(today - 15);
    expect(firstDay("date:month order:score", NOW)).toBe(today - 32);
    expect(firstDay("date:>=2026-01-02", NOW)).toBe(Math.floor(Date.parse("2026-01-02") / 86_400_000) - 1);
    expect(firstDay("rating:e", NOW)).toBe(0);
  });
});

describe("who made it", () => {
  it("an artist you follow comes up, one you snoozed goes down, in the next ranking and only there", async () => {
    const found = Array.from({ length: 40 }, (_, i) => post(i + 1, ["fox"], { tags: { general: ["fox"], artist: [`a${i}`] }, stats: { ...post(1).stats, fav_count: 400 - 10 * i } }));
    const by = (p: { tags: { artist?: string[] } }) => (p.tags.artist?.[0] === "a20" ? 0.2 : p.tags.artist?.[0] === "a3" ? -0.3 : 0);
    const plain = make({ found }).pred();
    const q = make({ found }).pred(undefined, { artist: by as never });
    await Promise.all([plain.ensure(), q.ensure()]);
    const at = (x: typeof q, id: number) => ids(x).indexOf(id);
    expect(at(q, 21)).toBeLessThan(at(plain, 21));
    expect(at(q, 4)).toBeGreaterThan(at(plain, 4));
    expect(q.inside().pred!.parts.get(21)).toMatchObject({ artist: 0.2 });
    expect(ids(q)).toHaveLength(40);
  });
});
