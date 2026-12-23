import type { Credentials } from "./e621/client";
import { bigStorage } from "./bigStorage";
import type { CurrentUser, Post, SavedSearchRow } from "./e621/types";
import { LEGACY_ANONYMOUS_BLACKLIST } from "./query/blacklist";
import { SNOOZE_MS } from "./snooze";
import type { DateFilter } from "./query/date";
import type { Profile } from "./recommend/profile";
import { EMPTY_TAG_CACHE, NO_OVERRIDES } from "./recommend/empty";
import type { Team } from "./recommend/pred/interleave";
import type { TagCache } from "./recommend/sync";
import type { Overrides } from "./recommend/weights";
import {
  DEFAULT_PLAYBACK,
  DEFAULT_SEARCH,
  type PlaybackSettings,
  qualityWeightOf,
  type SearchSettings,
} from "./settings";
import { idFrom, siteOf } from "@/lib/ib/ids";

const PREFIX = "e6ss:v1:";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    // Shallow-merge objects so new settings fields get their defaults.
    if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) {
      return { ...fallback, ...parsed };
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

/** Returns false when storage is full or disabled; callers that care can say so. */
function write(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    // storage full or disabled: settings just won't persist
    return false;
  }
}

export interface SavedSearch {
  id: string;
  name: string;
  tags: string;
  ratings: SearchSettings["ratings"];
  date: DateFilter;
  order: SearchSettings["order"];
}

/** What an Inkbunny sign-in leaves (docs/inkbunny/ENGINEERING.md §2, §6): never the password. */
export interface IbCreds {
  username: string;
  /** the API session id */
  sid: string;
  /** the website session as the server sealed it; null: none (Reading only), so hearts open Inkbunny */
  session: string | null;
  /** Inkbunny's number for the account, when its sign-in said it */
  userId: string | null;
}
/** An Inkbunny account name: word characters and dashes. */
export const IB_NAME = /^[\w-]{1,64}$/;
/**
 * An Inkbunny session id. Inkbunny documents no format; its own example is 86 letters and digits, and a member's
 * real sid is longer than a guest's, so 64 was too few (the owner's first live sign-in, 2026-11-30). It is a PHP
 * session id, whose 6-bit alphabet is letters, digits, `-` and `,`: most sids have a comma (the second try).
 */
export const IB_SID = /^[\w,-]{1,256}$/;
/** A sealed website session: base64url, no longer than the server takes back (src/server/ib/seal.ts `SEAL_MAX`). */
export const IB_BLOB = /^[\w-]{1,4096}$/;

export interface HistoryEntry {
  tags: string;
  at: number;
}

export const HISTORY_MAX = 20;

/** For You's ranked list, so a reload or Back shows the same order (UX §3). */
export interface RankedList {
  /** the filters and account it was ranked for */
  key: string;
  /** the profile inputs it was ranked from (a later change offers Update ranking) */
  inputs: string;
  ids: number[];
  at: number;
  /** Tune's Taste ↔ Popular it was ordered by (missing: the even 1); another offers Update ranking */
  qw?: number;
  /** Pred mode's (missing: today's) */
  /** (Pred mode's) why the posts that aren't here for their tags are (src/lib/recommend/pred/why.ts) */
  by?: [id: number, kind: "twins" | "try" | "looks"][];
  /** (Pred mode's, while two rankings are compared) whose pick each post is */
  teams?: Partial<Record<Team, number[]>>;
  pred?: boolean;
  /** how many of the posts found had each tag, for the marked tags (weights.ts `sharesIn`) */
  shares?: [tag: string, share: number][];
  /** (Pred mode's) when the visit it was opened for began: its place in the list is kept under this */
  opened?: number;
}

/** Following's "new since" threshold for a session (UX §5), so a reload shows the same dots. */
export interface MarkerRecord {
  threshold: number;
  at: number;
  /** marked seen since: the next load starts a new session from e621's marker */
  marked: boolean;
  /** e621's anchor row as last read, so a reload in the same session paints before asking again */
  anchor?: SavedSearchRow;
}

/** Following's first posts as last loaded (instant paint), for one feed key. Remember only. */
export interface FeedHead {
  key: string;
  at: number;
  posts: Post[];
  /** the highest id e621 sent for that page, before the blacklist and filters */
  rawMax?: number;
}
/** Saved first posts this new are the feed as it is: a launch paints them and only counts what came since. */
export const FEED_HEAD_TTL = 10 * 60_000;
/**
 * Following keeps them a day (DECISIONS 2026-12-07, "A launch paints the saved first posts"): older than
 * FEED_HEAD_TTL they still paint at once, and e621's first page is read behind them for the next launch,
 * with what's newer behind the pill (UX "Nothing jumps").
 */
export const FEED_HEAD_KEEP = 24 * 60 * 60_000;

export const FEED_HEAD_POSTS = 24;

/**
 * The tags you follow, as last read from e621: `[name, subscription id]` (null: followed, id not
 * known yet). Remember only.
 */
export interface SubsRecord {
  at: number;
  tags: [string, number | null][];
}

/**
 * Per-account records that persist only with Remember on (DECISIONS: signed-in data at rest):
 * localStorage then, this tab's sessionStorage otherwise, so a reload still finds them.
 */
function readAccount<T>(key: string): T | null {
  for (const s of [() => localStorage, () => sessionStorage]) {
    try {
      const raw = s().getItem(PREFIX + key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch {
      // unreadable or off
    }
  }
  return null;
}
function writeAccount(key: string, value: unknown, remember: boolean): void {
  const stores = [() => localStorage, () => sessionStorage];
  stores.forEach((s, i) => {
    try {
      if (value === null || (i === 0) !== remember) s().removeItem(PREFIX + key);
      else s().setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // full or off: just not kept
    }
  });
}

/** A saved list of recent text searches (Inkbunny's, Both's): entries that are not text, or too long, or undated are dropped; capped like e621's. */
function readSearchHistory(key: string): HistoryEntry[] {
  const v = read<unknown>(key, []);
  if (!Array.isArray(v)) return [];
  const ok = (e: unknown): e is HistoryEntry =>
    !!e && typeof e === "object" && typeof (e as HistoryEntry).tags === "string" && (e as HistoryEntry).tags.trim() !== "" && (e as HistoryEntry).tags.length <= 256 && Number.isFinite((e as HistoryEntry).at);
  return v.filter(ok).slice(0, HISTORY_MAX);
}

export const storage = {
  loadSearch: (): SearchSettings => {
    const { blacklistSaved, ...s } = read<SearchSettings & { blacklistSaved?: true }>("search", DEFAULT_SEARCH);
    // An unmarked exact match can be the list prefilled by an older version.
    const blacklist = !blacklistSaved && s.blacklist.trim() === LEGACY_ANONYMOUS_BLACKLIST ? "" : s.blacklist;
    return {
      ...s,
      blacklist,
      ratings: { ...DEFAULT_SEARCH.ratings, ...s.ratings },
      media: { ...DEFAULT_SEARCH.media, ...s.media },
      date: { ...DEFAULT_SEARCH.date, ...s.date },
      minScore: s.minScore ?? null,
      qualityWeight: qualityWeightOf(s.qualityWeight),
    };
  },
  saveSearch: (s: SearchSettings) => {
    write("search", { ...s, blacklistSaved: true });
  },
  loadPlayback: (): PlaybackSettings => read("playback", DEFAULT_PLAYBACK),
  savePlayback: (p: PlaybackSettings) => write("playback", p),
  /** Only present when the user ticked "remember on this device". */
  loadCredentials: (): Credentials | null => read<Credentials | null>("creds", null),
  /**
   * The account as e621 last confirmed it (Remember only), so a reload is signed in at once and
   * checks the key behind the first paint. No key in it.
   */
  loadAccount: (username: string): CurrentUser | null => {
    const u = read<CurrentUser | null>(`account:${username}`, null);
    return u && typeof u.id === "number" && u.id > 0 && u.name === username ? u : null;
  },
  saveAccount: (username: string, u: CurrentUser | null) =>
    write(`account:${username}`, u && { id: u.id, name: u.name, blacklisted_tags: u.blacklisted_tags, tag_query_limit: u.tag_query_limit }),
  saveCredentials: (c: Credentials | null) => write("creds", c),
  /** Whether share links carry the sign-in. Off until the user turns it on; cleared on sign-out. */
  loadShareSignIn: (): boolean => read("shareSignIn", false),
  saveShareSignIn: (on: boolean) => write("shareSignIn", on || null),
  loadSaved: (): SavedSearch[] => read<SavedSearch[]>("saved", []),
  saveSaved: (s: SavedSearch[]) => write("saved", s),
  loadHistory: (): HistoryEntry[] => read<HistoryEntry[]>("history", []),
  saveHistory: (h: HistoryEntry[]) => write("history", h),
  /** Recent searches on Inkbunny (UX §5: per site, so e621's list never holds a keyword); validated, capped like e621's. */
  loadIbHistory: (): HistoryEntry[] => readSearchHistory("ib-history"),
  saveIbHistory: (h: HistoryEntry[]) => write("ib-history", h.length ? h : null),
  /** Recent searches on Both (S6): their own list, validated like Inkbunny's. */
  loadBothHistory: (): HistoryEntry[] => readSearchHistory("both-history"),
  saveBothHistory: (h: HistoryEntry[]) => write("both-history", h.length ? h : null),
  /** The blacklist lines only the account brought, as of the last sync: the next sync, and a sign-out, can tell them from local ones. */
  loadAccountBlacklist: (): string => read("accountBlacklist", ""),
  saveAccountBlacklist: (t: string) => write("accountBlacklist", t || null),
  /** Which collapsible settings sections are expanded. */
  loadSections: (): Record<string, boolean> => read<Record<string, boolean>>("sections", {}),
  saveSections: (s: Record<string, boolean>) => write("sections", s),
  /** Favorites tag profile, per account. Can be large; save returns false if it didn't fit. */
  loadProfile: (username: string): Profile | null => {
    const p = read<Profile | null>(`profile:${username}`, null);
    return p && Array.isArray(p.favIds) && p.tags ? p : null;
  },
  saveProfile: (p: Profile): boolean => write(`profile:${p.username}`, p),
  /** Global tag counts are the same for everyone, so one cache serves every account. */
  loadTagCache: (): TagCache => read("tagCache", EMPTY_TAG_CACHE),
  saveTagCache: (c: TagCache): boolean => write("tagCache", c),
  loadOverrides: (username: string): Overrides => read(`overrides:${username}`, NO_OVERRIDES),
  saveOverrides: (username: string, o: Overrides) => write(`overrides:${username}`, o),
  /** For You's filters (media, ranking window, min score): kept across visits. Validated by the caller. */
  loadForYou: (): unknown => read<unknown>("forYou", null),
  saveForYou: (f: unknown) => write("forYou", f),
  /** Inkbunny's Sources switch (docs/inkbunny/ENGINEERING.md §6); off unless turned on. */
  loadIbOn: (): boolean => {
    const s = read<unknown>("sources", null);
    return !!s && typeof s === "object" && (s as { ib?: unknown }).ib === true;
  },
  /** Off removes the key; the chips and Search's site stay (ENGINEERING §6: "always") and fall back while it's off. */
  saveIbOn: (on: boolean) => write("sources", on ? { e6: true, ib: true } : null),
  /**
   * The app-wide site switch (S5, docs/inkbunny/UX.md §13): eLicks21, stInkBunny or Both, or null while none was picked.
   * Migration: an older build never wrote `site`; until the first pick the choice is read from what its per-screen chips
   * saved (Following's first, then Favorites'). The first pick writes `site`, after which the old keys are ignored.
   */
  loadSite: (): "e6" | "ib" | "both" | null =>
    (["site", "feed-chip:following", "feed-chip:favorites"].map((k) => read<unknown>(k, null)).find((v) => v === "e6" || v === "ib" || v === "both") as "e6" | "ib" | "both" | undefined) ?? null,
  saveSite: (v: "e6" | "ib" | "both") => write("site", v),
  /**
   * The Inkbunny sign-in kept on this device (`ib-creds`, only with Remember: docs/inkbunny/ENGINEERING.md
   * §6), or null: the first paint knows "signed in" from it (§2 `ibFlags`). It holds the API sid and the
   * website session the server sealed; the password never is kept. A value of another shape reads as none.
   */
  loadIbCreds: (): IbCreds | null => {
    const c = read<Record<string, unknown> | null>("ib-creds", null);
    if (!c || typeof c !== "object") return null;
    const { username, sid, session, userId } = c;
    if (typeof username !== "string" || !IB_NAME.test(username) || typeof sid !== "string" || !IB_SID.test(sid)) return null;
    return {
      username,
      sid,
      session: typeof session === "string" && IB_BLOB.test(session) ? session : null,
      userId: typeof userId === "string" && /^\d{1,12}$/.test(userId) ? userId : null,
    };
  },
  /** With Remember the sign-in is written to this device; null removes it (without Remember it lives in memory only). */
  saveIbCreds: (c: IbCreds | null) => write("ib-creds", c),
  /** Following's chips (media, hide favorited). Validated by the caller. */
  loadFollowing: (): unknown => read<unknown>("following", null),
  saveFollowing: (f: unknown) => write("following", f),
  /** For You's last ranked list for an account. Saved only with Remember on; sign-out removes it. */
  /** Dev mode (src/state/dev.tsx): null until it's found. Of this browser, not of an account. */
  loadDev: (): boolean | null => read<boolean | null>("dev", null),
  saveDev: (on: boolean | null): void => void write("dev", on),
  loadRanked: (username: string): RankedList | null => {
    const r = read<RankedList | null>(`ranked:${username}`, null);
    return r &&
      typeof r.key === "string" &&
      typeof r.inputs === "string" &&
      Array.isArray(r.ids) &&
      r.ids.every((id) => Number.isInteger(id) && id > 0) &&
      typeof r.at === "number"
      ? { ...r, qw: qualityWeightOf(r.qw), shares: Array.isArray(r.shares) && r.shares.every((s) => Array.isArray(s) && Number.isFinite(s[1])) ? r.shares : undefined }
      : null;
  },
  saveRanked: (username: string, r: RankedList | null) => write(`ranked:${username}`, r),
  loadMarker: (username: string): MarkerRecord | null => {
    const m = readAccount<MarkerRecord>(`marker:${username}`);
    return m && Number.isInteger(m.threshold) && m.threshold >= 0 && typeof m.at === "number" ? { ...m, marked: m.marked === true } : null;
  },
  saveMarker: (username: string, m: MarkerRecord | null, remember: boolean) => writeAccount(`marker:${username}`, m, remember),
  /** Where Following marked seen itself when e621 didn't take it (the local marker fallback). */
  loadLocalSeen: (username: string): number => {
    const n = readAccount<number>(`seen:${username}`);
    return Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0;
  },
  saveLocalSeen: (username: string, id: number | null, remember: boolean) => writeAccount(`seen:${username}`, id, remember),
  /** `maxAge`: Following, which refreshes them behind the paint, takes them up to FEED_HEAD_KEEP old. */
  loadFeedHead: (username: string, key: string, now: number, maxAge = FEED_HEAD_TTL): FeedHead | null => {
    const h = readAccount<FeedHead>(`feedHead:${username}`);
    if (!h || h.key !== key || typeof h.at !== "number" || now - h.at > maxAge || !Array.isArray(h.posts)) return null;
    // P6: e621-only today
    const posts = h.posts.filter((p) => p && Number.isSafeInteger(p.id) && idFrom(Number(p.id)) !== null && siteOf(p) === "e6" && p.files?.original);
    return posts.length ? { ...h, posts } : null;
  },
  /** Kept only with Remember on: a this-tab sign-in keeps nothing about its feed on disk. */
  saveFeedHead: (username: string, head: FeedHead | null, remember: boolean) => writeAccount(`feedHead:${username}`, remember ? head : null, remember),
  loadSubs: (username: string): SubsRecord | null => {
    const r = readAccount<SubsRecord>(`subs:${username}`);
    if (!r || typeof r.at !== "number" || !Array.isArray(r.tags)) return null;
    const tags = r.tags.filter(
      (t): t is [string, number | null] => Array.isArray(t) && typeof t[0] === "string" && t[0] !== "" && (t[1] === null || Number.isInteger(t[1])),
    );
    return { at: r.at, tags };
  },
  /** Kept only with Remember on, like the first posts. */
  saveSubs: (username: string, r: SubsRecord | null, remember: boolean) => writeAccount(`subs:${username}`, remember ? r : null, remember),
  /** Artists you said "Not interested" to (a choice, kept like pins and mutes). */
  loadHiddenArtists: (username: string): string[] => {
    const v = read<unknown>(`hiddenArtists:${username}`, []);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
  },
  saveHiddenArtists: (username: string, names: string[]) => write(`hiddenArtists:${username}`, names.length ? names : null),
  /** When each was hidden (ms), for "Hidden 2 days ago"; a key of its own, so the list above keeps its shape. */
  loadHiddenArtistsAt: (username: string): Record<string, number> => {
    const v = read<unknown>(`hiddenArtistsAt:${username}`, {});
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])));
  },
  saveHiddenArtistsAt: (username: string, at: Record<string, number>) => write(`hiddenArtistsAt:${username}`, Object.keys(at).length ? at : null),
  /**
   * Artists snoozed on this device (`site:name` → the time it ends, ms): a choice, kept like the blacklist (never per account,
   * and sign-out leaves it). Anything of another shape reads as none; an entry that has ended is dropped.
   */
  loadSnoozes: (now: number): Record<string, number> => {
    const v = read<unknown>("snoozes", {});
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    // (an end more than 7 days off was written by a clock that was ahead: it ends 7 days from now at most)
    const top = now + SNOOZE_MS;
    return Object.fromEntries(
      Object.entries(v)
        .filter((e): e is [string, number] => /^(e6|ib):.+/.test(e[0]) && typeof e[1] === "number" && Number.isFinite(e[1]) && e[1] > now)
        .map(([k, until]) => [k, Math.min(until, top)]),
    );
  },
  saveSnoozes: (m: Record<string, number>) => write("snoozes", Object.keys(m).length ? m : null),
  /** Following's first run was skipped ("Skip for now"): kept like the marker. */
  loadFirstRunSkipped: (username: string): boolean => readAccount<boolean>(`firstRunSkipped:${username}`) === true,
  saveFirstRunSkipped: (username: string, on: boolean, remember: boolean) => writeAccount(`firstRunSkipped:${username}`, on || null, remember),
  /** Whose looks Pred mode keeps here, as e621 spells the name (docs/pred-mode/ENGINEERING.md "Who it belongs to"). */
  loadPredOwner: (): string | null => {
    const n = read<unknown>("pred-owner", null);
    return typeof n === "string" && n ? n : null;
  },
  savePredOwner: (username: string) => write("pred-owner", username),
  /**
   * Delete what Pred mode kept, whoever's it is; with `unless`, only another account's. A delete that fails is remembered, and
   * tried again at the next launch (`finishPredPurge`).
   */
  purgePred: (unless?: string): Promise<void> => {
    const owner = storage.loadPredOwner();
    if (owner === null || owner.toLowerCase() === unless?.toLowerCase()) return Promise.resolve();
    write("pred-gone", owner);
    write("pred-owner", null);
    return storage.finishPredPurge();
  },
  finishPredPurge: async (): Promise<void> => {
    const gone = read<unknown>("pred-gone", null);
    if (typeof gone !== "string") return;
    const keys = predKeys(gone);
    // (the same account may have started over since: then these are its new ones)
    const mine = () => storage.loadPredOwner() === gone;
    if (mine() || (await bigStorage.update(keys, () => (mine() ? null : Object.fromEntries(keys.map((k) => [k, undefined])))))) write("pred-gone", null);
  },
  /** Everything kept for an account (sign-out, or a sign-in without Remember). */
  purgeAccount: (username: string) => {
    void storage.purgePred();
    writeAccount(`subs:${username}`, null, false);
    write(`account:${username}`, null);
    writeAccount(`feedHead:${username}`, null, false);
    write(`ranked:${username}`, null);
    writeAccount(`marker:${username}`, null, false);
    writeAccount(`seen:${username}`, null, false);
    writeAccount(`firstRunSkipped:${username}`, null, false);
    // For You's read of the favorites, and what it learned from them (IndexedDB)
    write(`profile:${username}`, null);
    void bigStorage.del(`favFeatures:${username}`);
    void bigStorage.del(`learned:${username}`);
    // feed places name the account's queries (feeds.ts feedKey)
    dropAnchors();
  },
};

/** Pred mode's records for an account: what's kept, what came since, and its taste twins. */
export const predKeys = (username: string): [kept: string, news: string, twins: string, taste: string] => [`pred:${username}`, `predNews:${username}`, `twins:${username}`, `predTaste:${username}`];

/** Where each feed was scrolled to (FeedView), kept a day. */
/** The sign-in sheet's username, for this tab (a convenience, never the key). */
export const SIGNIN_DRAFT = "e6ss:signin-username";

export const ANCHOR_PREFIX = "e6ss:anchor:";
export function dropAnchors(): void {
  for (const s of [() => localStorage, () => sessionStorage]) {
    try {
      const store = s();
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k?.startsWith(ANCHOR_PREFIX)) store.removeItem(k);
      }
    } catch {
      // storage off: nothing kept
    }
  }
}

export function pushHistory(history: HistoryEntry[], tags: string, now: number): HistoryEntry[] {
  const t = tags.trim();
  if (!t) return history;
  return [{ tags: t, at: now }, ...history.filter((h) => h.tags !== t)].slice(0, HISTORY_MAX);
}

// ---- tab bar goo ------------------------------------------------------------------------------

/**
 * How many favourites of goo are on the tab bar (DESIGN.md "Tab bar goo"). Kept like the other
 * signed-in records (owner, 2026-11-25): on the device only with Remember (a saved key), for
 * this tab otherwise; sign-out clears it (session.ts).
 */
export function loadGoo(): number {
  const n = readAccount<unknown>("goo");
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function saveGoo(n: number, remember: boolean): void {
  writeAccount("goo", n > 0 ? n : null, remember);
}
