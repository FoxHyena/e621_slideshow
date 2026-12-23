import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { E621Error } from "@/lib/e621/client";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import { e6Id } from "@/lib/ib/ids";
import { LEGACY_ANONYMOUS_BLACKLIST } from "@/lib/query/blacklist";

const getCurrentUser = vi.fn();
/** the lane's first requests have gone (src/lib/e621/client.ts whenSettled): at once, unless a test holds it */
let settle: () => Promise<void> = () => Promise.resolve();
vi.mock("@/lib/e621/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/e621/client")>()),
  getCurrentUser: (...a: unknown[]) => getCurrentUser(...a),
  whenSettled: () => settle(),
}));

const { createPrefs, blacklistOf } = await import("../prefs");
const { createSession } = await import("../session");
const { createFavs, favCountOf, favedOf } = await import("../favs");
const { createRegistry, feedKey, IDLE_MS, MAX_FEEDS } = await import("../feeds");

let ls: Map<string, string>;
beforeEach(() => {
  ls = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
  });
  getCurrentUser.mockReset();
  settle = () => Promise.resolve();
});

const KEY = { username: "fox", apiKey: "k123" };
const user = (blacklist = "gore") => ({ id: 1, name: "fox", blacklisted_tags: blacklist });
const saved = (k: string) => JSON.parse(ls.get(`e6ss:v1:${k}`) ?? "null");

describe("session", () => {
  it("distinguishes an explicitly saved list from the legacy prefill", () => {
    ls.set("e6ss:v1:search", JSON.stringify({ blacklist: LEGACY_ANONYMOUS_BLACKLIST }));
    const prefs = createPrefs();
    expect(blacklistOf(prefs.store.get())).toBe("");
    prefs.editBlacklist(() => LEGACY_ANONYMOUS_BLACKLIST);
    expect(blacklistOf(createPrefs().store.get())).toBe(LEGACY_ANONYMOUS_BLACKLIST);
  });

  it("verifies a remembered key and syncs the account blacklist into saved prefs", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    getCurrentUser.mockResolvedValue(user("gore\nscat"));
    const prefs = createPrefs();
    const s = createSession(null, prefs);
    expect(s.store.get()).toMatchObject({ creds: KEY, remember: true, link: false });
    await s.verify();
    expect(s.store.get().user?.name).toBe("fox");
    expect(saved("search").blacklist).toBe("gore\nscat");
    expect(saved("accountBlacklist")).toBe("gore\nscat");
  });

  it("signing out takes the account's blacklist lines and leaves yours, one you both have included", async () => {
    const prefs = createPrefs();
    prefs.editBlacklist(() => "mine\ngore");
    const s = createSession(null, prefs);
    getCurrentUser.mockResolvedValue(user("gore\nscat"));
    await s.signIn(KEY, true);
    expect(blacklistOf(prefs.store.get())).toBe("mine\ngore\nscat");
    await s.importBlacklist(); // a second sync keeps them apart
    prefs.editBlacklist((b) => `${b}\nlater`);
    s.signOut();
    expect(blacklistOf(prefs.store.get())).toBe("mine\ngore\nlater");
    expect(saved("search").blacklist).toBe("mine\ngore\nlater");
    expect(saved("accountBlacklist")).toBeNull();
    expect([...ls.values()].join()).not.toContain("scat");
  });

  it.each([true, false])("keeps manually added legacy rules through sync and sign-out with Remember = %s", async (remember) => {
    const local = "young -rating:s\nGore";
    const prefs = createPrefs();
    prefs.editBlacklist(() => local);
    const s = createSession(null, prefs);
    getCurrentUser.mockResolvedValue(user("gore\naccount_only"));
    await s.signIn(KEY, remember);
    expect(blacklistOf(prefs.store.get())).toBe(`${local}\naccount_only`);
    getCurrentUser.mockResolvedValue(user("replacement"));
    await s.importBlacklist();
    expect(blacklistOf(prefs.store.get())).toBe(`${local}\nreplacement`);
    s.signOut();
    expect(blacklistOf(createPrefs().store.get())).toBe(local);
  });

  it.each([true, false])("keeps a rule removed and then re-added locally with Remember = %s", async (remember) => {
    const prefs = createPrefs();
    const s = createSession(null, prefs);
    getCurrentUser.mockResolvedValue(user("gore\naccount_only"));
    await s.signIn(KEY, remember);
    prefs.editBlacklist(() => "account_only");
    prefs.editBlacklist((lines) => `${lines}\ngore`);
    getCurrentUser.mockResolvedValue(user("account_only"));
    await s.importBlacklist();
    s.signOut();
    expect(blacklistOf(createPrefs().store.get())).toBe("gore");
  });

  it("without Remember the account's lines are in force but never on the device, whatever is saved meanwhile", async () => {
    const prefs = createPrefs();
    prefs.editBlacklist(() => "mine");
    const s = createSession(null, prefs);
    getCurrentUser.mockResolvedValue(user("gore\nscat"));
    await s.signIn(KEY, false);
    expect(blacklistOf(prefs.store.get())).toBe("mine\ngore\nscat");
    prefs.setSearch({ ...prefs.store.get().search, tags: "wolf" });
    prefs.editBlacklist((b) => `${b}\nlater`);
    getCurrentUser.mockResolvedValue(user("gore\nnew_rule"));
    await s.importBlacklist();
    expect(blacklistOf(prefs.store.get())).toBe("mine\nlater\ngore\nnew_rule");
    expect(saved("search").blacklist).toBe("mine\nlater");
    expect([...ls.values()].join()).not.toMatch(/gore|scat|new_rule/);
    s.signOut();
    expect(blacklistOf(prefs.store.get())).toBe("mine\nlater");
  });

  it("another account without Remember takes the first one's lines off the device too", async () => {
    const prefs = createPrefs();
    const s = createSession(null, prefs);
    getCurrentUser.mockResolvedValue(user("gore"));
    await s.signIn(KEY, true);
    getCurrentUser.mockResolvedValue({ id: 2, name: "cat", blacklisted_tags: "scat" });
    await s.signIn({ username: "cat", apiKey: "k2" }, false);
    expect(blacklistOf(prefs.store.get())).toBe("scat");
    expect([...ls.values()].join()).not.toMatch(/gore|scat/);
  });

  it("is signed in from the first paint with a remembered key and the account e621 confirmed last time", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    ls.set("e6ss:v1:account:fox", JSON.stringify(user()));
    let resolve!: (u: unknown) => void;
    getCurrentUser.mockReturnValue(new Promise((r) => (resolve = r)));
    const s = createSession(null, createPrefs());
    // Before e621 answers: ready, as fox.
    expect(s.store.get()).toMatchObject({ ready: true, user: { id: 1, name: "fox" } });
    const v = s.verify();
    resolve(user("gore\nnew_rule"));
    await v;
    expect(saved("account:fox")).toMatchObject({ id: 1, name: "fox", blacklisted_tags: "gore\nnew_rule" });
    // The account record never holds the key.
    expect(JSON.stringify(saved("account:fox"))).not.toContain("k123");
  });

  it("checks a saved key first, before any screen's request, and is checked only once e621 answers (review, 2026-12-07)", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    ls.set("e6ss:v1:account:fox", JSON.stringify(user()));
    let answer!: (u: unknown) => void;
    getCurrentUser.mockReturnValue(new Promise((r) => (answer = r)));
    const s = createSession(null, createPrefs());
    // signed in from the saved account at once, but its blacklist is last visit's until e621 answers
    expect(s.store.get()).toMatchObject({ ready: true, checked: false });
    const v = s.verify();
    expect(getCurrentUser).toHaveBeenCalledWith(KEY);
    answer(user());
    await v;
    expect(s.store.get()).toMatchObject({ checked: true });
  });

  it("signs the saved account out when e621 refuses the key, and keeps it when e621 can't be reached", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    ls.set("e6ss:v1:account:fox", JSON.stringify(user()));
    getCurrentUser.mockRejectedValue(new TypeError("Failed to fetch"));
    const offline = createSession(null, createPrefs());
    await expect(offline.verify()).rejects.toThrow(/Failed to fetch/);
    expect(offline.store.get().user?.name).toBe("fox");
    getCurrentUser.mockRejectedValue(new E621Error("Invalid API key", 401));
    const refused = createSession(null, createPrefs());
    await expect(refused.verify()).rejects.toThrow(/didn't accept/);
    expect(refused.store.get()).toMatchObject({ user: null, ready: true });
    expect(saved("account:fox")).toBeNull();
  });

  it("keeps the saved key when e621 answers with a page (status 0, a Cloudflare challenge), and drops it when e621 refuses it (403)", async () => {
    const { E621Error } = await import("@/lib/e621/client");
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    getCurrentUser.mockRejectedValue(new E621Error("e621 sent a page instead of data (it may be blocked)", 0));
    const s = createSession(null, createPrefs());
    await s.verify().catch(() => {});
    expect(s.store.get().creds).toEqual(KEY);
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    getCurrentUser.mockRejectedValue(new E621Error("Access denied", 403));
    const t = createSession(null, createPrefs());
    await t.verify().catch(() => {});
    expect(t.store.get().creds).toBeNull();
  });

  it("keeps the account only with Remember, and forgets it on sign-out", async () => {
    getCurrentUser.mockResolvedValue(user());
    const s = createSession(null, createPrefs());
    await s.signIn(KEY, false);
    expect(saved("account:fox")).toBeNull();
    await s.signIn(KEY, true);
    expect(saved("account:fox")).toMatchObject({ name: "fox" });
    s.signOut();
    expect(saved("account:fox")).toBeNull();
  });

  it("keeps the goo on the device only with Remember, and wipes it on sign-out", async () => {
    const { getGoo } = await import("../goo");
    const { storage, saveGoo, loadGoo } = await import("@/lib/storage");
    getCurrentUser.mockResolvedValue(user());
    const s = createSession(null, createPrefs());
    await s.signIn(KEY, false);
    saveGoo(3, false);
    expect(saved("goo")).toBeNull(); // this tab only (sessionStorage)
    await s.signIn(KEY, true);
    expect(storage.loadCredentials()).toEqual(KEY);
    saveGoo(4, true);
    expect(saved("goo")).toBe(4);
    expect(loadGoo()).toBe(4);
    getGoo().add(2);
    const wipes = getGoo().store.get().wipes;
    s.signOut();
    expect(getGoo().store.get()).toEqual({ count: 0, wipes: wipes + 1 });
    expect(saved("goo")).toBeNull();
  });

  it("uses a link's key for this tab only: nothing saved, the saved key untouched", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify({ username: "me", apiKey: "mine" }));
    getCurrentUser.mockResolvedValue(user("sharer_rule"));
    const prefs = createPrefs();
    const s = createSession("#u=fox&k=k123", prefs);
    expect(s.store.get()).toMatchObject({ creds: KEY, link: true, remember: false });
    await s.verify();
    expect(blacklistOf(prefs.store.get())).toBe("sharer_rule");
    expect(saved("search")).toBeNull();
    s.signOut();
    expect(saved("creds")).toEqual({ username: "me", apiKey: "mine" });
    expect(prefs.store.get().visitBlacklist).toBeNull();
  });

  it("Pred mode is off for whoever signs in next, and stays for the same account", async () => {
    const prefs = createPrefs();
    const s = createSession("", prefs);
    getCurrentUser.mockResolvedValue({ ...user(""), id: 1, name: "Foxy" });
    await s.signIn(KEY, true);
    const on = () => prefs.setSearch({ ...prefs.store.get().search, pred: true, predCompare: true });
    on();
    // the same account with a new key
    getCurrentUser.mockResolvedValue({ ...user(""), id: 1, name: "foxy" });
    await s.signIn({ ...KEY, apiKey: "new" }, true);
    expect(prefs.store.get().search.pred).toBe(true);
    getCurrentUser.mockResolvedValue({ ...user(""), id: 2, name: "otter" });
    await s.signIn({ username: "otter", apiKey: "k" }, true);
    expect(prefs.store.get().search).not.toHaveProperty("pred");
    expect(prefs.store.get().search).not.toHaveProperty("predCompare");
    // someone who didn't choose Remember closed the tab; the next to sign in didn't turn it on
    on();
    const later = createSession("", prefs);
    later.store.set((x) => ({ ...x, creds: null, user: null }));
    await later.signIn({ username: "otter", apiKey: "k" }, true);
    expect(prefs.store.get().search).not.toHaveProperty("pred");
    // the same person after a key e621 refused: their looks are still here, and so is the switch
    on();
    ls.set("e6ss:v1:pred-owner", JSON.stringify("Otter"));
    later.store.set((x) => ({ ...x, creds: null, user: null }));
    await later.signIn({ username: "otter", apiKey: "k2" }, true);
    expect(prefs.store.get().search.pred).toBe(true);
    s.signOut();
    expect(prefs.store.get().search).not.toHaveProperty("pred");
    expect((saved("search") as { pred?: boolean } | null)?.pred).toBeUndefined();
  });

  it("a link's tab never writes this browser's goo", async () => {
    const { getGoo } = await import("../goo");
    ls.set("e6ss:v1:creds", JSON.stringify({ username: "me", apiKey: "mine" }));
    ls.set("e6ss:v1:goo", "5");
    getCurrentUser.mockResolvedValue(user());
    const s = createSession("#u=fox&k=k123", createPrefs());
    await s.verify();
    getGoo().add(3);
    expect(saved("goo")).toBe(5);
  });

  it("sign-out takes For You's read of the favorites with it", async () => {
    getCurrentUser.mockResolvedValue(user());
    const s = createSession(null, createPrefs());
    await s.signIn(KEY, true);
    ls.set("e6ss:v1:profile:fox", JSON.stringify({ username: "fox" }));
    s.signOut();
    expect(saved("profile:fox")).toBeNull();
  });

  it("ignores a verify that a sign-out overtook", async () => {
    ls.set("e6ss:v1:creds", JSON.stringify(KEY));
    let resolve!: (u: unknown) => void;
    getCurrentUser.mockReturnValue(new Promise((r) => (resolve = r)));
    const s = createSession(null, createPrefs());
    const v = s.verify();
    s.signOut();
    resolve(user());
    await v;
    expect(s.store.get().user).toBeNull();
  });

  it("signs in, saving the key only with Remember, and refuses an anonymous answer", async () => {
    const s = createSession(null, createPrefs());
    getCurrentUser.mockResolvedValue({ id: null, name: "Anonymous" });
    await expect(s.signIn(KEY, true)).rejects.toThrow(/didn't accept/);
    getCurrentUser.mockResolvedValue(user());
    await s.signIn(KEY, false);
    expect(saved("creds")).toBeNull();
    await s.signIn(KEY, true);
    expect(saved("creds")).toEqual(KEY);
    s.setShareSignIn(true);
    s.signOut();
    expect(saved("creds")).toBeNull();
    expect(s.store.get().shareSignIn).toBe(false);
  });
});

describe("prefs", () => {
  it("keeps recent searches unique and newest first", () => {
    const p = createPrefs();
    p.addHistory("wolf");
    p.addHistory("fox");
    p.addHistory("wolf ");
    expect(p.store.get().history.map((h) => h.tags)).toEqual(["wolf", "fox"]);
    p.clearHistory();
    expect(saved("history")).toEqual([]);
  });

  it("keeps a link visit's blacklist unsaved; a blacklist edit goes to your own list too", () => {
    const p = createPrefs();
    p.syncAccount("sharer", true);
    expect(blacklistOf(p.store.get())).toBe("sharer");
    p.setSearch({ ...p.store.get().search, tags: "x" });
    expect(saved("search").blacklist ?? "").toBe("");
    expect(blacklistOf(p.store.get())).toBe("sharer");
    p.editBlacklist((b) => (b ? `${b}\nmine` : "mine"));
    expect(saved("search").blacklist).toBe("mine");
    expect(blacklistOf(p.store.get())).toBe("sharer\nmine");
    // Editing the saved list itself adopts it and ends the visit's.
    p.setSearch({ ...p.store.get().search, blacklist: "mine\nother" });
    expect(p.store.get().visitBlacklist).toBeNull();
  });

  it("keeps For You's media, date and score across visits, and nothing else", () => {
    const p = createPrefs();
    p.setForYou({ ...DEFAULT_FILTERS, order: "score", hideFaved: true, minScore: 50, media: { image: false, gif: false, video: true } });
    expect(saved("forYou")).toEqual({ media: { image: false, gif: false, video: true }, date: DEFAULT_FILTERS.date, minScore: 50 });
    const again = createPrefs().store.get().forYou;
    expect(again).toEqual({ ...DEFAULT_FILTERS, minScore: 50, media: { image: false, gif: false, video: true } });
  });

  it("reads a malformed For You setting as the default", () => {
    ls.set("e6ss:v1:forYou", JSON.stringify({ media: { image: false, gif: 0, video: "yes" }, minScore: 1.5 }));
    expect(createPrefs().store.get().forYou).toEqual(DEFAULT_FILTERS);
  });
});

describe("favs", () => {
  const post = makePost({ id: e6Id(7), stats: { fav_count: 10, is_favorited: false } });

  it("shows a toggle at once, folds it into the count, and sends the last intent", async () => {
    const add = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    const errors: string[] = [];
    const f = createFavs(() => KEY, (m) => errors.push(m), { add, remove });
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(true);
    expect(favCountOf(f.store.get(), post)).toBe(11);
    f.toggle(post);
    f.toggle(post);
    await vi.waitFor(() => expect(f.store.get().changed).toBe(1));
    // The first op sent "on"; the later two settled on "on" again, so nothing more went out.
    expect(add).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    // A refetched post that already counts the fav isn't counted twice.
    expect(favCountOf(f.store.get(), { ...post, stats: { ...post.stats, fav_count: 11, is_favorited: true } })).toBe(11);
  });

  it("treats 'already favorited' as done, and rolls back a real failure", async () => {
    const errors: string[] = [];
    const add = vi.fn().mockRejectedValueOnce(new E621Error("already", 422)).mockRejectedValueOnce(new E621Error("down", 500));
    const f = createFavs(() => KEY, (m) => errors.push(m), { add, remove: vi.fn() });
    f.toggle(post);
    await vi.waitFor(() => expect(f.store.get().changed).toBe(1));
    expect(favedOf(f.store.get(), post)).toBe(true);
    const other = makePost({ id: e6Id(8) });
    f.toggle(other);
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(favedOf(f.store.get(), other)).toBe(false);
    expect(errors[0]).toMatch(/Favorite failed: down/);
  });

  it("asks to sign in when signed out", async () => {
    const errors: string[] = [];
    const f = createFavs(() => null, (m) => errors.push(m), { add: vi.fn(), remove: vi.fn() });
    f.toggle(post);
    await vi.waitFor(() => expect(errors).toEqual(["Sign in to favorite"]));
    expect(favedOf(f.store.get(), post)).toBe(false);
  });

  it("forgets every toggle on reset, even one still in flight", async () => {
    let finish = () => {};
    const add = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const f = createFavs(() => KEY, () => {}, { add, remove: vi.fn() });
    f.toggle(post);
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    f.reset();
    expect(favedOf(f.store.get(), post)).toBe(false);
    finish();
    await new Promise((r) => setTimeout(r, 0));
    expect(f.store.get().changed).toBe(0);
    expect(favedOf(f.store.get(), post)).toBe(false);
  });
});

describe("feed registry", () => {
  const env = { ratings: { s: true, q: true, e: true }, creds: null, user: null };
  const spec = (tags: string) => ({ kind: "search" as const, tags, filters: DEFAULT_FILTERS });

  it("shares a feed by what it searches", () => {
    const r = createRegistry(() => vi.fn().mockResolvedValue([]));
    expect(r.get(spec("wolf"), env)).toBe(r.get(spec(" wolf"), env));
    expect(r.get(spec("wolf"), env)).not.toBe(r.get(spec("wolf"), { ...env, ratings: { s: true, q: false, e: false } }));
    expect(feedKey({ ...spec(""), kind: "favorites" }, { ...env, user: { name: "fox" } })).toContain("fav:fox");
    expect(feedKey({ ...spec("a"), filters: { ...DEFAULT_FILTERS, hideFaved: true } }, { ...env, user: { name: "fox" } })).toContain(
      "-fav:fox",
    );
  });

  it("hides newly blacklisted posts in place, and starts over when a rule goes", async () => {
    const posts = [makePost({ id: e6Id(1), tagList: ["wolf"] }), makePost({ id: e6Id(2), tagList: ["wolf", "gore"] })];
    const r = createRegistry(() => vi.fn().mockResolvedValue(posts));
    const f = r.get(spec("wolf"), env);
    await f.queue.ensure(0);
    expect(f.queue.posts.map((p) => p.id)).toEqual([1, 2]);
    r.setBlacklist("gore");
    expect(f.queue.posts.map((p) => p.id)).toEqual([1]);
    expect(r.get(spec("wolf"), env)).toBe(f);
    r.setBlacklist("");
    expect(r.generation.get()).toBe(1);
    expect(r.get(spec("wolf"), env)).not.toBe(f);
  });

  it("keeps at most 8 feeds, never one on screen, and drops idle ones after 5 minutes", () => {
    let t = 0;
    const r = createRegistry(() => vi.fn().mockResolvedValue([]), () => t);
    const held = r.get(spec("held"), env);
    const release = r.retain(held);
    for (let i = 0; i < MAX_FEEDS + 3; i++) {
      t++;
      r.get(spec(`t${i}`), env);
    }
    expect(r.size()).toBe(MAX_FEEDS);
    expect(r.peek(held.key)).toBe(held);
    release();
    t += IDLE_MS + 1;
    r.get(spec("fresh"), env);
    expect(r.size()).toBe(1);
  });

  it("cancels an evicted feed's waiting request without an error, and pages it again on asking", async () => {
    let t = 0;
    const signals: AbortSignal[] = [];
    const r = createRegistry(
      () =>
        vi.fn((_tags, _page, _limit, opts?: { signal?: AbortSignal }) => {
          signals.push(opts!.signal!);
          return signals.length === 1
            ? new Promise<never>((_, reject) => opts!.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))))
            : Promise.resolve([makePost({ id: e6Id(1) })]);
        }),
      () => t,
    );
    const f = r.get(spec("old"), env);
    const loading = f.queue.ensure(0);
    t += IDLE_MS + 1;
    r.get(spec("new"), env);
    expect(r.peek(f.key)).toBeUndefined();
    await loading;
    expect(signals[0].aborted).toBe(true);
    expect(f.queue.error).toBeNull();
    await f.queue.ensure(0);
    expect(f.queue.posts.map((p) => p.id)).toEqual([1]);
  });

  it("never evicts a kept feed; its owner drops it", () => {
    let t = 0;
    const r = createRegistry(() => vi.fn().mockResolvedValue([]), () => t);
    const queue = {
      posts: [],
      exhausted: true,
      loading: false,
      error: null,
      stats: { hidden: 0, blacklisted: 0 },
      query: "",
      ensure: async () => {},
      remove() {},
      patch() {},
      retry() {},
      setRules() {},
    };
    const kept = r.custom("ranked", () => queue, { keep: true });
    for (let i = 0; i < MAX_FEEDS + 3; i++) {
      t += IDLE_MS + 1;
      r.get(spec(`t${i}`), env);
    }
    expect(r.peek("ranked")).toBe(kept);
    r.drop("ranked");
    expect(r.peek("ranked")).toBeUndefined();
    // a refresh of a feed already evicted still moves the screens holding it on
    const g = r.generation.get();
    r.drop("ranked");
    expect(r.generation.get()).toBe(g + 1);
  });

  it("an account change tells the screens to ask again even when no feed of it is left to drop (a hidden screen still holds an evicted one)", () => {
    const r = createRegistry(() => vi.fn().mockResolvedValue([]));
    const queue = { posts: [], exhausted: false, loading: false, error: null, stats: { hidden: 0, blacklisted: 0 }, query: "", ensure: async () => {}, remove() {}, patch() {}, retry() {}, setRules() {} };
    const f = r.custom("ib:x", () => queue);
    r.drop(f.key);
    expect(r.peek("ib:x")).toBeUndefined();
    const g = r.generation.get();
    r.dropWhere("ib:");
    expect(r.generation.get()).toBe(g + 1);
  });

  it("tells a reader of `bound` when a screen binds its feed, after the render that bound it, and not for the same feed again", async () => {
    const r = createRegistry(() => vi.fn().mockResolvedValue([]));
    const f = r.get(spec("wolf"), env);
    // the show over a screen reads before the screen has bound: nothing there yet
    expect(r.bound("entry")).toBeUndefined();
    const heard = vi.fn();
    r.bindings.subscribe(heard);
    r.bind("entry", f);
    // a screen binds while it renders: a store set then would be a setState inside another component's render
    expect(heard).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(heard).toHaveBeenCalledOnce();
    expect(r.bound("entry")).toBe(f);
    r.bind("entry", f);
    await Promise.resolve();
    expect(heard).toHaveBeenCalledOnce();
    const g = r.get(spec("fox"), env);
    r.bind("entry", g);
    await Promise.resolve();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(r.bound("entry")).toBe(g);
  });

  describe("a feed nobody holds any more is cancelled", () => {
    const fake = () => ({
      posts: [],
      exhausted: false,
      loading: false,
      error: null,
      stats: { hidden: 0, blacklisted: 0 },
      query: "",
      ensure: async () => {},
      remove() {},
      patch() {},
      retry() {},
      setRules() {},
      cancel: vi.fn(),
    });
    const make = (r: ReturnType<typeof createRegistry>, key: string, opts?: { keep?: boolean }) => {
      const q = fake();
      return { f: r.custom(key, () => q, opts), q };
    };

    it("when its last screen lets go and no history entry is bound to it", () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      const { f, q } = make(r, "ib:a");
      const release = r.retain(f);
      release();
      expect(q.cancel).toHaveBeenCalledOnce();
      // still there, with what it loaded: tapped back, it is found
      expect(r.peek("ib:a")).toBe(f);
    });

    it("not while another screen shows it, nor while a (hidden) entry is bound to it", () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      const { f, q } = make(r, "ib:a");
      const one = r.retain(f);
      const two = r.retain(f);
      one();
      expect(q.cancel).not.toHaveBeenCalled();
      r.bind("hidden-entry", f);
      two();
      // a hidden screen's effects are off (refs 0) yet its player still pages this feed
      expect(q.cancel).not.toHaveBeenCalled();
    });

    it("when a chip change moves the entry's binding to another feed, and nothing else holds the old one", async () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      const a = make(r, "ib:a");
      const b = make(r, "ib:b");
      r.bind("entry", a.f);
      const release = r.retain(a.f);
      // the screen renders with the new feed (binds), then its effect lets the old one go
      r.bind("entry", b.f);
      // the old screen's effect hasn't let go yet
      expect(a.q.cancel).not.toHaveBeenCalled();
      release();
      await Promise.resolve();
      expect(a.q.cancel).toHaveBeenCalled();
      expect(b.q.cancel).not.toHaveBeenCalled();
    });

    it("a bind cancels the feed it left only after the render: no store notification inside bind, and not if it was held again meanwhile", async () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      let onChange = () => {};
      const loading = { ...fake(), loading: true, cancel: vi.fn(() => onChange()) };
      const a = r.custom("ib:a", (change) => ((onChange = change), loading));
      const b = make(r, "ib:b");
      const heard = vi.fn();
      a.version.subscribe(heard);
      r.bind("entry", a);
      r.bind("entry", b.f);
      // a loading queue's cancel notifies its subscribers: not while a screen renders
      expect(loading.cancel).not.toHaveBeenCalled();
      expect(heard).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(loading.cancel).toHaveBeenCalledOnce();
      expect(heard).toHaveBeenCalled();
      // a screen that showed the old feed again before the microtask keeps it
      const c = make(r, "ib:c");
      const d = make(r, "ib:d");
      r.bind("e2", c.f);
      r.bind("e2", d.f);
      r.retain(c.f);
      await Promise.resolve();
      expect(c.q.cancel).not.toHaveBeenCalled();
    });

    it("another entry still bound to the old feed keeps it", async () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      const a = make(r, "ib:a");
      const b = make(r, "ib:b");
      r.bind("under", a.f);
      r.bind("entry", a.f);
      r.bind("entry", b.f);
      await Promise.resolve();
      expect(a.q.cancel).not.toHaveBeenCalled();
    });

    it("never a kept feed (For You's rankings), and a bump of `generation` by dropWhere still always happens", () => {
      const r = createRegistry(() => vi.fn().mockResolvedValue([]));
      const { f, q } = make(r, "ranked", { keep: true });
      r.retain(f)();
      expect(q.cancel).not.toHaveBeenCalled();
      const g = r.generation.get();
      r.dropWhere("nothing:");
      expect(r.generation.get()).toBe(g + 1);
    });
  });

  it("stops and drops For You's kept rankings when the account leaves, and only those", () => {
    const r = createRegistry(() => vi.fn().mockResolvedValue([]));
    const dispose = vi.fn();
    const queue = {
      posts: [],
      exhausted: false,
      loading: true,
      error: null,
      stats: { hidden: 0, blacklisted: 0 },
      query: "",
      ensure: async () => {},
      remove() {},
      patch() {},
      retry() {},
      setRules() {},
      dispose,
    };
    r.custom("ranked", () => queue, { keep: true });
    const plain = r.get(spec("wolf"), env);
    const g = r.generation.get();
    r.dropKept();
    expect(dispose).toHaveBeenCalledOnce();
    expect(r.peek("ranked")).toBeUndefined();
    expect(r.peek(plain.key)).toBe(plain);
    expect(r.generation.get()).toBe(g + 1);
  });
});
