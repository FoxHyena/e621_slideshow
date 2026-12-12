/**
 * The artists you watch on Inkbunny (docs/inkbunny/ENGINEERING.md §2, UX §7, §16), in the Inkbunny chunk: one
 * `api_watchlist` call for the signed-in member, kept for the visit. It is its own list, apart from e621's
 * follows (`state/follows.ts` is a set of lower-cased e621 names): one list per site, merged only for display
 * (Artists › Following, the artist page's "You watch them", the inbox's empty states). The artist page's Watch
 * (DESIGN.md "Watch on an Inkbunny artist's page") writes through the website and changes the list here at once
 * (`set`), taken back if the website says no.
 */
import { IbError, ibCall, isIbAbort } from "@/lib/ib/client";
import { getIbFlags } from "./ibFlags";
import { createStore, type Store } from "./store";

export interface IbWatch {
  /** Inkbunny's own spelling */
  name: string;
  id: string | null;
}

export interface IbWatchesState {
  /** whose list this is (lower-cased); null when signed out */
  user: string | null;
  status: "idle" | "loading" | "ready" | "error";
  /** why a read failed, in `IbError`'s kinds (the words are the screen's) */
  error: IbError["kind"] | null;
  /** A to Z, one per name */
  watches: readonly IbWatch[];
}

const NAME = /^[\w-]{1,64}$/;
/** A list read this long ago is read again the next time a screen asks (Following and Artists open often). */
export const WATCHES_FRESH_MS = 10 * 60_000;
/** How soon after a watch or unwatch from the app the list is read again. */
export const TOUCHED_MS = 60_000;
/** How long such a write outlasts a list read that doesn't show it yet (Inkbunny's list can lag the write). */
export const TOUCHED_KEEP_MS = 3 * 60_000;

/** Inkbunny's `api_watchlist` reply as a list: names only that the app could open, once each, A to Z. */
export function parseWatches(reply: unknown): IbWatch[] {
  const rows = (reply as { watches?: unknown } | null)?.watches;
  if (!Array.isArray(rows)) return [];
  const seen = new Map<string, IbWatch>();
  for (const r of rows as Record<string, unknown>[]) {
    const name = typeof r?.username === "string" ? r.username : "";
    if (!NAME.test(name) || seen.has(name.toLowerCase())) continue;
    const id = typeof r.user_id === "string" || typeof r.user_id === "number" ? String(r.user_id) : null;
    seen.set(name.toLowerCase(), { name, id: id && /^[1-9]\d{0,11}$/.test(id) ? id : null });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

/**
 * The names a new watch list no longer holds (Snooze ends for them: unwatching clears it). Nothing for a list still being read, another
 * account's, or one that came back empty after a longer one: a list can be wrong, and a wrong one must not wake every snooze.
 */
export function unwatched(was: IbWatchesState, next: IbWatchesState): string[] {
  if (was.status !== "ready" || next.status !== "ready" || was.user !== next.user) return [];
  if (next.watches.length === 0 && was.watches.length > 1) return [];
  const kept = new Set(next.watches.map((w) => w.name.toLowerCase()));
  return was.watches.filter((w) => !kept.has(w.name.toLowerCase())).map((w) => w.name);
}

export interface IbWatchesApi {
  store: Store<IbWatchesState>;
  /** Read the list (once a visit, unless `force`); resolves when it is there or failed. Never rejects. */
  ensure(force?: boolean): Promise<void>;
  /** Drop a list that is another account's (called when the account changes; every other call does it too). */
  sync(): void;
  /** Whether you watch this name (Inkbunny's names are case-blind); null while the list isn't known. */
  watching(name: string): boolean | null;
  /**
   * A watch or unwatch made from the app: the list changes at once (A to Z kept). The list is read again a minute
   * on, when a screen asks; until then a read that lands without the write keeps it. A list not read yet is left alone.
   */
  set(w: IbWatch, on: boolean): void;
  /** The id this list holds for a name (a watched artist), or null. */
  idOf(name: string): string | null;
}

const EMPTY: IbWatchesState = { user: null, status: "idle", error: null, watches: [] };

export function createIbWatches(user: () => string | null, call: typeof ibCall = ibCall, now: () => number = Date.now): IbWatchesApi {
  const store = createStore<IbWatchesState>(EMPTY);
  let readAt = 0;
  let flight: Promise<void> | null = null;
  /** watches and unwatches made from the app lately: a list read that lands after one keeps it (Inkbunny's list can lag the write) */
  const touched = new Map<string, { w: IbWatch; on: boolean; at: number }>();
  const withTouched = (list: IbWatch[]): IbWatch[] => {
    let out = list;
    for (const [n, t] of touched) {
      if (now() - t.at > TOUCHED_KEEP_MS) {
        touched.delete(n);
        continue;
      }
      const rest = out.filter((x) => x.name.toLowerCase() !== n);
      out = t.on ? [...rest, { ...t.w, id: t.w.id ?? out.find((x) => x.name.toLowerCase() === n)?.id ?? null }] : rest;
    }
    return out === list ? list : [...out].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  };
  /** bumps when the account changes: a read in flight for the old one is dropped */
  let epoch = 0;

  const sync = () => {
    const who = user()?.toLowerCase() ?? null;
    if (who === store.get().user) return;
    epoch++;
    flight = null;
    readAt = 0;
    touched.clear();
    store.set({ ...EMPTY, user: who });
  };

  return {
    store,
    sync,
    ensure(force = false) {
      sync();
      const s = store.get();
      if (!s.user) return Promise.resolve();
      if (flight) return flight;
      if (!force && s.status === "ready" && now() - readAt < WATCHES_FRESH_MS) return Promise.resolve();
      const at = epoch;
      store.set((x) => ({ ...x, status: x.watches.length || x.status === "ready" ? x.status : "loading", error: null }));
      const run = call("watchlist", {}, { lane: "page" }).then(
        (r) => {
          if (at !== epoch) return;
          // a reply with no list is not an empty list: a failed read, the old list stays (an odd answer must not read as "watch no one")
          if (!Array.isArray((r as { watches?: unknown } | null)?.watches)) {
            store.set((x) => ({ ...x, status: x.watches.length ? "ready" : "error", error: "unreachable" }));
            return;
          }
          readAt = now();
          store.set((x) => ({ ...x, status: "ready", error: null, watches: withTouched(parseWatches(r)) }));
        },
        (e: unknown) => {
          if (at !== epoch || isIbAbort(e)) return;
          // a list read before stays; a first read that failed says so (the screens offer a retry)
          store.set((x) => ({ ...x, status: x.watches.length ? "ready" : "error", error: e instanceof IbError ? e.kind : "unreachable" }));
        },
      );
      flight = run.finally(() => {
        if (at === epoch) flight = null;
      });
      return flight;
    },
    set(w, on) {
      sync();
      const s = store.get();
      if (!s.user || s.status !== "ready") return;
      const n = w.name.toLowerCase();
      const rest = s.watches.filter((x) => x.name.toLowerCase() !== n);
      const watches = on ? [...rest, w].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })) : rest;
      touched.set(n, { w, on, at: now() });
      // read again once the write has had time to land, not at once (screens ask on every mount)
      readAt = Math.min(readAt, now() - WATCHES_FRESH_MS + TOUCHED_MS);
      store.set((x) => ({ ...x, watches }));
    },
    idOf(name) {
      const n = name.toLowerCase();
      return store.get().watches.find((x) => x.name.toLowerCase() === n)?.id ?? null;
    },
    watching(name) {
      sync();
      const s = store.get();
      if (!s.user || s.status !== "ready") return null;
      const n = name.toLowerCase();
      return s.watches.some((w) => w.name.toLowerCase() === n);
    },
  };
}

let instance: IbWatchesApi | null = null;
export function getIbWatches(): IbWatchesApi {
  if (!instance) {
    const flags = getIbFlags();
    instance = createIbWatches(() => flags.store.get().user);
    // another account (or none): its watches are not this one's
    flags.store.subscribe(() => instance?.sync());
  }
  return instance;
}
/** Tests only. */
export function resetIbWatches(): void {
  instance = null;
}
