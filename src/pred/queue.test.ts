import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, e6Number } from "@/lib/ib/ids";
import { parseBlacklist } from "@/lib/query/blacklist";
import { emptyKept, type Kept } from "@/lib/recommend/pred/memory";
import { askFor, ASK_MAX, firstDay } from "@/lib/recommend/pred/twins";
import { RecommendedQueue } from "@/lib/recommend/stream";
import { PredListQueue, PredQueue, type QueueArgs } from "./queue";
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
  return { fetch, args, pred: (k: Kept = kept) => new PredQueue(k, () => no, votes, null, ...args) };
}

describe("Pred mode's queue", () => {
  it("with nothing kept and no twins, asks the same and orders the same as today's", async () => {
    const found = Array.from({ length: 40 }, (_, i) => post(i + 1, i % 3 ? ["fox"] : ["fox", "solo"], { created_at: new Date(NOW - i * 7e6).toISOString() }));
    const [a, b] = [make({ found }), make({ found })];
    const [today, pred] = [new RecommendedQueue(...a.args), b.pred()];
    await Promise.all([today.ensure(), pred.ensure()]);
    expect([today.error, pred.error]).toEqual([null, null]);
    expect(ids(today)).toHaveLength(40);
    expect(ids(pred)).toEqual(ids(today));
    expect(b.fetch.mock.calls).toEqual(a.fetch.mock.calls);
  });

  it("leaves out what was seen or said no to, and young posts not rated safe", async () => {
    const kept: Kept = { ...emptyKept("e"), seen: { 1: NOW }, no: { 2: { at: NOW, feats: [] } } } as never;
    const q = make({ found: [post(1), post(2), post(3), post(4, ["fox", "young"], { rating: "e" }), post(5, ["fox", "young"], { rating: "s" })] }).pred(kept);
    await q.ensure();
    expect(ids(q).sort()).toEqual([3, 5]);
  });

  it("asks for twins' posts in the feed's window, and passes them through every filter", async () => {
    const votes: Vote[] = [[10, 2, today - 1], [11, 1, today - 1], [12, 1, today - 1], [13, 1, today - 1], [14, 1, today - 1], [15, 9, today - 30]];
    const m = make({
      votes,
      muted: ["bird"],
      blacklist: "gore",
      kept: { ...emptyKept("e"), seen: { 13: NOW } } as never,
      twinPosts: [post(10, ["cat"]), post(11, ["bird"]), post(12, ["gore"]), post(13, ["cat"]), post(14, ["young"], { rating: "q" })],
    });
    const q = m.pred();
    await q.ensure();
    const asked = m.fetch.mock.calls.map((c) => c[0]).filter((s) => s.includes("id:"));
    expect(asked).toEqual(["date:>=7_days_ago score:>=5 id:10,11,12,13,14"]);
    expect(ids(q).sort((a, b) => a - b)).toEqual([1, 2, 3, 10]);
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

  it("played back from its ids, leaves out what became young, and the no's", async () => {
    const kept = { ...emptyKept("e"), no: { 1: { at: NOW, feats: [] } } };
    const filter = { media: { image: true, gif: true, video: true }, rules: [], ctx: {} } as never;
    const q = new PredListQueue(kept, [1, 2, 3], async () => [post(1), post(2, ["fox", "young"], { rating: "e" }), post(3)], filter);
    await q.ensure(0);
    expect(ids(q)).toEqual([3]);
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
