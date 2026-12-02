import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { ibKey } from "@/lib/ib/ids";
import { parseBlacklist } from "@/lib/query/blacklist";
import { submission } from "./ib-fixtures";

/** IbQueue and the feed specs (ENGINEERING §2, §4; O7.4, O12.1, O12.4). A fake of the lane's calls. */
let ib: typeof import("@/lib/ib");
let visit: typeof import("@/lib/ib/visit");
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ib = await import("@/lib/ib");
  visit = await import("@/lib/ib/visit");
});

interface Call {
  script: string;
  fields: Record<string, string>;
}
let calls: Call[];
/** Inkbunny with `n` submissions (ids 1000 + i, newest first), 100 a page; `rating(i)` per submission. */
function fake(n: number, opts: { rating?: (i: number) => string; expireAt?: number; fail?: Error; detailsFailOnce?: boolean; missing?: (i: number) => boolean; base?: number } = {}) {
  let rids = 0;
  let expired = false;
  let detailsFailed = false;
  return vi.fn(async (script: string, fields: Record<string, string>) => {
    calls.push({ script, fields });
    if (opts.fail) throw opts.fail;
    if (script === "username_autosuggest") return { results: [{ id: "77", value: "Some_Fan" }, { id: "78", value: "Some_Fan2" }] };
    if (script === "search") {
      const page = Number(fields.page);
      if (fields.rid && opts.expireAt === page && !expired) {
        expired = true;
        throw new ib.IbError("expired", "rid", 4);
      }
      const ids = Array.from({ length: n }, (_, i) => (opts.base ?? 1000) + i).slice((page - 1) * 100, page * 100);
      return { rid: fields.rid ?? `rid${++rids}`, pages_count: String(Math.ceil(n / 100)), submissions: ids.map((id) => ({ submission_id: String(id) })) };
    }
    if (opts.detailsFailOnce && !detailsFailed) {
      detailsFailed = true;
      throw new ib.IbError("Inkbunny asked us to slow down", "busy");
    }
    const ids = fields.submission_ids.split(",");
    return {
      submissions: [...ids]
        .reverse()
        .filter((id) => !opts.missing?.(Number(id) - (opts.base ?? 1000)))
        .map((id) => submission(Number(id), { rating_id: opts.rating?.(Number(id) - (opts.base ?? 1000)) ?? "0" })),
    };
  });
}

const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };
const queue = (call: ReturnType<typeof fake>, spec: import("@/lib/ib").IbFeedSpec = { kind: "artist", name: "Some_Artist" }, over = {}) =>
  new ib.IbQueue("q", ib.searchFields(spec, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, ...over });
const subs = (posts: Post[]) => posts.map((p) => -(p.id as unknown as number) / 10_000);

beforeEach(() => {
  calls = [];
  ib.resetIbCap();
  ib.setIbClock(null);
  vi.unstubAllGlobals();
  ib.resetSubmissions();
});

describe("IbQueue", () => {
  it("a search page of 100 ids, then one api_submissions call for them, in the search's order (O12.1)", async () => {
    const q = queue(fake(250));
    await q.ensure(0);
    expect(calls.map((c) => c.script)).toEqual(["search", "submissions"]);
    expect(calls[0].fields).toMatchObject({ username: "Some_Artist", scraps: "no", get_rid: "yes", page: "1", submissions_per_page: "100" });
    expect(calls[1].fields.submission_ids.split(",")).toHaveLength(100);
    expect(subs(q.posts).slice(0, 3)).toEqual([1000, 1001, 1002]);
    expect(q.site).toBe("ib");
    await q.ensure(95);
    expect(calls[2].fields).toEqual({ rid: "rid1", page: "2", submissions_per_page: "100" });
    await q.ensure(195);
    expect(q.posts).toHaveLength(250);
    expect(q.exhausted).toBe(true);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(250);
  });

  it("drops posts whose rating is off in the feed, whatever Inkbunny's own filter let through", async () => {
    const q = queue(fake(30, { rating: (i) => String(i % 3) }), undefined, { ratings: { s: true, q: true, e: false } });
    await q.ensure(0);
    expect(q.posts.every((p) => p.rating !== "e")).toBe(true);
    expect(q.posts).toHaveLength(20);
  });

  it("the blacklist and the media switches filter as for e621; e621-only metatags never match", async () => {
    // each would hide every post if it were read on Inkbunny's (score 0, size 0 unknown, the artist as uploader)
    const rules = parseBlacklist("id:1000\nscore:>=0\nfilesize:<=1\nuser:some_artist\nuploader:some_artist\nstatus:pending\npool:1\nuserid:0");
    const q = queue(fake(10), undefined, { rules });
    await q.ensure(0);
    expect(q.posts).toHaveLength(10);
    q.setRules(parseBlacklist("digital_art"));
    expect(q.posts).toHaveLength(0);
    expect(q.stats.blacklisted).toBe(10);
  });

  it("every e621-only metatag is passed over on an Inkbunny post that would otherwise match it", async () => {
    const { blacklistedBy } = await import("@/lib/query/blacklist");
    const { e6Id } = await import("@/lib/ib/ids");
    const post = { ...ib.adaptSubmission(submission(1000))!, pools: [1], flags: { pending: true }, uploader_id: 0 };
    for (const r of ["id:1000", "score:>=0", "filesize:<=1", "status:pending", "user:some_artist", "uploader:some_artist", "username:some_artist", "userid:0", "pool:1"]) {
      const rules = parseBlacklist(r);
      expect(blacklistedBy(rules, post), `${r} on Inkbunny`).toBeFalsy();
      // the same post as e621's: each one does hide it, so the guard is what spares it
      expect(blacklistedBy(rules, { ...post, id: e6Id(1000) }), `${r} on e621`).toBeTruthy();
    }
  });

  it("posts the ratings drop are passed over after an expired search too (S1d round 2, #2)", async () => {
    const q = queue(fake(1000, { expireAt: 6, rating: (i) => (i % 2 ? "2" : "0") }), undefined, { ratings: { s: true, q: true, e: false } });
    for (let i = 0; i < 5; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(250);
    const before = calls.length;
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(300);
    expect(calls.slice(before).filter((c) => c.script === "submissions")).toHaveLength(1);
  });

  it("submissions the details call leaves out are passed over after an expired search too (S1d round 3, #4)", async () => {
    const q = queue(fake(1000, { expireAt: 6, missing: (i) => i % 2 === 1 }));
    for (let i = 0; i < 5; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(250);
    const before = calls.length;
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(300);
    expect(calls.slice(before).filter((c) => c.script === "submissions")).toHaveLength(1);
  });

  it("an expired search (error 4) is searched again from the top, and nothing shows twice (O7.4)", async () => {
    const q = queue(fake(300, { expireAt: 2 }));
    await q.ensure(0);
    await q.ensure(95);
    expect(q.error).toBeNull();
    expect(calls.filter((c) => c.script === "search").map((c) => c.fields.rid ?? "new")).toEqual(["new", "rid1", "new", "rid2"]); // page 1 again is all seen, so it reads on
    await q.ensure(q.posts.length - 1);
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(300);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(300);
  });

  it("a page whose details failed is asked for again on Try again, not skipped (S1d round 1, #1)", async () => {
    const q = queue(fake(50, { detailsFailOnce: true }));
    await q.ensure(0);
    expect([q.error, q.cause, q.exhausted, q.posts.length]).toEqual(["Inkbunny asked us to slow down", "busy", false, 0]);
    q.retry();
    await q.ensure(0);
    expect(q.posts).toHaveLength(50);
    expect(calls.filter((c) => c.script === "search").map((c) => c.fields.page)).toEqual(["1", "1"]);
  });

  it("a cancel while the details are on their way loses nothing: the next refill asks for the same page", async () => {
    const inner = fake(150);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const call = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "submissions" && call.mock.calls.filter((c) => c[0] === "submissions").length === 1) await gate;
      return inner(script, fields);
    });
    const q = queue(call as never);
    const p = q.ensure(0);
    await vi.waitFor(() => expect(call.mock.calls.some((c) => c[0] === "submissions")).toBe(true));
    q.cancel();
    release();
    await p;
    expect(q.posts).toHaveLength(0);
    await q.ensure(0);
    expect(subs(q.posts)[0]).toBe(1000);
    expect(calls.filter((c) => c.script === "search").map((c) => c.fields.page ?? "")).toEqual(["1", "1"]);
  });

  it("a cancel mid-refill clears loading, and the next ensure loads posts (a feed nobody holds is cancelled, then shown again)", async () => {
    const inner = fake(150);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const call = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "search" && call.mock.calls.filter((c) => c[0] === "search").length === 1) await gate;
      return inner(script, fields);
    });
    const q = queue(call as never);
    const p = q.ensure(0);
    expect(q.loading).toBe(true);
    q.cancel();
    expect(q.loading).toBe(false);
    release();
    await p;
    expect(q.loading).toBe(false);
    await q.ensure(0);
    expect(q.posts.length).toBeGreaterThan(0);
    expect(q.loading).toBe(false);
    expect(q.error).toBeNull();
  });

  it("one odd submission is dropped alone, never the page (S1d round 1, #2)", async () => {
    const call = vi.fn(async (script: string) => {
      if (script === "search") return { rid: "r", pages_count: "1", submissions: [{ submission_id: "5" }, { submission_id: "6" }] };
      return { submissions: [submission(5, { keywords: [{ keyword_name: null }] }), { ...submission(6), files: "nope" as never }] };
    });
    const q = queue(call as never);
    await q.ensure(0);
    expect(q.error).toBeNull();
    expect(subs(q.posts)).toEqual([5]);
  });

  it("an expiry deep in a feed reads past what's shown without fetching it again (S1d round 1, #3)", async () => {
    // five pages shown: past the five-page bound a refill used to stop at, with nothing new
    const q = queue(fake(1000, { expireAt: 6 }));
    for (let i = 0; i < 5; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(500);
    const before = calls.length;
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(600);
    const after = calls.slice(before);
    // one refused search, six from the top, and one details call, for the new page only
    expect(after.map((c) => c.script)).toEqual([...Array(7).fill("search"), "submissions"]);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(600);
  });

  it("stops at 600 distinct submissions an hour, across feeds, and says why and when (O12.4)", async () => {
    const t0 = 1_000_000_000_000;
    ib.setIbClock(() => t0);
    const a = queue(fake(500));
    for (let i = 0; i < 5; i++) await a.ensure(a.posts.length - 1);
    expect(a.posts).toHaveLength(500);
    const b = queue(fake(500, { base: 5000 }), { kind: "artist", name: "Other" });
    for (let i = 0; i < 5; i++) await b.ensure(b.posts.length - 1);
    expect(b.posts).toHaveLength(100);
    expect(b.exhausted).toBe(true);
    expect(b.cause).toBe("cap");
    expect(b.resumeAt).toBe(t0 + 60 * 60 * 1000);
  });

  it("a submission counts once: the same posts in another feed, or the feed again, cost nothing", async () => {
    const a = queue(fake(500));
    for (let i = 0; i < 5; i++) await a.ensure(a.posts.length - 1);
    expect(ib.ibCounted()).toBe(500);
    // the same 500 in a second feed (Popular Week, then Month), and in a rebuilt one
    const b = queue(fake(500), { kind: "artist", name: "Other" });
    const c = queue(fake(500));
    for (let i = 0; i < 5; i++) await Promise.all([b.ensure(b.posts.length - 1), c.ensure(c.posts.length - 1)]);
    expect(b.posts).toHaveLength(500);
    expect(c.posts).toHaveLength(500);
    expect(ib.ibCounted()).toBe(500);
    expect(b.cause).toBeNull();
  });

  it("Following (the inbox) never counts and is never stopped", async () => {
    const f = fake(700, { base: 9000 });
    const q = queue(f, { kind: "inbox" }, { inbox: true });
    for (let i = 0; i < 8 && !q.exhausted; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(700);
    expect(q.cause).toBeNull();
    expect(ib.ibCounted()).toBe(0);
    // and a full window doesn't stop it either
    const a = queue(fake(650));
    for (let i = 0; i < 8 && !a.exhausted; i++) await a.ensure(a.posts.length - 1);
    expect(a.cause).toBe("cap");
    const g = queue(fake(300, { base: 20000 }), { kind: "inbox" }, { inbox: true });
    await g.ensure(0);
    expect(g.posts).toHaveLength(100);
    expect(g.cause).toBeNull();
  });

  it("the window ages out: after an hour the feed goes on by itself (resume) from where it stopped", async () => {
    let t = 1_000_000_000_000;
    ib.setIbClock(() => t);
    const q = queue(fake(650));
    for (let i = 0; i < 8 && !q.exhausted; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(600);
    expect(q.cause).toBe("cap");
    const at = q.resumeAt!;
    expect(at).toBe(t + 3_600_000);
    // not before it
    t = at - 1;
    expect(ib.ibCounted()).toBe(600);
    t = at;
    expect(ib.ibCounted()).toBe(0);
    q.retry();
    expect(q.cause).toBeNull();
    expect(q.exhausted).toBe(false);
    for (let i = 0; i < 3 && !q.exhausted; i++) await q.ensure(q.posts.length - 1);
    // the 50 held back, nothing lost, no repeats
    expect(q.posts).toHaveLength(650);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(650);
    expect(q.exhausted).toBe(true);
    expect(q.cause).toBeNull();
  });

  it("the feed comes back when a page of places is free, not one: resumeAt is the 100th oldest count plus an hour", () => {
    let t = 1_000_000_000_000;
    ib.setIbClock(() => t);
    // 600 counted, one a second
    for (let i = 0; i < 600; i++) {
      visit.admit(50_000 + i);
      t += 1000;
    }
    expect(ib.IB_RESUME_SLOTS).toBe(100);
    expect(ib.ibResumeAt()).toBe(1_000_000_000_000 + 99 * 1000 + 3_600_000);
    // a moment before it: 99 places free, not yet a page; at it: 100
    const at = ib.ibResumeAt()!;
    t = at - 1;
    expect(visit.ibCounted()).toBe(501);
    t = at;
    expect(visit.ibCounted()).toBe(500);
    expect(ib.ibResumeAt()).toBeNull();
  });

  it("a rule added while the limit holds posts back applies to them too, and they are counted as blacklisted", async () => {
    const q = queue(fake(650));
    for (let i = 0; i < 8 && !q.exhausted; i++) await q.ensure(q.posts.length - 1);
    expect(q.cause).toBe("cap");
    expect(q.posts).toHaveLength(600);
    const before = q.stats.blacklisted;
    // the held 50 are submissions 1600..1649; a rule on their tag
    const tagged = q as unknown as { held: Post[] };
    expect(tagged.held).toHaveLength(50);
    const word = tagged.held[0].tags.general![0];
    q.setRules(parseBlacklist(word));
    expect(tagged.held.every((p) => !(p.tags.general ?? []).includes(word))).toBe(true);
    expect(q.stats.blacklisted).toBeGreaterThan(before);
  });

  it("a heart (patch) makes the kept entry stale: a second feed asks again rather than show the old heart", async () => {
    const a = queue(fake(100));
    await a.ensure(0);
    a.patch(a.posts[0].id, { stats: { ...a.posts[0].stats, is_favorited: true } });
    const b = queue(fake(100), { kind: "artist", name: "Other" });
    const before = calls.filter((c) => c.script === "submissions").length;
    await b.ensure(0);
    // one submission asked for again; the other 99 reused
    const asked = calls.filter((c) => c.script === "submissions").slice(before);
    expect(asked).toHaveLength(1);
    expect(asked[0].fields.submission_ids.split(",")).toHaveLength(1);
    expect(b.posts).toHaveLength(100);
  });

  it("a reload keeps the count (sessionStorage); no storage at all still works", async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
    const a = queue(fake(500));
    for (let i = 0; i < 5; i++) await a.ensure(a.posts.length - 1);
    expect(ib.ibCounted()).toBe(500);
    // a reload: the module's memory is gone, the storage is not
    ib.resetIbCap(true);
    expect(ib.ibCounted()).toBe(500);
    const b = queue(fake(500, { base: 5000 }), { kind: "artist", name: "Other" });
    for (let i = 0; i < 5; i++) await b.ensure(b.posts.length - 1);
    expect(b.posts).toHaveLength(100);
    expect(b.cause).toBe("cap");
    // storage that throws, or isn't there
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => {} });
    ib.resetIbCap(true);
    expect(ib.ibCounted()).toBe(0);
    const c = queue(fake(120, { base: 30000 }), { kind: "artist", name: "Third" });
    await c.ensure(0);
    expect(c.posts).toHaveLength(100);
    expect(ib.ibCounted()).toBe(100);
    vi.unstubAllGlobals();
    ib.resetIbCap();
    expect(ib.ibCounted()).toBe(0);
  });

  it("submissions kept a moment ago aren't asked for again; the inbox and Hide favorited still ask", async () => {
    const a = queue(fake(100));
    await a.ensure(0);
    expect(calls.filter((c) => c.script === "submissions")).toHaveLength(1);
    const b = queue(fake(100), { kind: "artist", name: "Other" });
    await b.ensure(0);
    expect(calls.filter((c) => c.script === "submissions")).toHaveLength(1);
    expect(subs(b.posts)).toEqual(subs(a.posts));
    const c = queue(fake(100), { kind: "artist", name: "Other" }, { hideFaved: true });
    await c.ensure(0);
    expect(calls.filter((c) => c.script === "submissions")).toHaveLength(2);
    const d = queue(fake(100), { kind: "inbox" }, { inbox: true });
    await d.ensure(0);
    expect(calls.filter((c) => c.script === "submissions")).toHaveLength(3);
  });

  it("an error keeps the posts and names its cause; Try again clears it", async () => {
    const inner = fake(250);
    let fail = false;
    const call = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (fail) throw new ib.IbError("Inkbunny asked us to slow down", "busy");
      return inner(script, fields);
    });
    const q = queue(call as never);
    await q.ensure(0);
    expect(q.posts).toHaveLength(100);
    fail = true;
    await q.ensure(95);
    expect([q.error, q.cause, q.posts.length]).toEqual(["Inkbunny asked us to slow down", "busy", 100]);
    q.retry();
    expect([q.error, q.cause]).toEqual([null, null]);
    fail = false;
    await q.ensure(95);
    expect(q.posts).toHaveLength(200);
  });

  it("made before a sign-in or sign-out, it fetches nothing after", async () => {
    const call = fake(10);
    const q = queue(call);
    ib.setIbAccount("member");
    await q.ensure(0);
    expect(call).not.toHaveBeenCalled();
    // silent on purpose: the registry replaces a queue of a left account, and a Retry on it would fail the same way again
    expect([q.error, q.cause]).toEqual([null, null]);
    ib.setIbAccount(null);
  });

  it("a lane abort nobody asked for, the account unchanged, is asked again, and only a third in a row is a failure Retry can mend", async () => {
    const abort = () => new DOMException("aborted", "AbortError");
    // one blip: it heals by itself, nothing shown
    let blips = 1;
    const inner = fake(10);
    const flaky = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (blips > 0) {
        blips--;
        throw abort();
      }
      return inner(script, fields);
    });
    const q = queue(flaky as never);
    await q.ensure(0);
    expect([q.error, q.cause, q.loading, q.posts.length]).toEqual([null, null, false, 10]);
    // gone for good: after the third ask it says so
    let drop = true;
    const gone = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (drop) throw abort();
      return inner(script, fields);
    });
    const g = queue(gone as never);
    await g.ensure(0);
    expect(gone).toHaveBeenCalledTimes(4);
    expect([g.error, g.cause, g.loading, g.posts.length]).toEqual(["Couldn't reach Inkbunny", "unreachable", false, 0]);
    drop = false;
    g.retry();
    await g.ensure(0);
    expect([g.error, g.posts.length]).toEqual([null, 10]);
  });

  it("an abort met because the account changed says nothing: the registry replaces the queue (setIbAccount then dropWhere in one turn)", async () => {
    const reg = (await import("@/state/feeds")).createRegistry(() => vi.fn().mockResolvedValue([]));
    let release: () => void = () => {};
    const call = vi.fn(async () => {
      await new Promise<void>((r) => (release = r));
      throw new DOMException("aborted", "AbortError");
    });
    const feed = reg.custom("ib:old", () => queue(call as never));
    const q = feed.queue as InstanceType<typeof ib.IbQueue>;
    const asking = q.ensure(0);
    await Promise.resolve();
    const g = reg.generation.get();
    // as state/ib.ts does it, with no await between
    ib.setIbAccount("member");
    reg.dropWhere("ib:");
    release();
    await asking;
    expect([q.error, q.cause]).toEqual([null, null]);
    expect(reg.generation.get()).toBeGreaterThan(g);
    expect(reg.peek("ib:old")).toBeUndefined();
    ib.setIbAccount(null);
  });

  it("Both: a child that meets one foreign abort (same account) heals and its lane is not dead; one gone for good is dead for that merge, and only a restart brings it back", async () => {
    const { MergedQueue } = await import("@/lib/ib/merge");
    const abort = () => new DOMException("aborted", "AbortError");
    const make = (failures: number) => {
      let left = failures;
      const inner = fake(5);
      const call = vi.fn(async (script: string, fields: Record<string, string>) => {
        if (left > 0) {
          if (failures < 100) left--;
          throw abort();
        }
        return inner(script, fields);
      });
      const child = queue(call as never);
      return new MergedQueue("both:t", () => [{ site: "ib", queue: child, key: (p: Post) => String(p.id) }]);
    };
    const blip = make(1);
    await blip.ensure(0);
    expect(blip.failures).toEqual([]);
    expect(blip.posts).toHaveLength(5);
    const gone = make(1000);
    await gone.ensure(0);
    expect(gone.failures).toMatchObject([{ site: "ib", cause: "unreachable", message: "Couldn't reach Inkbunny" }]);
    // dead is sticky for the life of that merge: nothing asks the child again (a retry restarts the whole feed)
    await gone.ensure(0);
    expect(gone.failures).toHaveLength(1);
    expect(gone.posts).toHaveLength(0);
  });

  it("an abort the queue itself asked for (cancel) says nothing", async () => {
    const q = queue(fake(10));
    const p = q.ensure(0);
    q.cancel();
    await p;
    expect([q.error, q.cause]).toEqual([null, null]);
  });

  it("remove and patch find a submission by any of its pages (hearts are per submission)", async () => {
    const q = queue(fake(3));
    await q.ensure(0);
    q.patch(ibKey(1001, 2), { stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 7, is_favorited: true } });
    expect(q.posts[1].stats.is_favorited).toBe(true);
    expect(q.posts[1].id).toBe(ibKey(1001, 0));
    q.remove(ibKey(1001, 3));
    expect(subs(q.posts)).toEqual([1000, 1002]);
  });
});

describe("the feed specs", () => {
  it("favorites by name look the name up once, exactly; an unknown name is an empty feed", async () => {
    const q = queue(fake(5), { kind: "favs", name: "some_fan" });
    await q.ensure(0);
    expect(calls[0]).toEqual({ script: "username_autosuggest", fields: { username: "some_fan" } });
    expect(calls[1].fields).toMatchObject({ favs_user_id: "77" });
    const none = queue(fake(5), { kind: "favs", name: "nobody" });
    await none.ensure(0);
    expect([none.posts.length, none.exhausted]).toEqual([0, true]);
  });

  it("Popular, search and scraps ask for the right thing; a bad name asks for nothing", async () => {
    const f = (spec: import("@/lib/ib").IbFeedSpec) => ib.searchFields(spec, fake(0) as never)({});
    expect(await f({ kind: "popular", days: 3 })).toEqual({ orderby: "favs", dayslimit: "3" });
    expect(await f({ kind: "popular", days: 9999 })).toEqual({ orderby: "favs", dayslimit: "365" });
    expect(await f({ kind: "search", text: "  red fox " })).toMatchObject({ text: "red fox", keywords: "yes" });
    expect(await f({ kind: "search", text: "  " })).toBeNull();
    expect(await f({ kind: "artist", name: "x", scraps: true })).toEqual({ username: "x", scraps: "only" });
    expect(await f({ kind: "artist", name: "a b" })).toBeNull();
  });

  it("keys start ib: and name the ratings, media and account", () => {
    const env = { ratings: ALL, media: MEDIA, user: null };
    const k = ib.ibFeedKey({ kind: "search", text: "fox" }, env);
    expect(k.startsWith("ib:")).toBe(true);
    expect(k).not.toBe(ib.ibFeedKey({ kind: "search", text: "fox" }, { ...env, user: "me" }));
    expect(k).not.toBe(ib.ibFeedKey({ kind: "search", text: "fox" }, { ...env, ratings: { ...ALL, e: false } }));
    expect(ib.IB_CHUNK).toBe("ib-chunk-v1");
  });
});

describe("Hide favorited and your own favorites (S2c, UX §7, §8)", () => {
  it("Hide favorited passes over a post the account favorited on Inkbunny, and the feed key names it", async () => {
    const call = vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "search") return { rid: "rid1", pages_count: "1", submissions: [1000, 1001, 1002].map((id) => ({ submission_id: String(id) })) };
      return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id), { favorite: id === "1001" ? "t" : "f" })) };
    });
    const q = queue(call as never, { kind: "inbox" }, { hideFaved: true, inbox: true });
    await q.ensure(10);
    expect(subs(q.posts).sort()).toEqual([1000, 1002]);
    const shown = queue(call as never, { kind: "inbox" }, { inbox: true });
    await shown.ensure(10);
    expect(subs(shown.posts)).toHaveLength(3);
    const env = { ratings: ALL, media: MEDIA, user: "me" };
    expect(ib.ibFeedKey({ kind: "inbox" }, env)).not.toBe(ib.ibFeedKey({ kind: "inbox" }, { ...env, hideFaved: true }));
    // an unset flag keeps the key it always had
    expect(ib.ibFeedKey({ kind: "inbox" }, env)).toBe(ib.ibFeedKey({ kind: "inbox" }, { ...env, hideFaved: false }));
  });

  it("your own favorites ask by your user id, with no name lookup, newest favorited first", async () => {
    const call = vi.fn(async () => ({}));
    const fields = await ib.searchFields({ kind: "favs", name: "Me", id: "4242" }, call as never)({});
    expect(fields).toEqual({ favs_user_id: "4242", orderby: "fav_datetime" });
    expect(call).not.toHaveBeenCalled();
    // a malformed id is dropped, and the name is looked up as for anyone's
    expect(ib.ibFeedKey({ kind: "favs", name: "Me", id: "not-a-number" }, { ratings: ALL, media: MEDIA, user: "me" })).toBe(ib.ibFeedKey({ kind: "favs", name: "me" }, { ratings: ALL, media: MEDIA, user: "me" }));
  });
});
