import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { e6Id } from "@/lib/ib/ids";
import type { IbFeedSpec } from "@/lib/ib/feeds";
import { makePost } from "./fixtures";
import { submission, unsent } from "./ib-fixtures";

/**
 * The Inkbunny guest screens, below the DOM (S1f; docs/inkbunny/UX.md §3–§5, §15; ENGINEERING §2, §4, §7):
 * feed specs and keys, the URL codec, the autosuggest parsing and its pace, a held tag by site, share
 * links, and that For You never receives an Inkbunny post (O6.9). The screens themselves are in e2e.
 */
// what a held tag calls: the navigation and the blacklist, replaced so the test reads the calls
const nav = vi.hoisted(() => ({ openIbArtist: vi.fn(), openIbResults: vi.fn() }));
const actions = vi.hoisted(() => ({ blacklistLine: vi.fn() }));
vi.mock("@/screens/ib/nav", () => nav);
vi.mock("@/screens/actions", () => actions);

let ib: typeof import("@/lib/ib");
let params: typeof import("@/screens/ib/params");
let suggest: typeof import("@/lib/ib/suggest");

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  ib = await import("@/lib/ib");
  params = await import("@/screens/ib/params");
  suggest = await import("@/lib/ib/suggest");
});
afterAll(() => vi.unstubAllEnvs());

const ALL = { s: true, q: true, e: true };
const MEDIA = { image: true, gif: true, video: true };
const env = (over = {}) => ({ ratings: ALL, media: MEDIA, user: null, ...over });
const call = vi.fn(async (script: string, fields: Record<string, string>) => {
  void fields;
  if (script === "username_autosuggest") return { results: [{ id: "77", value: "Some_Fan" }] };
  return {};
});
const fields = (spec: IbFeedSpec) => ib.searchFields(spec, call as never)({});

describe("feed specs: the chips' fields (UX §3, §4, §5)", () => {
  it("an artist's gallery or scraps, newest by default, by favorites on Popular", async () => {
    expect(await fields({ kind: "artist", name: "Fox_Painter" })).toEqual({ username: "Fox_Painter", scraps: "no" });
    expect(await fields({ kind: "artist", name: "Fox_Painter", order: "new" })).toEqual({ username: "Fox_Painter", scraps: "no" });
    expect(await fields({ kind: "artist", name: "Fox_Painter", scraps: true, order: "pop" })).toEqual({ username: "Fox_Painter", scraps: "only", orderby: "favs" });
  });

  it("a keyword search, newest or by favorites", async () => {
    expect(await fields({ kind: "search", text: "  red   fox " })).toMatchObject({ text: "red   fox", keywords: "yes" });
    expect(await fields({ kind: "search", text: "red fox" })).not.toHaveProperty("orderby");
    expect(await fields({ kind: "search", text: "red fox", order: "pop" })).toMatchObject({ orderby: "favs" });
    expect(await fields({ kind: "search", text: "   " })).toBeNull();
  });

  it("Popular's spans are Today, Week and Month: dayslimit 1, 7, 30, by favorites", async () => {
    for (const d of ib.POPULAR_DAYS) expect(await fields({ kind: "popular", days: d })).toEqual({ orderby: "favs", dayslimit: String(d) });
    expect(ib.POPULAR_DAYS).toEqual([1, 7, 30]);
  });

  it("favorites by name are in the order they were favorited, by the name's id", async () => {
    expect(await fields({ kind: "favs", name: "Some_Fan" })).toEqual({ favs_user_id: "77", orderby: "fav_datetime" });
  });
});

describe("feed keys name everything that changes the posts", () => {
  const key = (spec: IbFeedSpec, over = {}) => ib.ibFeedKey(spec, env(over));
  it("order, scraps, span, text, ratings, media and who reads each make their own key; an unset order is Newest", () => {
    const base = key({ kind: "artist", name: "x" });
    expect(key({ kind: "artist", name: "x", order: "new" })).toBe(base);
    expect(key({ kind: "artist", name: "x", scraps: false })).toBe(base);
    for (const other of [
      key({ kind: "artist", name: "x", order: "pop" }),
      key({ kind: "artist", name: "x", scraps: true }),
      key({ kind: "artist", name: "y" }),
      key({ kind: "artist", name: "x" }, { ratings: { ...ALL, e: false } }),
      key({ kind: "artist", name: "x" }, { media: { ...MEDIA, video: false } }),
      key({ kind: "artist", name: "x" }, { user: "someone" }),
    ])
      expect(other).not.toBe(base);
    expect(new Set([1, 7, 30].map((days) => key({ kind: "popular", days }))).size).toBe(3);
    expect(key({ kind: "search", text: "red fox" })).not.toBe(key({ kind: "search", text: "red fox", order: "pop" }));
    expect(key({ kind: "search", text: " red fox " })).toBe(key({ kind: "search", text: "red fox" }));
    expect(base.startsWith("ib:")).toBe(true);
  });
});

describe("names are case-blind in a feed's key (S1f round 1)", () => {
  it("/ib-artist/Fox and /ib-artist/fox are one feed, and so are their favorites", () => {
    const key = (spec: IbFeedSpec) => ib.ibFeedKey(spec, env());
    expect(key({ kind: "artist", name: "Fox_Painter" })).toBe(key({ kind: "artist", name: "fox_painter" }));
    expect(key({ kind: "favs", name: "Fox" })).toBe(key({ kind: "favs", name: "fox" }));
    expect(key({ kind: "artist", name: "fox" })).not.toBe(key({ kind: "favs", name: "fox" }));
  });
});

describe("the address: blank text (S1f round 1)", () => {
  it("a blank text is Search, not Results", async () => {
    const { parseRoute, screenPath } = await import("@/nav/routes");
    expect(parseRoute("/search", "?site=ib&text=", true).screen).toEqual({ kind: "search", site: "ib" });
    expect(parseRoute("/search", "?site=ib&text=%20%20", true).screen).toEqual({ kind: "search", site: "ib" });
    expect(parseRoute("/search", "?site=ib&text=fox", true).screen.kind).toBe("results");
    // Popular's span is no longer in the address (Popular is a tab, whose address has no parameters)
    expect(parseRoute("/search", "?span=day", true).screen).toEqual({ kind: "search" });
    expect(screenPath({ kind: "search" })).toBe("/search");
  });
});

describe("is there such an artist? (S1f round 1)", () => {
  it("yes for the exact name, no only when nothing starts with it, unsure when other names came back; asked once", async () => {
    const { userKnown } = await import("@/screens/ib/IbArtist");
    const reply = (...names: string[]) => vi.fn(async () => ({ results: names.map((value) => ({ id: "1", value })) }));
    const yes = reply("Other", "FOX");
    expect(await userKnown("Fox", yes as never)).toBe("yes");
    expect(await userKnown("fox", yes as never)).toBe("yes");
    expect(yes).toHaveBeenCalledTimes(1);
    expect(await userKnown("nobody_x", reply() as never)).toBe("no");
    expect(await userKnown("some_longer", reply("Some_Longer_Name") as never)).toBe("unsure");
    // no list at all is not "nothing starts with it"; neither is a name too short for the lookup
    expect(await userKnown("odd", vi.fn(async () => ({})) as never)).toBe("unsure");
    expect(await userKnown("odd2", vi.fn(async () => ({ results: "x" })) as never)).toBe("unsure");
    const never = vi.fn(async () => ({ results: [] }));
    expect(await userKnown("ab", never as never)).toBe("unsure");
    expect(never).not.toHaveBeenCalled();
  });
});

describe("what a feed counts against itself (S1f round 1)", () => {
  const run = async (subs: ReturnType<typeof submission>[], ratings = ALL) => {
    ib.resetIbCap();
    ib.resetSubmissions();
    const c = vi.fn(async (script: string) =>
      script === "search" ? { rid: "r", pages_count: "1", submissions: subs.map((s) => ({ submission_id: s.submission_id })) } : { submissions: subs },
    );
    const q = new ib.IbQueue("q", ib.searchFields({ kind: "artist", name: "x" }, c as never), { ratings, media: MEDIA, rules: [], call: c as never });
    await q.ensure(0);
    return q;
  };
  it("posts the ratings leave out are counted as rated, not as needing sign-in", async () => {
    const q = await run([submission(1, { rating_id: "2" }), submission(2, { rating_id: "2" })], { ...ALL, e: false });
    expect(q.posts).toHaveLength(0);
    expect(q.stats).toMatchObject({ rated: 2, hidden: 0, blacklisted: 0 });
  });
  it("a guest-blocked post needs sign-in; a friends-only one is counted apart; a hidden one is a guest's default (needs sign-in) or a member's setting (rated)", async () => {
    const q = await run([
      submission(1, { guest_block: "t", files: unsent() }),
      submission(2, { friends_only: "t", files: unsent() }),
      submission(3, { hidden: "t" }),
      submission(4),
      // a member's view of a guest-blocked post: the flag, and the file (3996334, live)
      submission(5, { guest_block: "t" }),
    ]);
    // signed out: the guest-blocked and the hidden one are both Inkbunny's guest defaults
    expect(q.stats.hidden).toBe(2);
    // only the friends-only one is "unavailable" (the artist's friends)
    expect(q.unavailable).toBe(1);
    expect(q.stats.rated ?? 0).toBe(0);
    expect(q.posts.map((p) => (p.id as unknown as number) / -10_000)).toEqual([4, 5]);
  });
  it("a member's hidden post is their own settings: counted with the ratings, not as needing a sign-in", async () => {
    const { getIbFlags } = await import("@/state/ibFlags");
    getIbFlags().setUser("me");
    onTestFinished(() => getIbFlags().setUser(null));
    const q = await run([submission(3, { hidden: "t" }), submission(4)]);
    expect(q.stats.rated).toBe(1);
    expect(q.stats.hidden).toBe(0);
    expect(q.unavailable).toBe(0);
  });
  it("the words count ratings too, and Inkbunny's own sign-in", () => {
    expect(params.ibNoMatch(0, { blacklisted: 0, hidden: 0, rated: 3 })).toBe("3 posts are left out by your ratings.");
    // two parts: "a and b"; three or more: the Oxford comma
    expect(params.ibNoMatch(1, { blacklisted: 0, hidden: 2 })).toBe("One filter is on and 2 posts need you signed in to Inkbunny.");
    expect(params.ibNoMatch(2, { blacklisted: 1, hidden: 0, rated: 3 })).toBe("Two filters are on, 3 posts are left out by your ratings, and 1 post is hidden by your blacklist.");
    expect(params.ibNoMatch(0, { blacklisted: 0, hidden: 0 })).toBe("Nothing on Inkbunny matches this search.");
  });
  it("an Inkbunny keyword in Recent is cut to 256 so it is read back", async () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    onTestFinished(() => void vi.unstubAllGlobals());
    vi.resetModules();
    const { getPrefs } = await import("@/state/prefs");
    getPrefs().addIbHistory(`  ${"x".repeat(300)}  `);
    expect(getPrefs().store.get().ib.history[0].tags).toHaveLength(256);
    const { storage } = await import("@/lib/storage");
    expect(storage.loadIbHistory()).toHaveLength(1);
  });
});

describe("the URL codec of the artist page and Results", () => {
  const view = (o = {}) => ({ segment: "gallery" as const, media: MEDIA, order: "new" as const, ...o });
  it("defaults write nothing; the segment, media and order round-trip", () => {
    expect(params.encodeArtist(view())).toBe("");
    expect(params.encodeArtist(view({ segment: "scraps" }))).toBe("s=scraps");
    expect(params.encodeArtist(view({ order: "pop", media: { image: true, gif: false, video: false } }))).toBe("m=i&o=pop");
    for (const v of [view({ segment: "scraps", order: "pop" }), view({ segment: "favs", media: { image: false, gif: true, video: true } })])
      expect(params.decodeArtist(params.encodeArtist(v))).toEqual(v);
  });
  it("Favorites have no order chip (they're in the order favorited); a stray value is the default", () => {
    expect(params.encodeArtist(view({ segment: "favs", order: "pop" }))).toBe("s=favs");
    expect(params.decodeArtist("s=favs&o=pop").order).toBe("new");
    expect(params.decodeArtist("s=nonsense&o=x&m=zzz")).toEqual(view());
    expect(params.decodeArtist("m=")).toEqual(view());
  });
  it("Results write site=ib&text first, so the route reads it as Inkbunny's (never e621 tags)", async () => {
    const q = params.encodeIbResults({ text: " red   fox ", media: MEDIA, order: "pop" });
    expect(q).toBe("site=ib&text=red+fox&o=pop");
    expect(params.decodeIbResults(q)).toEqual({ text: "red fox", media: MEDIA, order: "pop" });
    const { isIbResults } = await import("@/nav/routes");
    expect(isIbResults(q)).toBe(true);
  });
  it("the count line: 24 submissions, 1 scrap, 1.2k favorites", () => {
    expect(params.countLine(24, "gallery")).toBe("24 submissions");
    expect(params.countLine(1, "scraps")).toBe("1 scrap");
    expect(params.countLine(1234, "gallery")).toBe("1.2k submissions");
    expect(params.countLine(2000, "favs")).toBe("2k favorites");
    expect(params.countLine(0, "scraps")).toBe("0 scraps");
    expect(params.countLine(null, "gallery")).toBeNull();
  });
});

describe("IbQueue: the total and Try now", () => {
  it("reads results_count_all from the first search", async () => {
    ib.resetIbCap();
    ib.resetSubmissions();
    const c = vi.fn(async (script: string) =>
      script === "search" ? { rid: "r1", pages_count: "1", results_count_all: "1234", submissions: [{ submission_id: "1000" }] } : { submissions: [submission(1000)] },
    );
    const q = new ib.IbQueue("q", ib.searchFields({ kind: "artist", name: "x" }, c as never), { ratings: ALL, media: MEDIA, rules: [], call: c as never });
    expect(q.total).toBeNull();
    await q.ensure(0);
    expect(q.total).toBe(1234);
  });

  it("retryNow lifts Inkbunny's 30 s back-off and clears the error", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    onTestFinished(() => void vi.useRealTimers());
    vi.stubGlobal("sessionStorage", { getItem: () => "g", setItem: () => {}, removeItem: () => {} });
    const sent: number[] = [];
    let busy = true;
    vi.stubGlobal("fetch", async (url: string) => {
      sent.push(Date.now());
      void url;
      return busy ? new Response(JSON.stringify({ result: "busy" }), { status: 429 }) : new Response(JSON.stringify({ sid: "g", submissions: [] }), { status: 200 });
    });
    onTestFinished(() => void vi.unstubAllGlobals());
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    const lib = await import("@/lib/ib");
    const q = new lib.IbQueue("q", async () => ({ username: "x" }), { ratings: ALL, media: MEDIA, rules: [] });
    const first = q.ensure(0);
    await vi.advanceTimersByTimeAsync(2000);
    await first;
    expect(q.cause).toBe("busy");
    expect(q.error).toBe("Inkbunny asked us to slow down");
    // the screen counts to the lane's own end of pause, 30 s after the answer
    expect(q.resumeAt).toBeGreaterThan(Date.now() + 25_000);
    const asked = sent.length;
    busy = false;
    q.retryNow();
    expect(q.error).toBeNull();
    expect(q.resumeAt).toBeNull();
    void q.ensure(0);
    // a second apart, not thirty: the back-off is gone
    await vi.advanceTimersByTimeAsync(1500);
    expect(sent.length).toBeGreaterThan(asked);
    expect(lib.IB_CAP).toBe(600);
  });
});

describe("autocomplete (UX §5)", () => {
  it("keywords: the keyword and its count, from a number or its words, no repeats, no odd text", () => {
    const rows = suggest.parseKeywords({
      results: [
        { value: "red fox", info: "1,234 submissions" },
        { value: "Red Fox", info: "5 submissions" },
        { value: "foxtail", count: 12 },
        { value: "", info: "9" },
        { value: "x".repeat(65) },
        { value: "otter", info: "many" },
        null,
        7,
      ],
    });
    expect(rows).toEqual([
      { keyword: "red fox", count: 1234 },
      { keyword: "foxtail", count: 12 },
      { keyword: "otter", count: null },
    ]);
    expect(suggest.parseKeywords({})).toEqual([]);
    expect(suggest.parseKeywords({ results: "no" })).toEqual([]);
  });

  it("artists: names Inkbunny allows, with their avatar only when it's one of ours", () => {
    const rows = suggest.parseArtists({
      results: [
        { id: "1", value: "Fox_Painter", icon: "https://sf.ib.metapix.net/usericons/small/1/fox.png" },
        { id: "2", value: "Foxglove", icon: "https://evil.example/x.png" },
        { id: "3", value: "has space" },
        { id: "4", value: "fox_painter" },
        { id: "5", value: "Plain", icon: "" },
      ],
    });
    expect(rows).toEqual([
      { name: "Fox_Painter", icon: "https://ib-worker.test/img/usericons/small/1/fox.png" },
      { name: "Foxglove", icon: null },
      { name: "Plain", icon: null },
    ]);
  });

  it("one word may be a name; a phrase can't", () => {
    expect(suggest.mayBeArtist("fox")).toBe(true);
    expect(suggest.mayBeArtist("fox_painter-2")).toBe(true);
    expect(suggest.mayBeArtist("red fox")).toBe(false);
  });

  it("its constants: from 3 characters, after at least 250 ms of quiet (the field itself is in e2e/ib-screens.spec.ts)", () => {
    expect(suggest.SUGGEST_MIN).toBe(3);
    expect(suggest.SUGGEST_DEBOUNCE_MS).toBeGreaterThanOrEqual(250);
  });

  it("the rows: keywords, then artists, then 'Favorites of' the first artist", async () => {
    const { suggestionRows } = await import("@/screens/ib/IbSearchField");
    const rows = suggestionRows({ keywords: [{ keyword: "a b", count: 2 }], artists: [{ name: "One", icon: null }, { name: "Two", icon: null }] });
    expect(rows.map((r) => r.kind)).toEqual(["keyword", "artist", "artist", "favs"]);
    expect(rows[3]).toMatchObject({ artist: { name: "One" } });
    expect(suggestionRows({ keywords: [], artists: [] })).toEqual([]);
  });
});

describe("autocomplete goes through the lane (O1.1, O12.1)", () => {
  it("two suggestion calls are at least a second apart, to the app's own routes, as the user", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    onTestFinished(() => void vi.useRealTimers());
    vi.stubGlobal("sessionStorage", { getItem: () => "g", setItem: () => {}, removeItem: () => {} });
    const sent: { url: string; at: number; body: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      sent.push({ url, at: Date.now(), body: Object.fromEntries(new URLSearchParams(init.body as URLSearchParams)) });
      return new Response(JSON.stringify({ sid: "g", results: [] }), { status: 200 });
    });
    onTestFinished(() => void vi.unstubAllGlobals());
    vi.resetModules();
    const s = await import("@/lib/ib/suggest");
    const both = Promise.all([s.suggestKeywords("fox"), s.suggestArtists("fox")]);
    await vi.advanceTimersByTimeAsync(5000);
    await both;
    expect(sent.map((x) => x.url)).toEqual(["/ib/api/search_autosuggest.php", "/ib/api/username_autosuggest.php"]);
    expect(sent[0].body).toMatchObject({ keyword: "fox", sid: "g" });
    expect(sent[1].body).toMatchObject({ username: "fox", sid: "g" });
    expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(1000);
  });

  it("the word being typed is what's asked; the cache keeps the newest 100", async () => {
    const f = await import("@/screens/ib/IbSearchField");
    expect(f.lastWord("red fo")).toBe("fo");
    expect(f.lastWord("fox")).toBe("fox");
    // a trailing space or a tab doesn't make the word empty
    expect(f.lastWord("red fox ")).toBe("fox");
    expect(f.lastWord("red\tfox")).toBe("fox");
    expect(f.lastWord("red fox \t ")).toBe("fox");
    expect(f.lastWord("red\u00a0fo")).toBe("fo");
    expect(f.lastWord("red\r\nfo")).toBe("fo");
    expect(f.pickKeyword("red\u00a0fo", "fox")).toBe("red\u00a0fox");
    expect(f.pickKeyword("red fo", "foxy fan")).toBe("red foxy fan");
    expect(f.pickKeyword("red fo ", "foxy fan")).toBe("red foxy fan");
    expect(f.pickKeyword("red\tfo", "fox")).toBe("red\tfox");
    expect(f.pickKeyword("red fox ", "red fox")).toBe("red red fox");
    expect(f.pickKeyword("fo", "fox")).toBe("fox");
    for (let i = 0; i < f.CACHE_MAX + 20; i++) f.remember(`t${i}`, { term: `t${i}`, keywords: [], artists: [] });
    expect(f.cacheSize()).toBe(f.CACHE_MAX);
  });

  it("a request cancelled while it waits is never sent", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    onTestFinished(() => void vi.useRealTimers());
    vi.stubGlobal("sessionStorage", { getItem: () => "g", setItem: () => {}, removeItem: () => {} });
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      sent.push(url);
      return new Response(JSON.stringify({ sid: "g", results: [] }), { status: 200 });
    });
    onTestFinished(() => void vi.unstubAllGlobals());
    vi.resetModules();
    const s = await import("@/lib/ib/suggest");
    const first = s.suggestKeywords("fox");
    const ac = new AbortController();
    const second = s.suggestKeywords("foxy", { signal: ac.signal }).catch((e: unknown) => (e as Error).name);
    ac.abort();
    await vi.advanceTimersByTimeAsync(5000);
    await first;
    expect(await second).toBe("AbortError");
    expect(sent).toEqual(["/ib/api/search_autosuggest.php"]);
  });
});

describe("a held tag on an Inkbunny feed, by site (UX §15)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("open goes to the Inkbunny artist page, search to Inkbunny with spaces, blacklist is ib:<name> for an artist", async () => {
    const { onIbTag } = await import("@/screens/ib/tags");
    onIbTag("fox_painter", "open", "artist");
    expect(nav.openIbArtist).toHaveBeenCalledWith("fox_painter");
    onIbTag("red_fox", "search", "general");
    expect(nav.openIbResults).toHaveBeenCalledWith("red fox");
    onIbTag("fox_painter", "blacklist", "artist");
    expect(actions.blacklistLine).toHaveBeenLastCalledWith("ib:fox_painter", "fox_painter (Inkbunny)");
    onIbTag("red_fox", "blacklist", "general");
    expect(actions.blacklistLine).toHaveBeenLastCalledWith("red_fox");
    // never "pin" (and the held-tag targets never offer it)
    onIbTag("red_fox", "pin", "general");
    expect(nav.openIbResults).toHaveBeenCalledTimes(1);
    expect(actions.blacklistLine).toHaveBeenCalledTimes(2);
    // FeedView asks `tagTargets(recommended)` with `recommended` unset for an Inkbunny feed (FeedBody never sets it)
    const { tagTargets } = await import("@/components/TagActions");
    expect(tagTargets(false)("artist")).toEqual(["open", "search", "blacklist"]);
    expect(tagTargets(false)("general")).toEqual(["search", "blacklist"]);
  });
});

describe("share links for Inkbunny's results (UX §5)", () => {
  const entry = (screen: unknown) => ({ key: "k", route: { screen, play: null } }) as never;
  it("an Inkbunny results page shares its own address, never decoded as e621 tags; e621's is unchanged", async () => {
    vi.stubGlobal("location", { origin: "https://app.test" });
    onTestFinished(() => void vi.unstubAllGlobals());
    const { shareUrlFor } = await import("@/player/share");
    const got = shareUrlFor(entry({ kind: "results", params: "site=ib&text=red+fox&o=pop" }));
    expect(got).toEqual({ href: "https://app.test/search?site=ib&text=red+fox&o=pop", withSignIn: false });
    const { decodeResults } = await import("@/lib/feed/filters");
    // not even a hand-written link's settings apply to an Inkbunny page
    expect(decodeResults("site=ib&text=red+fox&v=1&l=1")).toMatchObject({ tags: "", link: null });
    // e621's `tags=` still reads as before, even with a stray site=ib
    expect(decodeResults("site=ib&tags=red_fox&text=x").tags).toBe("red_fox");
  });
});

describe("For You never receives an Inkbunny post (O6.9)", () => {
  const ibPost = () => ib.adaptSubmission(submission(4242))!;
  const filter = () => ({ media: MEDIA, rules: [], ctx: {} });

  it("acceptPost with `only: e6` passes e621's and refuses Inkbunny's", async () => {
    const { acceptPost } = await import("@/lib/slideshow/queue");
    const mk = () => ({ ...filter(), only: "e6" as const, seen: new Set<never>(), stats: { hidden: 0, blacklisted: 0 } });
    expect(acceptPost(makePost({ id: e6Id(1) }), mk())).toBe(true);
    expect(acceptPost(ibPost(), mk())).toBe(false);
    // without it (every Inkbunny feed, every e621 feed) a post passes by its own merits
    expect(acceptPost(ibPost(), { ...mk(), only: undefined })).toBe(true);
  });

  it("the ranked list's playback drops an Inkbunny post a fetch returns, and doesn't throw on it", async () => {
    const { IdListQueue } = await import("@/lib/recommend/restore");
    const good = makePost({ id: e6Id(7) });
    const q = new IdListQueue([7, 8], async () => [ibPost(), good], filter());
    await q.ensure(0);
    expect(q.error).toBeNull();
    expect(q.posts.map((p) => p.id)).toEqual([good.id]);
  });

  it("the ranking drops one too", async () => {
    const { RecommendedQueue } = await import("@/lib/recommend/stream");
    const good = makePost({ id: e6Id(9), tagList: ["best"] });
    const q = new RecommendedQueue([{ tag: "best", query: "best", pages: 1 }], async () => [ibPost(), good], new Map([["best", 9]]), filter(), new Set());
    await q.ensure();
    expect(q.posts.map((p) => p.id)).toEqual([good.id]);
  });

  it("For You's code names no Inkbunny module (a source scan: the first line of the proof)", () => {
    const root = join(__dirname, "../..");
    const files = [join(root, "screens/ForYou.tsx"), join(root, "screens/Tune.tsx"), ...["lib/recommend", "pred"].flatMap((d) => readdirSync(join(root, d), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => join(root, d, f)))];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      // ids.ts is the id brand (first load, shared by every module); nothing else of Inkbunny's
      expect(text.match(/@\/lib\/ib\/(?!ids\b)\w+|@\/lib\/ib["']|@\/screens\/ib|useIbFeed|ibCore|IbQueue|ibFeed/g), f).toBeNull();
    }
  });

  it("the one thing For You asks of the Inkbunny chunk is to wait for the seeds, in a file that touches no post (S3b, O-S3b.9)", () => {
    const text = readFileSync(join(__dirname, "../../screens/ibSeedsWait.ts"), "utf8");
    // what it names of Inkbunny: the door, the seeds' `settled`, and the flags (first load)
    expect([...new Set(text.match(/@\/lib\/ib\/\w+|@\/screens\/ib|IbQueue|ibFeed|useIbFeed|\bPost\b|getIbSeeds|ibCore|getIbFlags/g))].sort()).toEqual(["getIbFlags", "getIbSeeds", "ibCore"]);
    // For You itself names the wait and nothing more
    expect(readFileSync(join(__dirname, "../../screens/ForYou.tsx"), "utf8")).toMatch(/useIbSeedsWait/);
  });
});

describe("Recent on Inkbunny: its own list (UX §5)", () => {
  function disk(initial: Record<string, string> = {}) {
    const m = new Map(Object.entries(initial));
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    onTestFinished(() => void vi.unstubAllGlobals());
    return m;
  }
  it("is read validated and capped like e621's; junk is dropped", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ tags: `kw ${i}`, at: i }));
    disk({ "e6ss:v1:ib-history": JSON.stringify([{ tags: "red fox", at: 1 }, { tags: "", at: 2 }, { tags: 5, at: 3 }, { tags: "x".repeat(300), at: 4 }, { tags: "ok", at: "no" }, null, ...many]) });
    const { storage, HISTORY_MAX } = await import("@/lib/storage");
    const got = storage.loadIbHistory();
    expect(got[0]).toEqual({ tags: "red fox", at: 1 });
    expect(got).toHaveLength(HISTORY_MAX);
    expect(got.every((e) => e.tags.trim() !== "" && e.tags.length <= 256)).toBe(true);
    disk({ "e6ss:v1:ib-history": "{}" });
    expect(storage.loadIbHistory()).toEqual([]);
  });

  it("a keyword goes into Inkbunny's list and never e621's", async () => {
    const m = disk();
    vi.resetModules();
    const { getPrefs } = await import("@/state/prefs");
    getPrefs().addIbHistory("red fox");
    getPrefs().addIbHistory("otter");
    getPrefs().addIbHistory("red fox");
    expect(getPrefs().store.get().ib.history.map((h) => h.tags)).toEqual(["red fox", "otter"]);
    expect(getPrefs().store.get().history).toEqual([]);
    expect(m.has("e6ss:v1:history")).toBe(false);
    expect(JSON.parse(m.get("e6ss:v1:ib-history")!)).toHaveLength(2);
    getPrefs().clearIbHistory();
    expect(m.has("e6ss:v1:ib-history")).toBe(false);
  });
});

describe("round 2: the empty states, the notes, the panels", () => {
  const stats = (o = {}) => ({ blacklisted: 0, hidden: 0, rated: 0, ...o });
  it("guests and friends-only are about the artist's own work: not in Favorites, where the counts are others' posts", () => {
    const k = params.emptyKind;
    expect(k("gallery", stats({ hidden: 2 }), 0, false)).toBe("guests");
    expect(k("scraps", stats({ hidden: 2 }), 0, false)).toBe("guests");
    // Favorites: the counted sentence, never "hides their work"
    expect(k("favs", stats({ hidden: 2 }), 0, false)).toBe("match");
    expect(params.ibNoMatch(0, stats({ hidden: 2 }))).toBe("2 posts need you signed in to Inkbunny.");
    expect(k("gallery", stats(), 2, false)).toBe("friends");
    expect(k("favs", stats(), 2, false)).toBe("quiet");
    // with something else counted, or a media filter on, it's the counted sentence
    expect(k("gallery", stats({ hidden: 1, rated: 1 }), 0, false)).toBe("match");
    expect(k("gallery", stats({ hidden: 1 }), 0, true)).toBe("match");
    expect(k("gallery", stats(), 0, false)).toBe("quiet");
  });

  it("a results address names its screen", async () => {
    const { screenKey } = await import("@/nav/routes");
    expect(screenKey({ kind: "results", params: "tags=a" })).toBe("/search?tags=a");
  });

  it("an empty text draws no paragraph; e621's panels are unchanged", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { StateBlock } = await import("@/components/State");
    const html = (text: string) => renderToStaticMarkup(createElement(StateBlock, { mood: "look", head: "H", text }));
    expect(html("")).not.toContain("state-text");
    expect(html("Words")).toContain('<p class="state-text">Words</p>');
  });
});
