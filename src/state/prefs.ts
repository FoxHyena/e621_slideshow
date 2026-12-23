/**
 * Preferences (ENGINEERING.md §2): the account-wide ratings and blacklist, playback settings,
 * saved and recent searches. Persisted under the existing `e6ss:v1:*` keys, so an old profile
 * keeps everything.
 *
 * The legacy show's tag box, source and filters still live in `search` too, until slice 3 moves
 * them to per-feed filters (DECISIONS: Results defaults come from these while the legacy panel exists).
 */
import { DEFAULT_FILTERS, type Filters } from "@/lib/feed/filters";
import { removeBlacklistLines, syncAccountBlacklist } from "@/lib/query/blacklist";
import type { PlaybackSettings, SearchSettings } from "@/lib/settings";
import { pushHistory, storage, type HistoryEntry, type SavedSearch } from "@/lib/storage";
import type { FeedSite } from "./sources";
import { createStore, type Store } from "./store";

export interface Prefs {
  search: SearchSettings;
  playback: PlaybackSettings;
  saved: SavedSearch[];
  history: HistoryEntry[];
  /** A link's sign-in: the sharer's account blacklist, for this visit only (never saved). */
  visitBlacklist: string | null;
  /** For You's chips (UX §5: kept across visits). Order and Hide favorited don't apply there. */
  forYou: Filters;
  /** Following's chips: Media and Hide favorited (UX §5) */
  following: Filters;
  /** Inkbunny (docs/inkbunny/UX.md §1, §16): nothing is written until one of these changes. */
  ib: IbPrefs;
}

export interface IbPrefs {
  /** The Sources switch */
  on: boolean;
  /** The app-wide switch's saved pick (S5), or null until one is made; `siteChoice` (src/state/sources.ts) decides what's shown */
  site: FeedSite | null;
  /** Recent searches on Inkbunny: keywords, apart from e621's tags (UX §5) */
  history: HistoryEntry[];
  /** Recent searches on Both (S6): a Both query means plain words on both sites, so it is its own list, apart from each site's */
  bothHistory: HistoryEntry[];
}

export interface PrefsApi {
  store: Store<Prefs>;
  /**
   * Saves. During a link's visit the sharer's blacklist stays in force and unsaved (UX §2), unless
   * this edit changes the saved blacklist itself: then the visitor's own list takes over.
   */
  setSearch(s: SearchSettings): void;
  /** Add or take away blacklist lines: the saved list, and the visit's while one is in force. */
  editBlacklist(edit: (lines: string) => string): void;
  setPlayback(p: PlaybackSettings): void;
  setSaved(list: SavedSearch[]): void;
  addHistory(tags: string): void;
  clearHistory(): void;
  addIbHistory(text: string): void;
  clearIbHistory(): void;
  addBothHistory(text: string): void;
  clearBothHistory(): void;
  /**
   * Replace the previous account lines with the account's current blacklist. A link's sign-in
   * applies it for this visit without saving. Returns the account's rule count.
   */
  syncAccount(account: string, visit: boolean, remember?: boolean): number;
  /** Signed out, or in as someone else: Pred mode is off until they turn it on, and after a sign-out the lines the account brought go; yours stay. */
  forgetAccount(signedOut?: boolean): void;
  /** Leaving a link's sign-in drops its blacklist. */
  endVisit(): void;
  setForYou(f: Filters): void;
  setFollowing(f: Filters): void;
  setIbOn(on: boolean): void;
  /** The switch (eLicks21, stInkBunny, Both): one saved choice for the whole app. */
  setSite(site: FeedSite): void;
}

/** Saved For You filters over the defaults; anything malformed is the default. */
function loadForYou(): Filters {
  const raw = storage.loadForYou();
  if (!raw || typeof raw !== "object") return DEFAULT_FILTERS;
  const r = raw as Partial<Filters>;
  const m = r.media && typeof r.media === "object" ? r.media : null;
  const media =
    m && (m.image === true || m.gif === true || m.video === true)
      ? { image: m.image === true, gif: m.gif === true, video: m.video === true }
      : DEFAULT_FILTERS.media;
  const date = r.date && typeof r.date === "object" ? { ...DEFAULT_FILTERS.date, ...r.date } : DEFAULT_FILTERS.date;
  const minScore = typeof r.minScore === "number" && Number.isInteger(r.minScore) ? r.minScore : null;
  return { ...DEFAULT_FILTERS, media, date, minScore };
}

/** Saved Following chips over the defaults; anything malformed is the default. */
function loadFollowing(): Filters {
  const raw = storage.loadFollowing();
  if (!raw || typeof raw !== "object") return DEFAULT_FILTERS;
  const r = raw as Partial<Filters>;
  const m = r.media && typeof r.media === "object" ? r.media : null;
  const media =
    m && (m.image === true || m.gif === true || m.video === true)
      ? { image: m.image === true, gif: m.gif === true, video: m.video === true }
      : DEFAULT_FILTERS.media;
  return { ...DEFAULT_FILTERS, media, hideFaved: r.hideFaved === true };
}

/** The blacklist in force: a link visit's, else the saved one. */
export const blacklistOf = (p: Prefs): string => p.visitBlacklist ?? p.search.blacklist;

export function createPrefs(): PrefsApi {
  const store = createStore<Prefs>({
    search: storage.loadSearch(),
    playback: storage.loadPlayback(),
    saved: storage.loadSaved(),
    history: storage.loadHistory(),
    visitBlacklist: null,
    forYou: loadForYou(),
    following: loadFollowing(),
    ib: {
      on: storage.loadIbOn(),
      site: storage.loadSite(),
      history: storage.loadIbHistory(),
      bothHistory: storage.loadBothHistory(),
    },
  });
  /** Lines the account brought that must not be saved (signed in without Remember); null when saving is fine. */
  let unsaved: string | null = null;
  const accountOnlyRules = () => unsaved ?? storage.loadAccountBlacklist();
  const saveSearch = (s: Prefs["search"]) => storage.saveSearch(unsaved ? { ...s, blacklist: removeBlacklistLines(s.blacklist, unsaved) } : s);
  const saveEditedSearch = (s: SearchSettings, previousBlacklist: string) => {
    if (s.blacklist !== previousBlacklist) {
      // Re-adding a rule locally makes it local, even if an earlier sync brought it in.
      const added = removeBlacklistLines(s.blacklist, previousBlacklist);
      const accountOnly = accountOnlyRules();
      const remaining = removeBlacklistLines(accountOnly, added);
      if (remaining !== accountOnly) {
        if (unsaved === null) storage.saveAccountBlacklist(remaining);
        else unsaved = remaining;
      }
    }
    saveSearch(s);
  };
  const setIb = (edit: (ib: IbPrefs) => IbPrefs) => store.set((p) => ({ ...p, ib: edit(p.ib) }));
  return {
    store,
    setSearch(s) {
      const p = store.get();
      saveEditedSearch(s, p.search.blacklist);
      store.set({ ...p, search: s, visitBlacklist: s.blacklist === p.search.blacklist ? p.visitBlacklist : null });
    },
    editBlacklist(edit) {
      const p = store.get();
      const search = { ...p.search, blacklist: edit(p.search.blacklist) };
      saveEditedSearch(search, p.search.blacklist);
      store.set({ ...p, search, visitBlacklist: p.visitBlacklist === null ? null : edit(p.visitBlacklist) });
    },
    setPlayback(pb) {
      storage.savePlayback(pb);
      store.set((p) => ({ ...p, playback: pb }));
    },
    setSaved(list) {
      storage.saveSaved(list);
      store.set((p) => ({ ...p, saved: list }));
    },
    addHistory(tags) {
      const h = pushHistory(store.get().history, tags, Date.now());
      if (h === store.get().history) return;
      storage.saveHistory(h);
      store.set((p) => ({ ...p, history: h }));
    },
    clearHistory() {
      storage.saveHistory([]);
      store.set((p) => ({ ...p, history: [] }));
    },
    addIbHistory(text) {
      // 256 is what the Results page and the stored list keep, so an entry never vanishes on reload
      const h = pushHistory(store.get().ib.history, text.trim().slice(0, 256), Date.now());
      if (h === store.get().ib.history) return;
      storage.saveIbHistory(h);
      setIb((ib) => ({ ...ib, history: h }));
    },
    clearIbHistory() {
      storage.saveIbHistory([]);
      setIb((ib) => ({ ...ib, history: [] }));
    },
    addBothHistory(text) {
      const h = pushHistory(store.get().ib.bothHistory, text.trim().slice(0, 256), Date.now());
      if (h === store.get().ib.bothHistory) return;
      storage.saveBothHistory(h);
      setIb((ib) => ({ ...ib, bothHistory: h }));
    },
    clearBothHistory() {
      storage.saveBothHistory([]);
      setIb((ib) => ({ ...ib, bothHistory: [] }));
    },
    syncAccount(account, visit, remember = true) {
      const p = store.get();
      const before = accountOnlyRules();
      const blacklist = syncAccountBlacklist(p.search.blacklist, before, account);
      if (visit) store.set({ ...p, visitBlacklist: blacklist });
      else {
        // what only the account has: a line that is yours too stays when the account goes
        const brought = removeBlacklistLines(account, removeBlacklistLines(p.search.blacklist, before));
        unsaved = remember ? null : brought;
        saveSearch({ ...storage.loadSearch(), blacklist });
        storage.saveAccountBlacklist(remember ? brought : "");
        store.set({ ...p, search: { ...p.search, blacklist } });
      }
      return account.split("\n").filter((l) => l.trim()).length;
    },
    forgetAccount(signedOut = true) {
      const p = store.get();
      const search = { ...p.search };
      delete search.pred;
      delete search.predCompare;
      if (signedOut) {
        search.blacklist = removeBlacklistLines(p.search.blacklist, accountOnlyRules());
        unsaved = null;
        storage.saveAccountBlacklist("");
      }
      if (search.blacklist === p.search.blacklist && !p.search.pred && !p.search.predCompare) return;
      saveSearch(search);
      store.set({ ...p, search });
    },
    setForYou(f) {
      const { media, date, minScore } = f;
      storage.saveForYou({ media, date, minScore });
      store.set((p) => ({ ...p, forYou: { ...DEFAULT_FILTERS, media, date, minScore } }));
    },
    setFollowing(f) {
      const { media, hideFaved } = f;
      storage.saveFollowing({ media, hideFaved });
      store.set((p) => ({ ...p, following: { ...DEFAULT_FILTERS, media, hideFaved } }));
    },
    setIbOn(on) {
      storage.saveIbOn(on);
      setIb((ib) => ({ ...ib, on }));
    },
    setSite(site) {
      storage.saveSite(site);
      setIb((ib) => ({ ...ib, site }));
    },
    endVisit() {
      store.set((p) => (p.visitBlacklist === null ? p : { ...p, visitBlacklist: null }));
    },
  };
}

let instance: PrefsApi | null = null;
export function getPrefs(): PrefsApi {
  if (!instance) instance = createPrefs();
  return instance;
}
/** Tests only. */
export function resetPrefs(): void {
  instance = null;
}
