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
import type { Post } from "@/lib/e621/types";
import { searchPosts, type Credentials } from "@/lib/e621/client";
import { searchFor, type Filters } from "@/lib/feed/filters";
import { SUBSCRIPTIONS } from "@/lib/following/feed";
import { parseBlacklist, type BlacklistRule } from "@/lib/query/blacklist";
import { buildQuery, DEFAULT_TAG_LIMIT, favoritesTags } from "@/lib/query/build";
import type { SearchSettings } from "@/lib/settings";
import { PAGE_SIZE, PostQueue, type PageFetcher, type SlideQueue } from "@/lib/slideshow/queue";
import type { PostId } from "@/lib/ib/ids";
import { isLocked, whenUnlocked } from "@/nav/scroll";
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
  /** makes its queue, for `renew` to make another */
  make: (onChange: () => void) => SlideQueue;
  /** which sign-in it was made under (counted up at each change): its posts carry that account's hearts */
  era: number;
  /** where the reader is in it: the first post in view, how many are, and the one in the middle (null: at the top). FeedView writes it. */
  here?: { id: PostId; index: number; span: number; mid: PostId } | null;
}

export const noteHere = (f: Feed, here: Feed["here"]): void => void (f.here = here);

/** What came of a `renew`: `error` is why the old list stayed; neither, and the list was let go meanwhile (another account, a filter). */
export interface Renewed {
  ok: boolean;
  error?: string;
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
  /**
   * Read a feed again without taking away the one on show: the new one loads beside it and takes its place once it has its first
   * page (and has reached the reader's place). If it fails, the old one stays and `error` says why. `build` makes a feed of another
   * key instead; `swapped` runs just before the screens hear of it. A second ask while one is under way joins it.
   */
  renew(feed: Feed, opts?: { build?: (reg: Registry) => Feed; swapped?: (next: Feed) => void }): Promise<Renewed>;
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
  /** The account feeds were made with has left: every read under way (`renew`) is let go, and `post` no longer finds their posts. */
  accountLeft(): void;
  peek(key: string): Feed | undefined;
  /** A post some feed of the account signed in now has loaded: its own page needn't ask for it. */
  post(id: PostId): Post | undefined;
  size(): number;
  /** Apply a new blacklist to every live feed. */
  setBlacklist(text: string): void;
  /**
   * The snoozes changed (UX "Snooze"). A snooze hides the artist's loaded posts in place, as a blacklist line does; one that ended
   * (a wake, an Undo, the 7 days, an unfollow) puts the posts it kept out back where their time puts them, with nothing fetched.
   */
  rehide(): void;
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
  /** the feeds being read again: the one on show → the one that will take its place */
  const renewals = new Map<Feed, { next: Feed; done: Promise<Renewed> }>();
  const stopRenewal = (f: Feed) => {
    const r = renewals.get(f);
    renewals.delete(f);
    r?.next.queue.dispose?.();
  };
  const stopAll = () => [...renewals.keys()].forEach(stopRenewal);
  /** every feed a change to what is hidden must reach: those in the registry, and those about to be */
  const everyFeed = () => [...feeds.values(), ...[...renewals.values()].map((r) => r.next)];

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
    for (const [f, r] of [...renewals]) if (test(f) || test(r.next)) stopRenewal(f);
    for (const f of [...feeds.values()]) {
      if (!test(f)) continue;
      f.queue.dispose?.();
      drop(f);
      any = true;
    }
    if (any) generation.set((g) => g + 1);
  };
  let era = 0;
  const create = (key: string, spec: FeedSpec | null, make: (onChange: () => void) => SlideQueue, keep = false, by = era): Feed => {
    const version = createStore(0);
    return { key, spec, queue: make(() => version.set((v) => v + 1)), version, refs: 0, lastUsed: now(), keep, make, era: by };
  };
  const add = (key: string, spec: FeedSpec | null, make: (onChange: () => void) => SlideQueue, keep = false): Feed => {
    let f = feeds.get(key);
    if (!f) {
      f = create(key, spec, make, keep);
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
    stopRenewal(f);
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

  /** Whether a feed read again has reached where the reader is in the one on show: that post and the rest of the view, or well past where it stood. */
  const reaches = (q: SlideQueue, here: Feed["here"]): boolean => {
    if (q.exhausted) return true;
    if (!here) return q.posts.length > 0;
    const i = q.posts.findIndex((p) => p.id === here.id);
    return q.posts.length > (i < 0 ? here.index + PAGE_SIZE : i + here.span);
  };
  const renew = async (f: Feed, next: Feed, swapped?: (next: Feed) => void): Promise<Renewed> => {
    const q = next.queue;
    // nothing on show to keep (an error, an empty list): the new one shows itself loading, as a first load does
    const bare = f.queue.posts.length === 0;
    for (let idle = 0; !bare; ) {
      // an open player or sheet keeps the list it was opened over; the reader may be further on when it closes
      while (isLocked()) await whenUnlocked();
      if (renewals.get(f)?.next !== next) return { ok: false };
      // (on Both, a side that answered for the old list and fails now is a failure too: its posts would vanish)
      const lost = q.failures?.find((x) => x.cause !== "cap" && !f.queue.failures?.some((o) => o.site === x.site));
      const error = q.error ?? lost?.message ?? (idle > 2 ? "no answer" : null);
      if (error !== null) {
        stopRenewal(f);
        return { ok: false, error };
      }
      if (reaches(q, f.here)) break;
      const n = q.posts.length;
      await q.ensure(n - 1);
      idle = q.posts.length === n ? idle + 1 : 0;
    }
    renewals.delete(f);
    const at = feeds.get(next.key);
    // someone started this list over meanwhile
    if (at && at !== f && next.key === f.key) {
      q.dispose?.();
      return { ok: false };
    }
    if (at) drop(at);
    next.here = f.here;
    next.lastUsed = now();
    feeds.set(next.key, next);
    evict(next);
    swapped?.(next);
    generation.set((g) => g + 1);
    if (bare) await q.ensure(0);
    return { ok: true };
  };

  const api: Registry = {
    generation,
    bindings,
    renew(f, { build, swapped } = {}) {
      const under = renewals.get(f);
      if (under) return under.done;
      const q = f.queue;
      // still on its first page: that is the fresh list, as of when it began (so not `swapped`: a heart since may not be in it)
      if (q.loading && q.posts.length === 0) return q.ensure(0).then(() => ({ ok: true }));
      const next = build ? build({ ...api, custom: (key, make, opts) => create(key, null, (onChange) => make(onChange, rules), opts?.keep) }) : create(f.key, f.spec, f.make, f.keep, f.era);
      const r = { next, done: Promise.resolve<Renewed>({ ok: false }) };
      renewals.set(f, r);
      return (r.done = renew(f, next, swapped));
    },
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
      if (f) {
        stopRenewal(f);
        drop(f);
      }
      generation.set((g) => g + 1);
    },
    dropKept: () => dropMatching((f) => f.keep),
    // always says so: a feed evicted earlier is no longer here to match, yet a hidden screen still holds it (and its queue of the old account)
    dropWhere: (prefix) => dropMatching((f) => f.key.startsWith(prefix), true),
    accountLeft() {
      era++;
      stopAll();
    },
    peek: (key) => feeds.get(key),
    post(id) {
      for (const f of feeds.values()) {
        const p = f.era === era && f.queue.posts.find((x) => x.id === id);
        if (p) return p;
      }
    },
    size: () => feeds.size,
    setBlacklist(text) {
      const next = parseBlacklist(text);
      const lines = (r: typeof rules) => new Set(r.map((x) => x.line));
      const had = lines(rules);
      const has = lines(next);
      rules = next;
      if ([...had].some((l) => !has.has(l))) {
        stopAll();
        feeds.clear();
        generation.set((g) => g + 1);
        return;
      }
      if (had.size === has.size) return;
      for (const f of everyFeed()) f.queue.setRules(next);
    },
    rehide() {
      for (const f of everyFeed()) {
        f.queue.rehide?.();
        f.queue.restore?.();
      }
      // a feed that left posts out and can't bring them back starts over (none does today: every queue keeps what it hid)
      dropMatching((f) => !f.queue.restore && (f.queue.stats.snoozed ?? 0) > 0);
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
  return api;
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
    // A snooze hides loaded posts in place; one that ended puts them back in place (nothing is fetched)
    getSnoozes().store.subscribe(() => reg.rehide());
    // Signed out, or another account: For You's rankings (made with the old key) stop at once.
    const session = getSession().store;
    const who = () => {
      const x = session.get();
      // (the key, not the user: /users/me answering later is the same account)
      return x.link || !x.creds ? null : `${x.creds.username}\n${x.creds.apiKey}`;
    };
    let account = who();
    // a link's sign-in too: it is none of the accounts above, yet its posts carry its hearts
    const whose = () => session.get().creds?.apiKey;
    let key = whose();
    session.subscribe(() => {
      if (whose() !== key) {
        key = whose();
        reg.accountLeft();
      }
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
