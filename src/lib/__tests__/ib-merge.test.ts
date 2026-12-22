import { describe, expect, it } from "vitest";
import type { Post } from "@/lib/e621/types";
import { emptyQueue, MergedQueue, type MergeChild } from "@/lib/ib/merge";
import { e6Id, ibKey, type PostId } from "@/lib/ib/ids";
import type { QueueCause, SlideQueue } from "@/lib/slideshow/queue";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

/** Both's merged feed (PLAN P8, P9; UX §10; O8.1, O9.1–O9.3 in the feed). */

/** A child whose posts come `page` at a time, in order; optionally it fails at its nth page. */
class Fake implements SlideQueue {
  posts: Post[] = [];
  exhausted = false;
  loading = false;
  error: string | null = null;
  cause: QueueCause | null = null;
  stats = { hidden: 0, blacklisted: 0 };
  query = "fake";
  pages = 0;
  asked = 0;
  constructor(
    private all: Post[],
    private page = 3,
    private failAt: number | null = null,
    readonly site?: "e6" | "ib",
  ) {}
  async ensure(index: number) {
    this.asked++;
    if (this.exhausted || this.error) return;
    if (this.posts.length - 1 - index > 10) return;
    await Promise.resolve();
    if (this.failAt !== null && this.pages === this.failAt) {
      this.error = "down";
      this.cause = "unreachable";
      return;
    }
    this.pages++;
    this.posts.push(...this.all.slice(this.posts.length, this.posts.length + this.page));
    if (this.posts.length >= this.all.length) this.exhausted = true;
  }
  remove(id: PostId) {
    this.posts = this.posts.filter((p) => p.id !== id);
  }
  patch(id: PostId, patch: Partial<Post>) {
    this.posts = this.posts.map((p) => (p.id === id ? { ...p, ...patch } : p));
  }
  retry() {}
  setRules() {}
}

const at = (n: number): string => `2026-11-${String(10 + n).padStart(2, "0")} 00:00:00.000000`;
const e6At = (id: number, day: number, md5 = `${id}`.padStart(32, "0")) => e6Post(id, md5, {}, { created_at: at(day) });
const ibAt = (sub: number, day: number, over = {}) => {
  const p = ibPost(sub, 1, over);
  p.ib = { ...p.ib!, created: at(day) };
  return p;
};
const keyOf = (p: Post) => (p.ib ? p.ib.created : p.created_at);
const merged = (e: SlideQueue, i: SlideQueue, opts: { restart?: () => void } = {}) =>
  new MergedQueue("both:test", (): MergeChild[] => [
    { site: "e6", queue: e, key: keyOf },
    { site: "ib", queue: i, key: keyOf },
  ], opts);

/** Ask for everything, as a screen scrolling to the end does. */
async function drain(q: MergedQueue, max = 500) {
  for (let n = 0; n < max && !q.exhausted && q.error === null; n++) await q.ensure(q.posts.length);
}

describe("O8.1: the merge emits in order, once each", () => {
  it("two children by key, newest first; an id from each lane appears once", async () => {
    const e = new Fake([e6At(5, 9), e6At(4, 6), e6At(3, 2)]);
    const i = new Fake([ibAt(9, 8), ibAt(8, 5), ibAt(7, 1)]);
    const q = merged(e, i);
    await drain(q);
    expect(q.posts.map((p) => (p.ib ? `i${p.ib.sub}` : `e${p.id}`))).toEqual(["e5", "i9", "e4", "i8", "e3", "i7"]);
    expect(q.exhausted).toBe(true);
    expect(q.posts.map((p) => p.id)).toEqual([...new Set(q.posts.map((p) => p.id))]);
  });

  it("waits for a child that has not loaded: a post it has yet to bring might rank first", async () => {
    const e = new Fake([e6At(5, 3), e6At(4, 2)], 1);
    // Inkbunny's first page is slow: nothing is emitted until its head is in
    let release!: () => void;
    const i = new Fake([ibAt(9, 9), ibAt(8, 1)], 1);
    const gate = new Promise<void>((r) => (release = r));
    const ensure = i.ensure.bind(i);
    i.ensure = async (n) => {
      await gate;
      return ensure(n);
    };
    const q = merged(e, i);
    const p = q.ensure(0);
    await new Promise((r) => setTimeout(r, 10));
    expect(q.posts).toEqual([]);
    release();
    await p;
    expect(q.posts[0].ib?.sub).toBe(9);
  });

  it("property: random sorted children, page sizes and failures give a non-increasing output, each input at most once", async () => {
    let seed = 20261130;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const int = (n: number) => Math.floor(rnd() * n);
    for (let trial = 0; trial < 300; trial++) {
      const make = (n: number, mk: (id: number, day: number) => Post, base: number) => {
        const days = Array.from({ length: n }, () => int(40)).sort((a, b) => b - a); // ties are fine
        return days.map((d, k) => mk(base + k, d));
      };
      const E = make(int(30), (id, d) => e6At(id + 1, d), 0);
      const I = make(int(30), (id, d) => ibAt(id + 1, d), 0);
      const failE = rnd() < 0.2 ? int(4) : null;
      const failI = rnd() < 0.2 ? int(4) : null;
      const q = merged(new Fake(E, 1 + int(7), failE), new Fake(I, 1 + int(7), failI));
      await drain(q);
      const keys = q.posts.map(keyOf);
      for (let k = 1; k < keys.length; k++) expect(keys[k] <= keys[k - 1], `trial ${trial}: ${keys[k]} after ${keys[k - 1]}`).toBe(true);
      const ids = q.posts.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      // without failures, everything comes once (these hashes are unique, so no twin is dropped)
      if (failE === null && failI === null) expect(ids.length).toBe(E.length + I.length);
      // a child that did not fail comes whole
      if (failE === null) expect(E.every((p) => ids.includes(p.id))).toBe(true);
      if (failI === null) expect(I.every((p) => ids.includes(p.id))).toBe(true);
      // what a failed child gave is a prefix of its list
      const gaveE = E.filter((p) => ids.includes(p.id)).length;
      expect(E.slice(0, gaveE).every((p) => ids.includes(p.id))).toBe(true);
    }
  });
});

describe("a failing site is a row, not an empty feed (O8.2)", () => {
  it("Inkbunny fails: e621's posts go on, and the failure names the site and its cause", async () => {
    const e = new Fake([e6At(5, 9), e6At(4, 6), e6At(3, 2)], 1);
    const i = new Fake([ibAt(9, 8)], 1, 0);
    const q = merged(e, i);
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(5), e6Id(4), e6Id(3)]);
    expect(q.error).toBeNull();
    expect(q.failures).toEqual([{ site: "ib", cause: "unreachable", message: "down" }]);
    expect(q.exhausted).toBe(true);
  });

  it("both fail with nothing shown: the feed has an error (the screen's own panel)", async () => {
    const q = merged(new Fake([e6At(5, 9)], 1, 0), new Fake([ibAt(9, 8)], 1, 0));
    await drain(q);
    expect(q.posts).toEqual([]);
    expect(q.error).toBe("down");
    expect(q.cause).toBe("unreachable");
  });

  it("a failed child's loaded posts still go out; later ones are missing, and nothing slots into what was shown", async () => {
    const e = new Fake([e6At(9, 9), e6At(8, 8), e6At(7, 7), e6At(6, 6)], 2);
    const i = new Fake([ibAt(5, 5), ibAt(4, 4)], 1, 1); // its second page fails
    const q = merged(e, i);
    await drain(q);
    const keys = q.posts.map(keyOf);
    expect([...keys].sort().reverse()).toEqual(keys);
    expect(q.failures.map((f) => f.site)).toEqual(["ib"]);
    expect(q.posts.some((p) => p.ib?.sub === 5)).toBe(true);
    expect(q.posts.some((p) => p.ib?.sub === 4)).toBe(false);
  });

  it("one side failed and the other has nothing: an error, never an empty feed that reads 'no favorites' (round 1)", async () => {
    const q = merged(new Fake([], 1, 0), new Fake([]));
    await drain(q);
    expect(q.posts).toEqual([]);
    expect(q.error).toBe("down");
    const r = merged(new Fake([]), new Fake([], 1, 0));
    await drain(r);
    expect(r.error).toBe("down");
  });

  it("a child whose ensure throws is a failed child, and the other's posts still come (round 1)", async () => {
    const bad = new Fake([e6At(1, 1)]);
    bad.ensure = () => Promise.reject(new Error("boom"));
    const q = merged(bad, new Fake([ibAt(9, 8)]));
    await drain(q);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([9]);
    expect(q.failures).toEqual([{ site: "e6", cause: "bug", message: "Something went wrong" }]);
  });

  it("a child that throws after the feed was cancelled is not a failed child (S4 merge review)", async () => {
    const slow = new Fake([e6At(1, 1)]);
    let reject!: (e: Error) => void;
    slow.ensure = () => new Promise<void>((_, r) => (reject = r));
    const q = merged(slow, new Fake([ibAt(9, 8)]));
    const asked = q.ensure(0);
    await Promise.resolve();
    q.cancel();
    reject(new Error("aborted"));
    await asked;
    expect(q.failures).toEqual([]);
  });

  it("a cancel mid-fill clears loading, and the next ensure loads posts (a feed nobody holds is cancelled, then shown again)", async () => {
    class Gated extends Fake {
      gate: Promise<void> | null = null;
      async ensure(index: number) {
        const g = this.gate;
        this.gate = null;
        if (g) await g;
        return super.ensure(index);
      }
      cancel() {
        this.loading = false;
      }
    }
    const slow = new Gated([e6At(1, 1)]);
    let release!: () => void;
    slow.gate = new Promise<void>((r) => (release = r));
    const q = merged(slow, new Fake([ibAt(9, 8)]));
    const asked = q.ensure(0);
    await Promise.resolve();
    expect(q.loading).toBe(true);
    q.cancel();
    expect(q.loading).toBe(false);
    release();
    await asked;
    expect(q.loading).toBe(false);
    await drain(q);
    expect(q.posts.length).toBeGreaterThan(0);
    expect(q.loading).toBe(false);
  });

  it("the hour's limit lifting resumes Inkbunny in place: what was shown stays, the new posts come after (principle 2)", async () => {
    class Capped extends Fake {
      allowed = 3;
      async ensure(index: number) {
        if (this.posts.length >= this.allowed && this.posts.length < this.total) {
          this.exhausted = true;
          this.cause = "cap";
          return;
        }
        return super.ensure(index);
      }
      constructor(private every: Post[]) {
        super(every, 3);
      }
      get total() {
        return this.every.length;
      }
      retry() {
        if (this.cause !== "cap") return;
        this.cause = null;
        this.exhausted = false;
        this.allowed = 99;
      }
    }
    const i = new Capped([ibAt(9, 30), ibAt(8, 29), ibAt(7, 28), ibAt(6, 27), ibAt(5, 26)]);
    let restarted = 0;
    const q = merged(new Fake([e6At(5, 3), e6At(4, 2)], 1), i, { restart: () => restarted++ });
    await drain(q);
    expect(q.failures).toMatchObject([{ site: "ib", cause: "cap" }]);
    const shown = q.posts.map((p) => p.id);
    expect(shown.length).toBeGreaterThan(0);
    q.lift("ib");
    await drain(q);
    expect(restarted).toBe(0);
    expect(q.failures).toEqual([]);
    expect(q.posts.slice(0, shown.length).map((p) => p.id)).toEqual(shown);
    expect(q.posts.length).toBe(shown.length + 2);
    expect(q.posts.slice(shown.length).map((p) => p.ib?.sub)).toEqual([6, 5]);
  });

  it("Inkbunny's cap is a row too, with no error", async () => {
    const i = new Fake([ibAt(9, 8)], 1);
    i.cause = "cap";
    const q = merged(new Fake([e6At(5, 9)], 1), i);
    await drain(q);
    expect(q.failures).toEqual([{ site: "ib", cause: "cap", message: "", resumeAt: null }]);
    expect(q.error).toBeNull();
  });

  it("retry starts the Both feed over (the screen's restart); it does not revive a child under what is being read", async () => {
    let restarted = 0;
    const q = merged(new Fake([e6At(5, 9)], 1), new Fake([], 1, 0), { restart: () => restarted++ });
    await drain(q);
    q.retry();
    expect(restarted).toBe(1);
    expect(q.failures).toHaveLength(1);
  });
});

describe("O9.1–O9.3 in the feed: twins dropped by the P9 rule, nothing wrongly dropped", () => {
  it("O9.1 · a single-page Inkbunny post whose file is a shown e621 post's is dropped, and the e621 post names it", async () => {
    // e621 first (newer), then its Inkbunny copy
    const e = new Fake([e6At(10, 9, hex(100))]);
    const i = new Fake([ibAt(1, 8)]); // hex(100) is its full hash
    const q = merged(e, i);
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(10)]);
    expect(q.dropped).toBe(1);
    expect(q.twinOf(e6Id(10))?.ib?.sub).toBe(1);
  });

  it("O9.1 · the Inkbunny copy comes first (newer): it is the one shown, and its e621 twin goes when the merge reaches it", async () => {
    const e = new Fake([e6At(11, 2), e6At(10, 1, hex(100))]);
    const i = new Fake([ibAt(1, 9)]);
    const q = merged(e, i);
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0), e6Id(11)]);
    expect(q.dropped).toBe(1);
    expect(q.posts[0].both?.id).toBe(e6Id(10)); // one heart for both, and "Also on e621"
  });

  it("O9.1 · which copy shows, and where, doesn't depend on how many posts have loaded (audit 2026-12-21)", async () => {
    const run = async (e6Page: number, ibPage: number) => {
      // Inkbunny's 7 is e621's 3 (posted there earlier); e621's 5 is Inkbunny's 6 (posted there later)
      const e = new Fake([e6At(5, 9, hex(600)), e6At(4, 6), e6At(3, 2, hex(700)), e6At(2, 1)], e6Page);
      const i = new Fake([ibAt(9, 8), ibAt(7, 7), ibAt(6, 0)], ibPage);
      const q = merged(e, i);
      await drain(q);
      return q.posts.map((p) => p.id);
    };
    const want = [e6Id(5), ibKey(9, 0), ibKey(7, 0), e6Id(4), e6Id(2)];
    for (const a of [1, 2, 3, 50]) for (const b of [1, 2, 3, 50]) expect(await run(a, b), `pages of ${a} and ${b}`).toEqual(want);
  });

  const multiAt = (sub: number, pages: number, day: number) => {
    const p = ibPost(sub, pages);
    p.ib = { ...p.ib!, created: at(day) };
    return p;
  };
  const cites = (id: number, day: number, src: string, md5 = hex(900000 + id)) => e6Post(id, md5, {}, { created_at: at(day), sources: [src] });

  it("O9.2 · a multi-page submission keeps its pages; its e621 copy (newer, the submission loaded) goes (owner 2026-12-01)", async () => {
    // hex(101) is page 2's: the e621 copy of a later page counts too
    const q = merged(new Fake([e6At(10, 9, hex(101))]), new Fake([multiAt(1, 3, 8)]));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0)]);
    expect(q.posts[0].ib?.pages).toHaveLength(3);
    expect(q.dropped).toBe(1);
  });

  it("O9.2 · the multi-page submission comes first: a later e621 copy of any page is dropped", async () => {
    const q = merged(new Fake([e6At(11, 2), e6At(10, 1, hex(102))]), new Fake([multiAt(1, 3, 9)]));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0), e6Id(11)]);
    expect(q.dropped).toBe(1);
  });

  it("O9.2 · an e621 copy shown before its multi-page submission was loaded stays (nothing shown is taken back), and so does the submission", async () => {
    // a page of one: when e621's copy is taken, Inkbunny's head is an older post, the submission (older still) not loaded yet
    const q = merged(new Fake([e6At(10, 5, hex(100))], 1), new Fake([ibAt(2, 4), multiAt(1, 3, 3)], 1));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(10), ibKey(2, 0), ibKey(1, 0)]);
    expect(q.dropped).toBe(0);
  });

  it("O9.3 · an e621 post whose source links to a single-page submission is its copy, whatever the bytes", async () => {
    for (const src of ["https://inkbunny.net/s/1", "inkbunny.net/s/1-p1-#pictop", "https://www.inkbunny.net/submissionview.php?id=1&page=1"]) {
      const q = merged(new Fake([cites(10, 9, src)]), new Fake([ibAt(1, 8)]));
      await drain(q);
      expect(q.posts.map((p) => p.id), src).toEqual([e6Id(10)]);
      expect(q.twinOf(e6Id(10))?.ib?.sub).toBe(1);
    }
  });

  it("O9.3 · the Inkbunny post went out before its e621 copy by source link was loaded: the copy is dropped, and the survivor carries its heart", async () => {
    const e6 = cites(10, 1, "https://inkbunny.net/s/1");
    e6.stats = { ...e6.stats, is_favorited: true, fav_count: 7 };
    // e621 a post at a time: the copy isn't in its buffer when the Inkbunny post is taken
    const q = merged(new Fake([e6At(11, 2), e6], 1), new Fake([ibAt(1, 9)]));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0), e6Id(11)]);
    expect(q.posts[0].both).toEqual({ id: e6Id(10), faved: true, favs: 7 });
  });

  it("O9.3 · a multi-page submission named by an e621 source keeps its pages; the copy goes", async () => {
    const q = merged(new Fake([cites(10, 9, "https://inkbunny.net/s/1-p2")]), new Fake([multiAt(1, 3, 8)]));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0)]);
    expect(q.posts[0].both).toBeUndefined(); // a heart is per submission: no shared heart for a page
  });

  it("O9.2 · a multi-page submission already taken (emitted) is not 'ahead': only a loaded, untaken one makes the copy go", async () => {
    // the submission went out first (newer); a second e621 post with other bytes and no link stays
    const q = merged(new Fake([e6At(11, 2, hex(5))]), new Fake([multiAt(1, 3, 9)]));
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([ibKey(1, 0), e6Id(11)]);
  });

  it("O9.2 · a late Inkbunny side (left out of this merge) never stands in for an e621 copy", async () => {
    const i = new Fake([multiAt(1, 3, 8)]);
    let resolve!: () => void;
    const gate = new Promise<void>((r) => (resolve = r));
    const slow: SlideQueue = Object.assign(Object.create(Object.getPrototypeOf(i)), i, { ensure: async (n: number) => { await gate; return i.ensure.call(slow, n); } });
    const q = new MergedQueue("both:test", (): MergeChild[] => [
      { site: "e6", queue: new Fake([e6At(10, 9, hex(101))]), key: keyOf },
      { site: "ib", queue: slow, key: keyOf, firstWaitMs: 5 },
    ]);
    await drain(q, 3);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(10)]);
    resolve();
  });

  it("Following: a New post is never dropped for a copy among the seen ones; the art shows once, in New", async () => {
    const fol = (e: SlideQueue, i: SlideQueue) =>
      new MergedQueue("both:test", (): MergeChild[] => [
        { site: "e6", queue: e, key: (p) => `${p.id === e6Id(10) ? "1" : "0"}|${keyOf(p)}`, bucket: (p) => (p.id === e6Id(10) ? "1" : "0") },
        { site: "ib", queue: i, key: (p) => `${p.ib?.sub === 2 ? "1" : "0"}|${keyOf(p)}`, bucket: (p) => (p.ib?.sub === 2 ? "1" : "0") },
      ]);
    // the New e621 copy (10) of a seen multi-page submission (1) waiting in Inkbunny's buffer: both stay
    const a = fol(new Fake([e6At(10, 5, hex(101))]), new Fake([multiAt(1, 3, 8)]));
    await drain(a);
    expect(a.posts.map((p) => p.id)).toEqual([e6Id(10), ibKey(1, 0)]);
    // a New single-page Inkbunny post (2) whose copy (11, by source) waits among the seen e621 posts: the New one stays, the seen copy goes
    const b = fol(new Fake([cites(11, 9, "https://inkbunny.net/s/2")]), new Fake([ibAt(2, 3)]));
    await drain(b);
    expect(b.posts.map((p) => p.id)).toEqual([ibKey(2, 0)]);
  });

  it("the survivor's shared heart follows the dropped e621 post as e621's side changes", async () => {
    const e = new Fake([e6At(11, 2), cites(10, 1, "https://inkbunny.net/s/1")], 1);
    const q = merged(e, new Fake([ibAt(1, 9)]));
    await drain(q);
    expect(q.posts[0].both).toMatchObject({ id: e6Id(10), faved: false });
    e.patch(e6Id(10), { stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 3, is_favorited: true } });
    q.setRules([]); // syncs, as the child's change callback does in the app
    expect(q.posts[0].both).toEqual({ id: e6Id(10), faved: true, favs: 3 });
  });

  it("O9.3 · a source naming another submission, or another site, is no match", async () => {
    for (const src of ["https://inkbunny.net/s/12", "https://inkbunny.net/user/1", "https://example.com/inkbunny.net/s/1", "https://inkbunny.net/s/1abc"]) {
      const q = merged(new Fake([cites(10, 9, src)]), new Fake([ibAt(1, 8)]));
      await drain(q);
      expect(q.posts, src).toHaveLength(2);
    }
  });

  it("O9.3 · other bytes and no source link: both kept", async () => {
    const e = new Fake([e6At(10, 9, hex(999))]);
    e.posts = [];
    const q = merged(e, new Fake([ibAt(1, 8)]));
    await drain(q);
    expect(q.posts).toHaveLength(2);
  });

  it("an e621 post the blacklist hid was never shown: its Inkbunny copy stays", async () => {
    // the e621 child filtered it, so it never reaches its list
    const q = merged(new Fake([]), new Fake([ibAt(1, 8)]));
    await drain(q);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1]);
  });
});

describe("the merged list follows its children", () => {
  it("a patch reaches the child and the shown post; a removal drops it", async () => {
    const q = merged(new Fake([e6At(5, 9), e6At(4, 6)]), new Fake([ibAt(9, 8)]));
    await drain(q);
    q.patch(e6Id(5), { rating: "e" });
    expect(q.child("e6")!.posts[0].rating).toBe("e");
    q.remove(ibKey(9, 0));
    expect(q.child("ib")!.posts).toEqual([]);
    // synced by the child's change callback in the app; here the queue syncs on the next fill
    await q.ensure(q.posts.length);
  });

  it("ensure does not ask a child again while enough is ahead of the reader", async () => {
    const e = new Fake(Array.from({ length: 40 }, (_, k) => e6At(100 - k, 30)), 40);
    const i = new Fake([], 1);
    const q = merged(e, i);
    await q.ensure(0);
    const asked = e.asked;
    await q.ensure(0);
    expect(e.asked).toBe(asked);
  });
});

describe("S4b: a slow child on the first paint, a seeded child, a survivor's twin", () => {
  const slow = (i: Fake, ms: number) => {
    const ensure = i.ensure.bind(i);
    i.ensure = async (n) => {
      await new Promise((r) => setTimeout(r, ms));
      return ensure(n);
    };
  };
  const withPatience = (e: SlideQueue, i: SlideQueue, ms: number) =>
    new MergedQueue("both:test", (): MergeChild[] => [
      { site: "e6", queue: e, key: keyOf },
      { site: "ib", queue: i, key: keyOf, firstWaitMs: ms },
    ]);

  it("Inkbunny past its patience is left out of the first paint, then offered when it arrives (UX §10)", async () => {
    const i = new Fake([ibAt(9, 9)]);
    slow(i, 80);
    const q = withPatience(new Fake([e6At(5, 3)]), i, 10);
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(5)]);
    expect(q.late).toEqual([{ site: "ib", ready: false }]);
    expect(q.exhausted).toBe(true);
    await new Promise((r) => setTimeout(r, 120));
    expect(q.late).toEqual([{ site: "ib", ready: true }]);
    // nothing slotted into what was shown
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(5)]);
  });

  it("with nothing else to show, it waits for the slow side instead of reading as empty", async () => {
    const i = new Fake([ibAt(9, 9)]);
    slow(i, 60);
    const q = withPatience(new Fake([]), i, 10);
    await drain(q);
    expect(q.late).toEqual([]);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([9]);
  });

  it("a child that announces itself while the children are being made does not break the constructor", () => {
    expect(
      () =>
        new MergedQueue("both:test", (changed): MergeChild[] => {
          changed();
          return [{ site: "e6", queue: new Fake([]), key: keyOf }];
        }),
    ).not.toThrow();
  });

  it("a post in Both on both sites carries the other's heart; an Inkbunny post bridged to e621, and an e621 survivor with its twin", async () => {
    const ibp = ibAt(1, 8);
    ibp.ib = { ...ibp.ib!, e6Id: e6Id(77), e6Stats: { faved: false, favs: 4 } };
    let changed = () => {};
    const ibq = new Fake([ibp]);
    const q = new MergedQueue("both:test", (c): MergeChild[] => {
      changed = c;
      return [
        { site: "e6", queue: new Fake([e6At(10, 9, hex(100))]), key: keyOf },
        { site: "ib", queue: ibq, key: keyOf },
      ];
    });
    await drain(q);
    // hex(100) is the Inkbunny post's full hash: it was dropped, and the survivor knows it
    expect(q.posts).toHaveLength(1);
    expect(q.posts[0].both).toEqual({ id: ibKey(1, 0), faved: false, favs: ibp.stats.fav_count });
    // a heart given on the Inkbunny twin shows on the survivor after a sync
    q.patch(ibKey(1, 0), { stats: { ...ibp.stats, is_favorited: true } });
    changed(); // the child's own change callback, as IbQueue.patch fires it
    expect(q.posts[0].both?.faved).toBe(true);
    // an Inkbunny post that stays, bridged: its `both` is the e621 post
    const solo = ibAt(2, 7, {});
    solo.ib = { ...solo.ib!, e6Id: e6Id(88), e6Stats: { faved: false, favs: 6 } };
    const r = merged(new Fake([]), new Fake([solo]));
    await drain(r);
    expect(r.posts[0].both).toEqual({ id: e6Id(88), faved: false, favs: 6 });
  });

  it("round 1: the only live child past its patience is waited for, never left as an idle empty feed", async () => {
    const i = new Fake([ibAt(9, 9)]);
    slow(i, 60);
    const q = withPatience(new Fake([]), i, 10);
    await q.ensure(0); // a single ask, as the screen makes: it must end with the post in
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([9]);
  });

  it("round 1: a late child that came in empty is not offered behind a pill", async () => {
    const i = new Fake([]);
    slow(i, 40);
    const q = withPatience(new Fake([e6At(5, 3)]), i, 5);
    await drain(q);
    await new Promise((r) => setTimeout(r, 80));
    expect(q.late).toEqual([]);
  });

  it("round 1: a multi-page Inkbunny post carries no other-site heart (a heart is per submission, e621 matches per page)", async () => {
    const p = ibPost(3, 2);
    p.ib = { ...p.ib!, created: at(8), e6Id: e6Id(5), e6Stats: { faved: false, favs: 1 } };
    const q = merged(new Fake([]), new Fake([p]));
    await drain(q);
    expect(q.posts[0].both).toBeUndefined();
  });

  it("round 2: a side you have nothing on (e621 with no follows) is done and silent, and Inkbunny's posts come", async () => {
    const q = merged(emptyQueue(), new Fake([ibAt(9, 9)]));
    await drain(q);
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([9]);
    expect(q.failures).toEqual([]);
    expect(q.error).toBeNull();
  });
});

describe("the reader's place, told to each side (P3's late match)", () => {
  /** A child that keeps the places it was told. */
  class Told extends Fake {
    told: number[] = [];
    reached(index: number) {
      this.told.push(index);
    }
  }

  it("each child hears its own last post at or above the merged index, in its own list", async () => {
    const e = new Told([e6At(10, 9), e6At(11, 7), e6At(12, 5)]);
    const i = new Told([ibAt(1, 8), ibAt(2, 6), ibAt(3, 4)]);
    const q = merged(e, i);
    await drain(q);
    expect(q.posts.map((p) => p.id)).toEqual([e6Id(10), ibKey(1, 0), e6Id(11), ibKey(2, 0), e6Id(12), ibKey(3, 0)]);
    q.reached(2);
    expect(e.told).toEqual([1]);
    expect(i.told).toEqual([0]);
    // nothing of Inkbunny's on screen yet: it hears nothing
    q.reached(0);
    expect(e.told).toEqual([1, 0]);
    expect(i.told).toEqual([0]);
  });
});

/** A child that kept one post out (a snoozed artist's) and puts it back by id, as e621's queue does. */
class Hiding extends Fake {
  private back: Post | null;
  constructor(all: Post[], hidden: Post) {
    super(all);
    this.back = hidden;
  }
  restore(): Post[] {
    const r = this.back;
    if (!r) return [];
    this.back = null;
    const n = (p: Post) => Number(String(p.id).replace(/\D/g, ""));
    const i = this.posts.findIndex((p) => n(p) < n(r));
    this.posts.splice(i < 0 ? this.posts.length : i, 0, r);
    return [r];
  }
}

describe("snooze: a post put back is never stranded (round 2)", () => {
  it("one that goes below everything emitted, behind a head the merge passed by (twins it dropped), is still reached", async () => {
    // e621: 10, [9 hidden], 8, 6. 8 and 6 are copies of multi-page Inkbunny submissions, which keep their pages and emit first (they are
    // newer): the e621 copies are dropped, and the lane has gone past where 9 will be. 9 is older than everything shown.
    const hidden = e6At(9, 3);
    const e = new Hiding([e6At(10, 9), e6At(8, 2, hex(800)), e6At(6, 1, hex(600))], hidden);
    const multi = (sub: number, day: number) => {
      const p = ibPost(sub, 2);
      p.ib = { ...p.ib!, created: at(day) };
      return p;
    };
    const i = new Fake([multi(8, 8), multi(6, 5)]);
    const q = merged(e, i);
    const names = () => q.posts.map((p) => (p.ib ? `i${p.ib.sub}` : `e${String(p.id).replace(/\D/g, "")}`));
    await drain(q);
    expect(names()).toEqual(["e10", "i8", "i6"]);
    q.restore();
    await drain(q);
    expect(names()).toEqual(["e10", "i8", "i6", "e9"]);
    expect(q.exhausted).toBe(true);
  });
});
