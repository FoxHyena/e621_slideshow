import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { IbError } from "@/lib/ib/client";
import { e6Id, ibKey, submissionOf } from "@/lib/ib/ids";
import { createWebQueue } from "@/lib/ib/webQueue";
import { webFav } from "@/lib/ib/web";
import { parseWatches, createIbWatches, unwatched, type IbWatchesState } from "@/state/ibWatches";
import { createFavs, favCountOf, favedOf, heartOf, type IbHeartDeps, type IbHeartOutcome } from "@/state/favs";

/** The Inkbunny heart's pieces (S2c: OD.4, OD.5, OR.2; ENGINEERING §4, §7): fakes only. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const j = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("webFav", () => {
  let calls: { url: string; init: RequestInit }[];
  let reply: () => Response;
  beforeEach(() => {
    calls = [];
    reply = () => j({ result: "ok" });
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(reply());
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("POSTs the sealed session, the submission and add or remove to /ib/web/fav, in the body", async () => {
    expect(await webFav("blob_1", 9001, true)).toEqual({ result: "ok" });
    expect(calls[0].url).toBe("/ib/web/fav");
    expect(Object.fromEntries(new URLSearchParams(calls[0].init.body as URLSearchParams))).toEqual({ session: "blob_1", submission_id: "9001", action: "add" });
    await webFav("blob_1", 9001, false);
    expect(new URLSearchParams(calls[1].init.body as URLSearchParams).get("action")).toBe("remove");
  });

  it("reads each of the website's answers; a resealed session comes with it, one the app couldn't take back doesn't", async () => {
    for (const r of ["friends-only", "signed-out", "robot", "refused", "changed"] as const) {
      reply = () => j({ result: r });
      expect(await webFav("b", 1, true)).toEqual({ result: r });
    }
    reply = () => j({ result: "ok", session: "blob_2" });
    expect(await webFav("b", 1, true)).toEqual({ result: "ok", session: "blob_2" });
    reply = () => j({ result: "ok", session: "not a blob!" });
    expect(await webFav("b", 1, true)).toEqual({ result: "ok" });
  });

  it("off (a server with no session key) is its own answer; busy, in either form, and a gateway fail the heart", async () => {
    reply = () => j({ result: "off" }, 503);
    expect(await webFav("b", 1, true)).toEqual({ result: "off" });
    for (const r of [() => j({ result: "busy" }), () => j({}, 429), () => j({}, 503)]) {
      reply = r;
      expect(((await webFav("b", 1, true).catch((e: unknown) => e)) as IbError).kind).toBe("busy");
    }
    reply = () => j({}, 502);
    expect(((await webFav("b", 1, true).catch((e: unknown) => e)) as IbError).kind).toBe("unreachable");
    reply = () => j({ result: "mystery" });
    expect(((await webFav("b", 1, true).catch((e: unknown) => e)) as IbError).kind).toBe("unreachable");
  });
});

describe("webQueue", () => {
  const setup = () => {
    let blob: string | null = "b1";
    const log: string[] = [];
    const gates: (() => void)[] = [];
    const rotated: string[] = [];
    const calls = {
      fav: vi.fn(async (session: string, sub: number, add: boolean) => {
        log.push(`fav ${sub} ${add ? "add" : "remove"} ${session}`);
        await new Promise<void>((r) => gates.push(r));
        return { result: "ok" as const, session: `${session}+` };
      }),
      logout: vi.fn(async (session: string) => {
        log.push(`logout ${session}`);
        return "ok" as const;
      }),
    };
    const q = createWebQueue(calls);
    q.use({
      session: () => blob,
      rotated: (s) => {
        blob = s;
        rotated.push(s);
      },
    });
    const open = async () => {
      await tick();
      gates.shift()?.();
      await tick();
    };
    return { q, log, calls, rotated, open, setBlob: (b: string | null) => (blob = b) };
  };

  it("sends one at a time, each with the newest session the last one brought", async () => {
    const { q, log, open } = setup();
    const a = q.fav(1, true);
    const b = q.fav(2, true);
    await tick();
    expect(log).toEqual(["fav 1 add b1"]);
    await open();
    await a;
    await tick();
    expect(log).toEqual(["fav 1 add b1", "fav 2 add b1+"]);
    await open();
    expect((await b).session).toBe("b1++");
  });

  it("a heart queued before the account changed is never sent, and one in flight has its reply dropped (no session put back)", async () => {
    const { q, log, rotated, open } = setup();
    const inFlight = q.fav(1, true);
    const queued = q.fav(2, true);
    await tick();
    q.bump();
    const settled = Promise.allSettled([inFlight, queued]);
    await open();
    const [a, b] = await settled;
    expect(a).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    expect(b).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    expect(log).toEqual(["fav 1 add b1"]);
    expect(rotated).toEqual([]);
    // the next heart (the new account's) goes
    const next = q.fav(3, true);
    await open();
    await next;
    expect(log.at(-1)).toBe("fav 3 add b1");
  });

  it("a sign-out goes behind what is in flight and ends the newest session that call brought", async () => {
    const { q, log, calls, open } = setup();
    const inFlight = q.fav(1, true);
    await tick();
    q.bump();
    const out = q.logout("b1");
    const settled = inFlight.catch(() => "dropped");
    await open();
    expect(await settled).toBe("dropped");
    expect(await out).toBe("ok");
    // the rotated cookie of the dropped heart is the one Inkbunny holds now
    expect(calls.logout).toHaveBeenCalledWith("b1+");
    expect(log).toEqual(["fav 1 add b1", "logout b1+"]);
  });

  it("a rejected heart doesn't hold the queue; with no session it says signed-out and sends nothing", async () => {
    const { q, calls, setBlob } = setup();
    calls.fav.mockRejectedValueOnce(new IbError("x", "busy"));
    const bad = q.fav(1, true);
    await expect(bad).rejects.toMatchObject({ kind: "busy" });
    setBlob(null);
    expect(await q.fav(2, true)).toEqual({ result: "signed-out" });
    expect(calls.fav).toHaveBeenCalledTimes(1);
  });
});

describe("the Inkbunny heart in favs (UX §9)", () => {
  const post = (sub: number, page = 0, faved = false, favs = 5) =>
    makePost({ id: ibKey(sub, page), stats: { score: { up: 0, down: 0, total: 0 }, fav_count: favs, is_favorited: faved } });
  const twin = () =>
    makePost({
      id: ibKey(7, 0),
      stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 5, is_favorited: false },
      ib: { sub: 7, page: 0, pageCount: 1, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null, e6Id: e6Id(4512345), e6Stats: { faved: false, favs: 10, reader: null } },
    });
  const make = (o: { outcome?: IbHeartOutcome; user?: string | null; hearts?: "ok" | "open"; creds?: boolean } = {}) => {
    const sent: [number, boolean][] = [];
    const log: string[] = [];
    let outcome = o.outcome ?? "ok";
    const state = { user: o.user === undefined ? "me" : o.user, hearts: o.hearts ?? "ok" };
    const ib: IbHeartDeps = {
      state: () => state,
      send: async (sub, add) => {
        sent.push([sub, add]);
        return outcome;
      },
      signIn: (again, retry) => {
        log.push(again ? "sign-in again" : "sign-in");
        retried.push(retry);
      },
      open: (sub) => void log.push(`open ${sub}`),
    };
    const retried: (() => void)[] = [];
    const e6 = { add: vi.fn().mockResolvedValue(undefined), remove: vi.fn().mockResolvedValue(undefined) };
    const f = createFavs(() => (o.creds ? { username: "u", apiKey: "k" } : null), (m) => log.push(`error ${m}`), e6, ib);
    return { f, sent, log, state, e6, retried, setOutcome: (x: IbHeartOutcome) => (outcome = x) };
  };

  it("a heart is keyed by its submission, so every page of it is favorited together, with the count folded in", async () => {
    const { f, sent } = make();
    f.toggle(post(5, 2));
    expect(favedOf(f.store.get(), post(5, 0))).toBe(true);
    expect(favedOf(f.store.get(), post(5, 7))).toBe(true);
    expect(favCountOf(f.store.get(), post(5, 1))).toBe(6);
    await tick();
    expect(sent).toEqual([[5, true]]);
    expect(f.store.get().changedIb).toBe(1);
    f.toggle(post(5, 1, false));
    await tick();
    expect(sent.at(-1)).toEqual([5, false]);
  });

  it("an answer that isn't ok rolls the heart back to what Inkbunny had", async () => {
    const { f } = make({ outcome: "failed" });
    f.toggle(post(5));
    await tick();
    expect(favedOf(f.store.get(), post(5))).toBe(false);
    expect(favCountOf(f.store.get(), post(5))).toBe(5);
    expect(f.store.get().changedIb).toBe(0);
  });

  it("a website session that expired rolls back and offers the sign-in, which then does the heart", async () => {
    const { f, log, setOutcome, retried, sent } = make({ outcome: "sign-in" });
    f.toggle(post(5));
    await tick();
    expect(favedOf(f.store.get(), post(5))).toBe(false);
    expect(log).toEqual(["sign-in again"]);
    setOutcome("ok");
    retried[0]();
    await tick();
    expect(sent).toEqual([[5, true], [5, true]]);
    expect(favedOf(f.store.get(), post(5))).toBe(true);
  });

  it("a heart whose website session changed under it ('stale', the account the same) is rolled back, not left lit (review round 1)", async () => {
    const { f } = make({ outcome: "stale" });
    f.toggle(post(5));
    f.toggle(post(6));
    await tick();
    expect(favedOf(f.store.get(), post(5))).toBe(false);
    expect(favedOf(f.store.get(), post(6))).toBe(false);
    expect(f.store.get().changedIb).toBe(0);
  });

  it("signed out of Inkbunny nothing is sent or changed; the sign-in is offered, with the heart held for it", () => {
    const { f, log, sent, retried } = make({ user: null });
    f.toggle(post(5));
    expect(log).toEqual(["sign-in"]);
    expect(sent).toEqual([]);
    expect(f.store.get().overlay.size).toBe(0);
    expect(retried).toHaveLength(1);
  });

  it("in Reading only a heart opens the post on Inkbunny and changes nothing", () => {
    const { f, log, sent } = make({ hearts: "open" });
    f.toggle(post(5, 3));
    expect(log).toEqual(["open 5"]);
    expect(sent).toEqual([]);
    expect(f.store.get().overlay.size).toBe(0);
  });

  it("a matched post (also on e621) has Inkbunny's heart only: e621 is never asked (owner, 2026-11-30)", async () => {
    const t = twin();
    expect(heartOf(t).id).toBe(ibKey(submissionOf(t.id), 0));
    const { f, sent, e6 } = make({ creds: true });
    f.toggle(t);
    await tick();
    expect(sent).toEqual([[7, true]]);
    expect(e6.add).not.toHaveBeenCalled();
    expect(favedOf(f.store.get(), t)).toBe(true);
  });

  it("reset('ib') forgets Inkbunny's hearts and drops a reply still in flight; e621's stay; reset() forgets both (OR.2)", async () => {
    const { f, e6 } = make({ creds: true });
    let release: (o: IbHeartOutcome) => void = () => {};
    const slow = createFavs(() => ({ username: "u", apiKey: "k" }), () => {}, e6, {
      state: () => ({ user: "me", hearts: "ok" }),
      send: () => new Promise((r) => (release = r)),
      signIn: () => {},
      open: () => {},
    });
    slow.toggle(post(5));
    slow.toggle(makePost({ id: e6Id(77) }));
    await tick();
    expect(slow.store.get().overlay.size).toBe(2);
    slow.reset("ib");
    expect(slow.store.get().overlay.size).toBe(1);
    release("ok");
    await tick();
    // the old account's reply changed nothing: not counted, nothing back
    expect(slow.store.get().changed).toBe(1);
    expect(favedOf(slow.store.get(), post(5))).toBe(false);
    expect(favedOf(slow.store.get(), makePost({ id: e6Id(77) }))).toBe(true);
    slow.reset();
    expect(slow.store.get().overlay.size).toBe(0);
    void f;
  });
});

describe("the watchlist", () => {
  it("lists names the app can open, once each, A to Z, with their user ids", () => {
    expect(
      parseWatches({
        watches: [
          { user_id: "12", username: "Zed" },
          { user_id: 11, username: "alpha" },
          { user_id: "13", username: "ALPHA" },
          { user_id: "x", username: "bad name!" },
          { username: "Nameless_Id" },
          null,
        ],
      }),
    ).toEqual([
      { name: "alpha", id: "11" },
      { name: "Nameless_Id", id: null },
      { name: "Zed", id: "12" },
    ]);
    expect(parseWatches(null)).toEqual([]);
    expect(parseWatches({ watches: "no" })).toEqual([]);
  });

  it("reads the list once a visit, again when asked or after ten minutes; another account's list is dropped; a failure with no list says so", async () => {
    let who: string | null = "Me";
    let now = 0;
    const call = vi.fn(async () => ({ watches: [{ user_id: "1", username: "A_B" }] }));
    const w = createIbWatches(() => who, call as never, () => now);
    expect(w.watching("a_b")).toBeNull();
    await w.ensure();
    await w.ensure();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("watchlist", {}, { lane: "page" });
    expect(w.watching("A_b")).toBe(true);
    expect(w.watching("other")).toBe(false);
    now = 11 * 60_000;
    await w.ensure();
    expect(call).toHaveBeenCalledTimes(2);
    who = "someone_else";
    expect(w.watching("a_b")).toBeNull();
    call.mockRejectedValueOnce(new IbError("x", "busy"));
    await w.ensure();
    expect(w.store.get()).toMatchObject({ status: "error", error: "busy" });
    who = null;
    w.sync();
    expect(w.store.get()).toMatchObject({ user: null, status: "idle" });
  });

  it("a reply with no list is a failed read, not an empty list: the list that was read stays", async () => {
    let now = 0;
    const replies: unknown[] = [{ watches: [{ user_id: "1", username: "A_B" }] }, { error_code: 5 }, null, { watches: "no" }];
    const call = vi.fn(async () => replies.shift());
    const w = createIbWatches(() => "Me", call as never, () => now);
    await w.ensure();
    expect(w.watching("a_b")).toBe(true);
    for (let n = 0; n < 3; n++) {
      now += 11 * 60_000;
      await w.ensure();
      expect(w.watching("a_b")).toBe(true);
      expect(w.store.get().status).toBe("ready");
    }
  });

  it("with no list yet, a reply with no list says it couldn't read it", async () => {
    const w = createIbWatches(() => "Me", (async () => ({})) as never, () => 0);
    await w.ensure();
    expect(w.store.get()).toMatchObject({ status: "error", error: "unreachable" });
  });

  it("what a new list no longer holds is what was unwatched: not from a list still read, another account's, or one that came back empty", () => {
    const st = (names: string[], over: Partial<IbWatchesState> = {}): IbWatchesState => ({
      user: "Me",
      status: "ready",
      error: null,
      watches: names.map((name) => ({ name, id: null })),

      ...over,
    });
    expect(unwatched(st(["A", "B", "C"]), st(["A", "c"]))).toEqual(["B"]);
    expect(unwatched(st(["A", "B"]), st(["A", "B"]))).toEqual([]);
    expect(unwatched(st(["A", "B"]), st([], { status: "loading" }))).toEqual([]);
    expect(unwatched(st(["A", "B"]), st(["A"], { user: "other" }))).toEqual([]);
    // a list that came back empty after a longer one
    expect(unwatched(st(["A", "B"]), st([]))).toEqual([]);
    // but unwatching the only one is an unwatch
    expect(unwatched(st(["A"]), st([]))).toEqual(["A"]);
  });
});
