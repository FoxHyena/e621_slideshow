/**
 * The feed registry (ENGINEERING.md §3). A feed is one e621 search as a screen shows it: its
 * key is everything that changes which posts e621 sends. Screens share a feed by key, so Results
 * and the player over it page the same queue.
 *
 * The blacklist isn't part of the key: a change hides matching posts in place in every live feed
 * (UX §5 "Hold a tag"). Taking a rule away can't bring hidden posts back, so it starts the feeds over.
 *
 * At most 8 feeds stay alive and 3,000 posts in all. A feed nobody is showing is dropped after
 * 5 minutes, or sooner when over either limit (least recently used first).
 */
import { searchPosts, type Credentials } from "@/lib/e621/client";
import { searchFor, type Filters } from "@/lib/feed/filters";
import { SUBSCRIPTIONS } from "@/lib/following/feed";
import { parseBlacklist, type BlacklistRule } from "@/lib/query/blacklist";
import { buildQuery, DEFAULT_TAG_LIMIT, favoritesTags } from "@/lib/query/build";
import type { SearchSettings } from "@/lib/settings";
import { PostQueue, type PageFetcher, type SlideQueue } from "@/lib/slideshow/queue";
import { blacklistOf, getPrefs } from "./prefs";
import { getSession } from "./session";
import { getSnoozes, hideSnoozed } from "./snoozes";
import { createStore, type Store } from "./store";

export const MAX_FEEDS = 8;
export const POST_BUDGET = 3000;
export const IDLE_MS = 5 * 60_000;
const MAX_BINDINGS = 64;

export type FeedKind = "search" | "favorites";

export interface FeedSpec {
  kind: FeedKind;
  /** the tag box (favorites: extra tags on top of `fav:<you>`) */
  tags: string;
  filters: Filters;
}

export interface FeedEnv {
  ratings: SearchSettings["ratings"];
  creds: Credentials | null;
  user: { name: string; tag_query_limit?: number } | null;
}

export interface Feed {
  key: string;
  /** what it searches; null for a feed with its own queue (For You's ranking) */
  spec: FeedSpec | null;
  queue: SlideQueue;
  /** bumps on every queue change */
  version: Store<number>;
  refs: number;
  lastUsed: number;
  /** never evicted; its owner drops it when done with it (For You's rankings, costly to redo) */
  keep: boolean;
}

/** The search a feed runs, with Favorites' `fav:` and Hide-favorited's `-fav:` filled in. */
export function feedSearch(spec: FeedSpec, env: FeedEnv, blacklist = ""): SearchSettings {
  const name = env.user?.name;
  const parts = [spec.kind === "favorites" && name ? favoritesTags(name) : "", spec.tags];
  if (spec.filters.hideFaved && name && spec.kind !== "favorites") parts.push(`-fav:${name}`);
  return searchFor(parts.filter(Boolean).join(" "), spec.filters, env.ratings, blacklist);
}

const tagLimit = (env: FeedEnv) => env.user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;

/** The e621 query a feed runs (blacklist lines stay out: they're matched on our side). */
export function feedQuery(spec: FeedSpec, env: FeedEnv): string {
  return buildQuery(feedSearch(spec, env), tagLimit(env)).query;
}

export function feedKey(spec: FeedSpec, env: FeedEnv): string {
  const b = buildQuery(feedSearch(spec, env), tagLimit(env));
  return JSON.stringify([spec.kind, b.query, spec.filters.media, env.user?.name ?? null, env.creds?.username ?? null]);
}

type Fetcher = (creds: Credentials | null) => PageFetcher;

export interface Registry {
  /** The live feed for this spec, made on first ask. Doesn't fetch. */
  get(spec: FeedSpec, env: FeedEnv): Feed;
  /**
   * A feed with its own queue, by a key the caller builds (it must name everything that changes the
   * posts). `make` gets the change callback and the blacklist rules in force.
   */
  custom(key: string, make: (onChange: () => void, rules: BlacklistRule[]) => SlideQueue, opts?: { keep?: boolean }): Feed;
  /** A screen is showing the feed; the returned function lets it go. */
  retain(feed: Feed): () => void;
  /** Drop a feed so the next `get` starts it over. */
  drop(key: string): void;
  /**
   * Stop and drop every kept feed (For You's rankings): the account they were made with has left.
   * Done here, not by the screen, since a hidden screen's effects don't run.
   */
  dropKept(): void;
  /**
   * Stop and drop every feed whose key starts so (Inkbunny's `ib:` feeds when the Inkbunny account
   * changes: what one account saw is not served to the next). Screens ask again: `generation` bumps even when no
   * feed matched, since a screen may hold one the registry evicted.
   */
  dropWhere(prefix: string): void;
  peek(key: string): Feed | undefined;
  size(): number;
  /** Apply a new blacklist to every live feed. */
  setBlacklist(text: string): void;
  /**
   * The snoozes changed (UX "Snooze"). A snooze hides the artist's loaded posts in place, as a blacklist line does. A wake can't
   * bring posts back, so a feed that had hidden some starts over (`woke`), as taking a blacklist line away does.
   */
  rehide(woke: boolean): void;
  /** bumps when feeds were dropped, so screens ask again */
  generation: Store<number>;
  /**
   * Which feed a history entry shows, so the player over it can page the same queue. A screen binds as it renders,
   * which may be after the player over it rendered (their chunks come in either order): `bindings` bumps then, so
   * whoever reads `bound` asks again.
   */
  bind(entryKey: string, feed: Feed): void;
  /** bumps (after the render that bound) when an entry's feed changed: a reader of `bound` subscribes to it */
  bindings: Store<number>;
  bound(entryKey: string): Feed | undefined;
}

export function createRegistry(
  fetcher: Fetcher = (creds) => (tags, page, limit, opts) => searchPosts(tags, page, limit, creds, opts?.signal, opts?.lane),
  now: () => number = Date.now,
  blacklist = "",
): Registry {
  const feeds = new Map<string, Feed>();
  /**
   * The feed each history entry shows. Holds the feed itself, not its key: a hidden screen keeps
   * paging a feed the registry evicted, and its player must find that same one.
   */
  const bound = new Map<string, Feed>();
  const generation = createStore(0);
  const bindings = createStore(0);
  let rules = parseBlacklist(blacklist);

  // Dropping only forgets the feed: a hidden screen (and its player) may still hold and page it.
  // Its waiting requests go, though; paging it again asks afresh.
  const drop = (f: Feed) => {
    if (feeds.get(f.key) !== f) return;
    feeds.delete(f.key);
    f.queue.cancel?.();
  };
  /** Stop and drop the feeds that match (the account changed: what one account saw is not served to the next). Screens ask again. */
  const dropMatching = (test: (f: Feed) => boolean, always = false) => {
    let any = always;
    for (const f of [...feeds.values()]) {
      if (!test(f)) continue;
      f.queue.dispose?.();
      drop(f);
      any = true;
    }
    if (any) generation.set((g) => g + 1);
  };
  const add = (key: string, spec: FeedSpec | null, make: (onChange: () => void) => SlideQueue, keep = false): Feed => {
    let f = feeds.get(key);
    if (!f) {
      const version = createStore(0);
      f = { key, spec, queue: make(() => version.set((v) => v + 1)), version, refs: 0, lastUsed: now(), keep };
      feeds.set(key, f);
      evict(f);
    }
    f.lastUsed = now();
    return f;
  };
  /**
   * A feed nobody holds any more: no screen showing it (`refs`) and no history entry bound to it (a hidden screen keeps
   * its feed bound while its effects are off, and the player over it pages that feed). A kept feed is its owner's to drop.
   * Its call under way is cancelled (an Inkbunny call holds a lane slot until it answers); it stays in the registry with
   * what it loaded, and paging it again asks afresh, so a chip tapped back finds it.
   */
  const unheld = (f: Feed) => {
    if (f.refs > 0 || f.keep) return;
    for (const b of bound.values()) if (b === f) return;
    f.queue.cancel?.();
  };
  const evict = (keep: Feed) => {
    const t = now();
    const idle = [...feeds.values()].filter((f) => f !== keep && f.refs === 0 && !f.keep).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const f of idle) if (t - f.lastUsed > IDLE_MS) drop(f);
    const total = () => [...feeds.values()].reduce((n, f) => n + f.queue.posts.length, 0);
    for (const f of idle) {
      if (!feeds.has(f.key)) continue;
      if (feeds.size <= MAX_FEEDS && total() <= POST_BUDGET) break;
      drop(f);
    }
  };

  return {
    generation,
    bindings,
    get(spec, env) {
      const key = feedKey(spec, env);
      return add(key, spec, (onChange) => {
        const built = { ...buildQuery(feedSearch(spec, env), tagLimit(env)), rules };
        // Following's search (and no other) leaves out the artists you snoozed
        return new PostQueue(built, spec.filters.media, fetcher(env.creds), { username: env.user?.name }, onChange, spec.tags === SUBSCRIPTIONS ? hideSnoozed : undefined);
      });
    },
    custom(key, make, opts) {
      return add(key, null, (onChange) => make(onChange, rules), opts?.keep);
    },
    retain(f) {
      f.refs++;
      f.lastUsed = now();
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        f.refs--;
        f.lastUsed = now();
        unheld(f);
      };
    },
    drop(key) {
      // An evicted feed (a hidden tab's) is gone already: screens still holding it move on all the same.
      const f = feeds.get(key);
      if (f) drop(f);
      generation.set((g) => g + 1);
    },
    dropKept: () => dropMatching((f) => f.keep),
    // always says so: a feed evicted earlier is no longer here to match, yet a hidden screen still holds it (and its queue of the old account)
    dropWhere: (prefix) => dropMatching((f) => f.key.startsWith(prefix), true),
    peek: (key) => feeds.get(key),
    size: () => feeds.size,
    setBlacklist(text) {
      const next = parseBlacklist(text);
      const lines = (r: typeof rules) => new Set(r.map((x) => x.line));
      const had = lines(rules);
      const has = lines(next);
      rules = next;
      if ([...had].some((l) => !has.has(l))) {
        feeds.clear();
        generation.set((g) => g + 1);
        return;
      }
      if (had.size === has.size) return;
      for (const f of feeds.values()) f.queue.setRules(next);
    },
    rehide(woke) {
      if (woke) dropMatching((f) => (f.queue.stats.snoozed ?? 0) > 0);
      for (const f of feeds.values()) f.queue.rehide?.();
    },
    bind(entryKey, f) {
      const old = bound.get(entryKey);
      if (old === f) return;
      bound.delete(entryKey);
      bound.set(entryKey, f);
      // Entries long gone from history: keep the newest few dozen.
      for (const k of bound.keys()) {
        if (bound.size <= MAX_BINDINGS) break;
        bound.delete(k);
      }
      // Bound while a screen renders: the readers (a player over it) hear of it after the render, not during it. So does the
      // cancel of the feed the entry left (a chip, a span): a loading queue's cancel notifies its subscribers, which must
      // not happen inside this render. A retain or a bind may have come in between, so it is asked again then.
      queueMicrotask(() => {
        if (old) unheld(old);
        bindings.set((n) => n + 1);
      });
    },
    bound: (entryKey) => bound.get(entryKey),
  };
}

let instance: Registry | null = null;
export function getFeeds(): Registry {
  if (!instance) {
    const prefs = getPrefs();
    const reg = createRegistry(undefined, undefined, blacklistOf(prefs.store.get()));
    let last = blacklistOf(prefs.store.get());
    prefs.store.subscribe(() => {
      const b = blacklistOf(prefs.store.get());
      if (b === last) return;
      last = b;
      reg.setBlacklist(b);
    });
    // A snooze hides loaded posts in place; a wake starts the feeds that hid some over (as a blacklist line taken away does)
    const snoozes = getSnoozes().store;
    let had = snoozes.get();
    snoozes.subscribe(() => {
      const next = snoozes.get();
      // (a snooze that ended on its own and was pruned with this write is not a wake)
      const woke = Object.keys(had).some((k) => had[k] > Date.now() && (!(k in next) || next[k] < had[k]));
      had = next;
      reg.rehide(woke);
    });
    // Signed out, or another account: For You's rankings (made with the old key) stop at once.
    const session = getSession().store;
    const who = () => {
      const x = session.get();
      // (the key, not the user: /users/me answering later is the same account)
      return x.link || !x.creds ? null : `${x.creds.username}\n${x.creds.apiKey}`;
    };
    let account = who();
    session.subscribe(() => {
      const next = who();
      if (next === account) return;
      const had = account;
      account = next;
      if (had !== null) reg.dropKept();
      // Both holds this account too (its e621 child was made with the old key)
      reg.dropWhere("both:");
    });
    instance = reg;
  }
  return instance;
}
