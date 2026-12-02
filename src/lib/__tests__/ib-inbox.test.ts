import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { submission } from "./ib-fixtures";

/** The inbox feed (S2b, PLAN P7): the search page carries each submission's inbox time; the queue stamps it. A fake of the lane's calls. */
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

/** An inbox time for the i-th submission (newest first): one minute apart, written the way Inkbunny writes it (the fraction's trailing zero dropped). */
const at = (i: number) => `2026-11-29 ${String(23 - Math.floor(i / 60)).padStart(2, "0")}:${String(59 - (i % 60)).padStart(2, "0")}:00.12340+00`;
const norm = (i: number) => `${at(i).slice(0, 19)}.123400`;

function fake(n: number, opts: { expireAt?: number; times?: (i: number) => string | null; extra?: () => number } = {}) {
  let rids = 0;
  let expired = false;
  return vi.fn(async (script: string, fields: Record<string, string>) => {
    calls.push({ script, fields });
    if (script === "search") {
      const page = Number(fields.page);
      if (fields.rid && opts.expireAt === page && !expired) {
        expired = true;
        throw new ib.IbError("expired", "rid", 4);
      }
      // `extra`: that many newer submissions have arrived since (a fresh search sees them first)
      const newer = !fields.rid && opts.extra ? opts.extra() : 0;
      const all = [...Array.from({ length: newer }, (_, i) => ({ id: 5000 + i, t: `2026-11-30 00:0${i}:00.5+00` })), ...Array.from({ length: n }, (_, i) => ({ id: 1000 + i, t: opts.times ? opts.times(i) : at(i) }))];
      const slice = all.slice((page - 1) * Number(fields.submissions_per_page), page * Number(fields.submissions_per_page));
      return {
        rid: fields.rid ?? `rid${++rids}`,
        pages_count: String(Math.ceil(all.length / Number(fields.submissions_per_page))),
        submissions: slice.map((s) => ({ submission_id: String(s.id), unread_datetime: s.t })),
      };
    }
    // `api_submissions` carries no inbox time, only the dates the submission was posted and last changed
    return {
      submissions: fields.submission_ids.split(",").map((id) =>
        submission(Number(id), Number(id) % 7 === 0 ? { create_datetime: "2026-11-01 10:00:00.5+00", last_file_update_datetime: "2026-11-29 20:00:00.5+00" } : {}),
      ),
    };
  });
}

const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };
const inbox = (call: ReturnType<typeof fake>) => new ib.IbQueue("inbox", ib.searchFields({ kind: "inbox" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never, inbox: true });

beforeEach(() => {
  calls = [];
  ib.resetIbCap();
  ib.resetSubmissions();
});

describe("the inbox feed", () => {
  it("asks for unread submissions in the order they were added (PLAN P7)", async () => {
    const q = inbox(fake(5));
    await q.ensure(0);
    expect(calls[0].fields).toMatchObject({ unread_submissions: "yes", orderby: "unread_datetime", get_rid: "yes", page: "1" });
  });

  it("stamps each post with its inbox time from the search page, six digits, and the newest as the feed's top (O7.2)", async () => {
    const q = inbox(fake(5));
    await q.ensure(0);
    expect(q.posts.map((p) => p.ib?.inbox)).toEqual([0, 1, 2, 3, 4].map(norm));
    expect(q.inboxTop).toBe(norm(0));
    // the order is the search's, not the submissions' dates
    expect(q.posts.map((p) => p.ib?.sub)).toEqual([1000, 1001, 1002, 1003, 1004]);
  });

  it("labels a submission whose file changed after it was posted 'again' (O7.3)", async () => {
    const q = inbox(fake(10));
    await q.ensure(0);
    // the fake changes the file of every seventh submission (1001 and 1008 here)
    expect(q.posts.filter((p) => p.ib?.again).map((p) => p.ib?.sub)).toEqual([1001, 1008]);
  });

  it("a time that can't be read falls back to when it was posted, never to New (PLAN P7's fallback)", async () => {
    const q = inbox(fake(3, { times: (i) => (i === 2 ? "garbage" : at(i)) }));
    await q.ensure(0);
    expect(q.posts[2].ib?.inbox).toBe("2026-11-29 22:51:15.375861"); // the fixture's create_datetime
    expect(q.inboxTop).toBe(norm(0));
  });

  it("an expired search is searched again from the top, nothing shows twice, and the stamps stay right (O7.4)", async () => {
    const q = inbox(fake(300, { expireAt: 2 }));
    await q.ensure(0);
    await q.ensure(95);
    expect(q.error).toBeNull();
    expect(calls.filter((c) => c.script === "search").map((c) => c.fields.rid ?? "new")).toEqual(["new", "rid1", "new", "rid2"]);
    await q.ensure(q.posts.length - 1);
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(300);
    expect(new Set(q.posts.map((p) => p.id)).size).toBe(300);
    // in the inbox's order throughout: the times never rise down the list
    const times = q.posts.map((p) => p.ib!.inbox!);
    expect(times).toEqual([...times].sort().reverse());
  });

  it("posts that entered the inbox during an expired search stay out of the list and out of inboxTop; the pill counts them", async () => {
    let arrived = 0;
    const q = inbox(fake(300, { expireAt: 2, extra: () => arrived }));
    await q.ensure(0);
    arrived = 2;
    await q.ensure(95);
    await q.ensure(q.posts.length - 1);
    await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(300);
    expect(q.posts.some((p) => p.ib!.sub >= 5000)).toBe(false);
    const times = q.posts.map((p) => p.ib!.inbox!);
    expect(times).toEqual([...times].sort().reverse());
    expect(q.inboxTop).toBe(norm(0));
    expect((await q.countNewer()).count).toBe(2);
  });

  it("countNewer: one search for the first page, counting the posts above the newest loaded (the pill, and the check before marking)", async () => {
    let arrived = 0;
    const q = inbox(fake(10, { extra: () => arrived }));
    await q.ensure(0);
    expect(await q.countNewer()).toEqual({ count: 0, more: false });
    arrived = 3;
    const before = calls.length;
    expect(await q.countNewer()).toEqual({ count: 3, more: false });
    expect(calls.slice(before).map((c) => c.script)).toEqual(["search"]);
    expect(calls[before].fields).toMatchObject({ unread_submissions: "yes", orderby: "unread_datetime", page: "1" });
    expect(calls[before].fields.rid).toBeUndefined();
  });

  it("countNewer says nothing before a first page, and nothing for a feed that isn't the inbox", async () => {
    const call = fake(10);
    expect(await inbox(call).countNewer()).toEqual({ count: 0, more: false });
    expect(calls).toHaveLength(0);
    const plain = new ib.IbQueue("q", ib.searchFields({ kind: "artist", name: "Some_Artist" }, call as never), { ratings: ALL, media: MEDIA, rules: [], call: call as never });
    await plain.ensure(0);
    expect(plain.inboxTop).toBeNull();
    expect(plain.posts[0].ib?.inbox).toBeUndefined();
  });

  it("the inbox's key names the account, so a sign-out or another account never serves the last one's", () => {
    const env = { ratings: ALL, media: MEDIA };
    const a = ib.ibFeedKey({ kind: "inbox" }, { ...env, user: "some_one" });
    expect(a).not.toBe(ib.ibFeedKey({ kind: "inbox" }, { ...env, user: "other_one" }));
    expect(a).not.toBe(ib.ibFeedKey({ kind: "inbox" }, { ...env, user: null }));
  });
});
