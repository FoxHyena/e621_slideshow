import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, ibKey } from "@/lib/ib/ids";
import { E621Error } from "@/lib/e621/client";
import { createFavs, favCountOf, favedOf, type IbHeartDeps } from "../favs";

/**
 * One heart favorites both sites on a matched post in Both (owner, 2026-11-30: "I'd expect heart to fav both"; S4b).
 * A post on both sites carries `both`, the other site's post: the heart sets both to one state, is lit when either
 * has it, and a partial success shows as the site that failed saying so while the other stays. Fakes only.
 */

const KEY = { username: "fox", apiKey: "k123" };
const stats = (faved: boolean, favs: number) => ({ score: { up: 0, down: 0, total: 0 }, fav_count: favs, is_favorited: faved });

/** An Inkbunny post (submission 3812345) whose file is e621's 4512345, as a Both feed shows it. */
const ibPost = (o: { ib?: boolean; e6?: boolean } = {}) =>
  makePost({
    id: ibKey(3812345, 0),
    stats: stats(o.ib ?? false, 99),
    ib: { sub: 3812345, page: 0, pageCount: 1, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null },
    both: { id: e6Id(4512345), faved: o.e6 ?? false, favs: 10 },
  });
/** The e621 post that survived (its Inkbunny copy was dropped): the other site is Inkbunny's submission. */
const e6Post = (o: { e6?: boolean; ib?: boolean } = {}) => makePost({ id: e6Id(4512345), stats: stats(o.e6 ?? false, 10), both: { id: ibKey(3812345, 0), faved: o.ib ?? false, favs: 99 } });

const make = (over: { send?: IbHeartDeps["send"]; hearts?: "ok" | "open"; user?: string | null; add?: () => Promise<void> } = {}) => {
  const sent: [number, boolean][] = [];
  const log: string[] = [];
  const ib: IbHeartDeps = {
    state: () => ({ user: over.user === undefined ? "me" : over.user, hearts: over.hearts ?? "ok" }),
    send: over.send ?? (async (sub, add) => (sent.push([sub, add]), "ok")),
    signIn: (again) => void log.push(again ? "sign-in again" : "sign-in"),
    open: (sub) => void log.push(`open ${sub}`),
  };
  const e6 = { add: vi.fn(over.add ?? (() => Promise.resolve())), remove: vi.fn().mockResolvedValue(undefined) };
  return { f: createFavs(() => KEY, (m) => log.push(`error ${m}`), e6, ib), sent, log, e6 };
};

describe("one heart, both sites, on a matched post in Both", () => {
  it("an Inkbunny post: a tap favorites on Inkbunny and on its e621 twin, and reads lit", async () => {
    const { f, sent, e6 } = make();
    const post = ibPost();
    expect(favedOf(f.store.get(), post)).toBe(false);
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(true);
    await vi.waitFor(() => expect(sent).toEqual([[3812345, true]]));
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalledWith(4512345, KEY));
  });

  it("an e621 post that survived its Inkbunny twin: a tap favorites on e621 and on Inkbunny", async () => {
    const { f, sent, e6 } = make();
    f.toggle(e6Post());
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalledWith(4512345, KEY));
    await vi.waitFor(() => expect(sent).toEqual([[3812345, true]]));
  });

  it("lit when either site has it; a tap on a lit heart un-favorites on both", async () => {
    const { f, sent, e6 } = make();
    const post = ibPost({ ib: false, e6: true }); // faved on e621 only
    expect(favedOf(f.store.get(), post)).toBe(true);
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(false);
    // Inkbunny wasn't favorited: nothing is sent to un-favorite it; e621 is
    await vi.waitFor(() => expect(e6.remove).toHaveBeenCalledWith(4512345, KEY));
    expect(sent).toEqual([]);
  });

  it("a site that already has it is not asked again", async () => {
    const { f, sent, e6 } = make();
    f.toggle(ibPost({ ib: false, e6: false }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // the other way: faved on Inkbunny, not on e621: the tap un-favorites Inkbunny only
    const g = make();
    g.f.toggle(ibPost({ ib: true, e6: false }));
    await vi.waitFor(() => expect(g.sent).toEqual([[3812345, false]]));
    expect(g.e6.remove).not.toHaveBeenCalled();
    expect(e6.add).toHaveBeenCalledTimes(1);
  });

  it("the count is the post's own site's, with its own toggle folded in (the other site's doesn't change it)", () => {
    const { f } = make();
    const post = ibPost({ ib: false, e6: true });
    expect(favCountOf(f.store.get(), post)).toBe(99);
    f.toggle(post);
    // turned off: Inkbunny's own count is unchanged (it was never favorited there)
    expect(favCountOf(f.store.get(), post)).toBe(99);
    const q = make();
    const p2 = ibPost();
    q.f.toggle(p2);
    expect(favCountOf(q.f.store.get(), p2)).toBe(100);
  });
});

describe("a partial success shows as what failed, with the rest kept", () => {
  it("e621 refuses: its toast says so, e621's side rolls back, Inkbunny's stays favorited, the heart stays lit", async () => {
    const { f, sent, log } = make({ add: () => Promise.reject(new E621Error("denied", 500)) });
    const post = ibPost();
    f.toggle(post);
    await vi.waitFor(() => expect(log.some((l) => l.startsWith("error Favorite failed"))).toBe(true));
    expect(sent).toEqual([[3812345, true]]);
    expect(favedOf(f.store.get(), post)).toBe(true);
    expect(f.store.get().overlay.get(e6Id(4512345))).toBe(false);
  });

  it("Inkbunny fails (its own toast says why): e621 stays favorited, Inkbunny's side rolls back", async () => {
    const { f, e6 } = make({ send: async () => "failed" });
    const post = e6Post();
    f.toggle(post);
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalled());
    await vi.waitFor(() => expect(f.store.get().overlay.get(ibKey(3812345, 0))).toBe(false));
    expect(favedOf(f.store.get(), post)).toBe(true);
  });

  it("Inkbunny can't heart (Reading only): on an e621 post, e621's heart still goes and one line says Inkbunny's didn't; no tab opens", async () => {
    const { f, e6, log, sent } = make({ hearts: "open" });
    f.toggle(e6Post());
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalled());
    expect(sent).toEqual([]);
    expect(log).toEqual(["error Not favorited on Inkbunny: sign in again to favorite there"]);
  });

  it("signed out of Inkbunny: the e621 side goes; nothing is asked of Inkbunny and no sign-in is offered mid-heart", async () => {
    const { f, e6, log, sent } = make({ user: null });
    f.toggle(e6Post());
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalled());
    expect(sent).toEqual([]);
    expect(log).toEqual(["error Not favorited on Inkbunny: sign in again to favorite there"]);
  });
});

describe("a sign-in offered mid-heart does that site's half again, not a fresh toggle (round 1)", () => {
  it("signed out of Inkbunny on an Inkbunny post that has e621's twin: e621 goes; the sign-in's retry favorites Inkbunny and leaves e621 favorited", async () => {
    let retry: (() => void) | null = null;
    let user: string | null = null;
    const sent: [number, boolean][] = [];
    const ib: IbHeartDeps = {
      state: () => ({ user, hearts: "ok" }),
      send: async (sub, add) => (sent.push([sub, add]), "ok"),
      signIn: (_again, r) => void (retry = r),
      open: () => {},
    };
    const e6 = { add: vi.fn().mockResolvedValue(undefined), remove: vi.fn().mockResolvedValue(undefined) };
    const f = createFavs(() => KEY, () => {}, e6, ib);
    f.toggle(ibPost());
    await vi.waitFor(() => expect(e6.add).toHaveBeenCalled());
    expect(retry).not.toBeNull();
    user = "me";
    retry!();
    await vi.waitFor(() => expect(sent).toEqual([[3812345, true]]));
    expect(e6.remove).not.toHaveBeenCalled();
  });
});

describe("one-site posts are unchanged", () => {
  it("an Inkbunny post without `both` favorites on Inkbunny only", async () => {
    const { f, sent, e6 } = make();
    const post = makePost({ id: ibKey(1, 0), stats: stats(false, 3), ib: { sub: 1, page: 0, pageCount: 1, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null } });
    f.toggle(post);
    await vi.waitFor(() => expect(sent).toEqual([[1, true]]));
    expect(e6.add).not.toHaveBeenCalled();
  });

});
