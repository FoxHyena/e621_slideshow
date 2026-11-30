import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { ibKey } from "@/lib/ib/ids";
import { parseBlacklist } from "@/lib/query/blacklist";
import { submission } from "./ib-fixtures";

/** IbQueue and the feed specs (ENGINEERING §2, §4; O7.4, O12.1, O12.4). A fake of the lane's calls. */
let ib: typeof import("@/lib/ib");
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ib = await import("@/lib/ib");
});

interface Call {
  script: string;
  fields: Record<string, string>;
}
let calls: Call[];
/** Inkbunny with `n` submissions (ids 1000 + i, newest first), 100 a page; `rating(i)` per submission. */
function fake(n: number, opts: { rating?: (i: number) => string; expireAt?: number; fail?: Error } = {}) {
  let rids = 0;
  let expired = false;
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
      const ids = Array.from({ length: n }, (_, i) => 1000 + i).slice((page - 1) * 100, page * 100);
      return { rid: fields.rid ?? `rid${++rids}`, pages_count: String(Math.ceil(n / 100)), submissions: ids.map((id) => ({ submission_id: String(id) })) };
    }
    const ids = fields.submission_ids.split(",");
    return { submissions: [...ids].reverse().map((id) => submission(Number(id), { rating_id: opts.rating?.(Number(id) - 1000) ?? "0" })) };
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
    const rules = parseBlacklist("red_fox score:<0\nid:1000");
    const q = queue(fake(10), undefined, { rules });
    await q.ensure(0);
    expect(q.posts).toHaveLength(10);
    q.setRules(parseBlacklist("digital_art"));
    expect(q.posts).toHaveLength(0);
    expect(q.stats.blacklisted).toBe(10);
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

  it("stops at 600 submissions a visit, across feeds, and says why (O12.4)", async () => {
    const a = queue(fake(500));
    for (let i = 0; i < 5; i++) await a.ensure(a.posts.length - 1);
    expect(a.posts).toHaveLength(500);
    const b = queue(fake(500), { kind: "artist", name: "Other" });
    for (let i = 0; i < 5; i++) await b.ensure(b.posts.length - 1);
    expect(b.posts).toHaveLength(100);
    expect(b.exhausted).toBe(true);
    expect(b.cause).toBe("cap");
  });

  it("an error keeps the posts and names its cause; Try again clears it", async () => {
    const q = queue(fake(10, { fail: new ib.IbError("Inkbunny asked us to slow down", "busy") }));
    await q.ensure(0);
    expect([q.error, q.cause]).toEqual(["Inkbunny asked us to slow down", "busy"]);
    q.retry();
    expect([q.error, q.cause]).toEqual([null, null]);
  });

  it("made before a sign-in or sign-out, it fetches nothing after", async () => {
    const call = fake(10);
    const q = queue(call);
    ib.setIbAccount("member");
    await q.ensure(0);
    expect(call).not.toHaveBeenCalled();
    ib.setIbAccount(null);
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
