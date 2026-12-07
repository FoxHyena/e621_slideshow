"use client";

/**
 * Comics (DESIGN.md "A post on its own", "A comic"): an e621 pool of the "series" kind, its pages in
 * the pool's order. A post that is a page says so on its card (a "3 / 12" well), in the picture
 * viewer (the comic bar, the count, sideways drags, the Pages sheet) and on the post page (a group
 * with a strip of the pages). "Open comic" opens the comic's own page (src/screens/ComicPage.tsx);
 * Results for `pool:<id>` still list it in page order.
 *
 * Not in the feed's first load: the card's well comes in with the post page's chunk
 * (src/shell/lazy.ts), and the viewer and Results bring this module with them.
 */
import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "@/shell/Sheet";
import { getPools, searchPosts, type Credentials } from "@/lib/e621/client";
import type { Pool, Post } from "@/lib/e621/types";
import { ago, artists } from "@/lib/feed/format";
import { blacklistedBy, parseBlacklist, type BlacklistRule } from "@/lib/query/blacklist";
import { ID_BATCH, IdListQueue } from "@/lib/recommend/restore";
import type { SearchSettings } from "@/lib/settings";
import { revealed } from "@/feed/revealed";
import { onAccountLeft, rememberPosts } from "@/feed/postCache";
import { getNav } from "@/nav/history";
import type { Route } from "@/nav/routes";
import { useShownFeed } from "@/screens/feedParts";
import { blacklistOf, getPrefs } from "@/state/prefs";
import { getFeeds, type Feed } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getSession } from "@/state/session";
import { createStore, useStore } from "@/state/store";
import { e6Number, idFrom, idNumber, siteOf } from "@/lib/ib/ids";
import { ownerOf } from "@/lib/slideshow/pages";
import { askError, autoAllowed, type IbAskError } from "@/components/IbAskPanel";
import { ibCore } from "@/shell/lazy";
import { postScreen } from "@/nav/postLinks";
import { WaitImg } from "@/feed/picWait";
import { PagesGlyph as Pages } from "./tileMark";
import { mergeBatch, pageWaiting, type Page } from "./comicPages";

// ---- pools ---------------------------------------------------------------------

/** Pools asked of e621 this visit: a pool, or null when e621 has none by that number. */
const pools = new Map<number, Pool | null>();
/** Bumped when an answer comes in, so whatever is waiting on one shows it. */
const answered = createStore(0);
let wanted = new Set<number>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** When a failed ask may go again, by pool: a failure doesn't re-render, so it can't loop. */
const failedUntil = new Map<number, number>();
/** How long a failed ask (offline, e621 busy) waits before it may go again. */
const RETRY_MS = 30_000;

/** Ask for a pool; the asks of one render go to e621 together (up to 100 a request). */
function want(id: number, creds: Credentials | null) {
  if (pools.has(id) || wanted.has(id) || Date.now() < (failedUntil.get(id) ?? 0)) return;
  wanted.add(id);
  timer ??= setTimeout(() => {
    const ids = [...wanted];
    wanted = new Set();
    timer = undefined;
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      getPools(batch, creds, "bg")
        .then((got) => {
          for (const id of batch) pools.set(id, got.find((p) => p.id === id) ?? null);
          answered.set((n) => n + 1);
        })
        .catch(() => {
          for (const id of batch) failedUntil.set(id, Date.now() + RETRY_MS);
        });
    }
  }, 0);
}

/** One pool by number, asked for if need be (Results' `pool:<id>`). */
export function fetchPool(id: number, creds: Credentials | null): Promise<Pool | null> {
  const known = pools.get(id);
  if (known !== undefined) return Promise.resolve(known);
  return getPools([id], creds).then((got) => {
    const p = got.find((x) => x.id === id) ?? null;
    pools.set(id, p);
    answered.set((n) => n + 1);
    return p;
  });
}

export interface Comic {
  pool: Pool;
  /** the name as e621 shows it */
  name: string;
  /** this post's page, from 1 */
  page: number;
  total: number;
  /** an Inkbunny submission's own pages, in order (it is its own comic source: no pool is asked of e621) */
  posts?: Post[];
}

/** A pool number that is an Inkbunny submission's (`-sub`, see `Read`): e621's are positive. */
export const isIbPool = (pool: number) => pool < 0;

/**
 * An Inkbunny submission as a comic (P6: its own source): the submission's title for the name, its pages
 * as the pool's posts (their keys, as plain numbers: `idFrom` reads them back). `owner` is the
 * submission's first page, the post that carries `ib.pages`; `at` the page this post is (0-based).
 * Null for a single page, or a post whose pages aren't known.
 */
export function ibComicOf(owner: Post | null | undefined, at: number): Comic | null {
  const pages = owner?.ib?.pages;
  if (!owner?.ib || !pages || pages.length < 2) return null;
  const { sub, title, description } = owner.ib;
  const name = title.trim() || `Submission ${sub}`;
  const pool: Pool = { id: -sub, name, category: "series", post_ids: pages.map((p) => idNumber(p.id)), ...(description ? { description } : {}) };
  return { pool, name, page: Math.min(pages.length, Math.max(0, at) + 1), total: pages.length, posts: pages };
}

/** The submission an Inkbunny post (or a page of one) belongs to, as its first page with every page, once known. */
export function ibOwner(post: Post | null | undefined, sub?: number): Post | null {
  if (post?.ib?.pages) return post;
  const n = post?.ib?.sub ?? sub;
  return n === undefined ? null : (ownerOf(n) ?? null);
}

/** The comic's own screen: e621's pool page, or an Inkbunny submission's reader. */
const comicScreen = (id: number): Route["screen"] => (isIbPool(id) ? { kind: "ibComic", sub: -id } : { kind: "comic", id });

export type { Page };

const nameOf = (p: Pool) => p.name.replaceAll("_", " ");

/** The pool by number, once e621 has answered (undefined until then, null when it has none). */
export function usePool(id: number | null): Pool | null | undefined {
  const creds = useStore(getSession().store, (s) => s.creds);
  useStore(answered, (n) => n);
  useEffect(() => {
    if (id !== null && !isIbPool(id)) want(id, creds);
  }, [id, creds]);
  return id === null ? undefined : pools.get(id);
}

/** A comic as the reader or its page holds it: this pool, on the page with this post (page 1 if none). */
export function comicOf(pool: Pool, page: number | null): Comic {
  const at = page === null ? -1 : pool.post_ids.indexOf(page);
  return { pool, name: nameOf(pool), page: Math.max(0, at) + 1, total: pool.post_ids.length };
}

/**
 * The comic a post is a page of: its first "series" pool that lists it (a collection isn't a comic),
 * or `pool` itself when the reader names it.
 */
export function useComic(post: Post | null, pool: number | null = null): Comic | null {
  const creds = useStore(getSession().store, (s) => s.creds);
  useStore(answered, (n) => n);
  // e621's pools are e621's: an Inkbunny submission is its own comic (below), never asked of e621
  const ib = (post !== null && siteOf(post.id) === "ib") || (pool !== null && isIbPool(pool));
  const ids = ib ? [] : pool !== null ? [pool] : (post?.pools ?? []);
  const asked = ids.join(",");
  useEffect(() => {
    for (const id of ids) want(id, creds);
  }, [asked, creds]); // eslint-disable-line react-hooks/exhaustive-deps -- `ids` is `asked`
  if (ib) return post ? ibComicOf(ibOwner(post, pool !== null && isIbPool(pool) ? -pool : undefined), post.ib?.page ?? 0) : null;
  for (const id of ids) {
    const p = pools.get(id);
    if (!p || (p.category !== "series" && pool === null) || !post) continue;
    const at = p.post_ids.indexOf(e6Number(post.id));
    if (at >= 0) return { pool: p, name: nameOf(p), page: at + 1, total: p.post_ids.length };
  }
  return null;
}

// ---- where you stopped ------------------------------------------------------------

/**
 * The last page each comic had open in the reader or the viewer, by pool: this device's, not the
 * account's (DESIGN.md "Comics, part two", Where you stopped). Kept in localStorage here rather than
 * in src/lib/storage.ts, which rides in the first load.
 */
const PLACES_KEY = "e6ss:v1:comicPlaces";
/** Comics kept at most; the longest unread go first. */
const PLACES_MAX = 200;
/** [pool, post] pairs, the newest last: a list, as an object's number keys would sort by pool, not by when (a review). */
type Places = [number, number][];
function loadPlaces(): Places {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PLACES_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((e): e is [number, number] => Array.isArray(e) && typeof e[0] === "number" && typeof e[1] === "number") : [];
  } catch {
    return [];
  }
}
const places = createStore<Places | null>(null);

/** The post you stopped on in this comic, or null. */
export function usePlace(pool: number | null): number | null {
  const all = useStore(places, (p) => p);
  if (pool === null) return null;
  // read, not kept, while rendering: a store set here would update other components mid-render
  return (all ?? loadPlaces()).find(([p]) => p === pool)?.[1] ?? null;
}

/** Keep the page open now as where you stopped in this comic. */
export function setPlace(pool: number, page: number) {
  // read again each time: another tab may have kept places since
  const all = loadPlaces();
  const last = all[all.length - 1];
  if (last && last[0] === pool && last[1] === page) return void (places.get() ?? places.set(all));
  // newest last: the oldest go first past the cap
  const rest = all.filter(([p]) => p !== pool);
  const next: Places = [...rest.slice(Math.max(0, rest.length - PLACES_MAX + 1)), [pool, page]];
  places.set(next);
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(next));
  } catch {
    // full or off: kept for this visit
  }
}

// ---- pages ----------------------------------------------------------------------

/** A comic's pages this visit, by pool and whose sign-in asked: in page order, null for one e621 didn't send. */
const pages = new Map<string, Page[]>();
/** Comics whose last ask failed, all or in part: when the next may go. */
const pagesRetry = new Map<string, number>();
/** Bumped when an account's sign-in ends, or a comic is refreshed: pages asked before then aren't kept. */
let pagesEra = 0;
onAccountLeft((name) => {
  pagesEra++;
  for (const k of [...pages.keys(), ...pagesRetry.keys()]) {
    if (k.startsWith(`${name}:`)) {
      pages.delete(k);
      pagesRetry.delete(k);
    }
  }
});
const pagesAnswered = createStore(0);
const asking = new Set<string>();
/** The hundreds of a comic's pages still on their way, by the same key. */
const pagesOut = new Map<string, Set<number>>();
/** Pages asked for at most: a long comic's strip shows these (a request is 100). */
const PAGES_MAX = 500;

/** A pool's name as e621 shows it (asked for if need be), or null until it's known. */
export function usePoolName(id: number | null): string | null {
  const creds = useStore(getSession().store, (s) => s.creds);
  useStore(answered, (n) => n);
  useEffect(() => {
    if (id !== null && !isIbPool(id)) want(id, creds);
  }, [id, creds]);
  const pool = id === null ? undefined : pools.get(id);
  return pool ? nameOf(pool) : null;
}

/** Ask for a comic's pages again (the comic's page, ⋯ › Refresh): its pool too, for pages added since. */
export function refreshComic(pool: number) {
  pools.delete(pool);
  failedUntil.delete(pool);
  // an ask on its way now would bring back the old pages: it isn't kept (the others ask again)
  pagesEra++;
  for (const k of [...pages.keys(), ...pagesRetry.keys()])
    if (k.split(":")[1] === String(pool)) {
      pages.delete(k);
      pagesRetry.delete(k);
    }
  answered.set((n) => n + 1);
  pagesAnswered.set((n) => n + 1);
}

/**
 * Every page's post (for the thumbs, and the page a drag turns to), asked 100 at a time. Each hundred
 * shows as soon as it answers (the first are asked as on-screen asks, the rest wait behind them), so
 * a long comic turns before its last pages are in; `waiting(i)` says a page's hundred is still out.
 */
export function usePagesOf(comic: Comic | null): { list: Page[] | null; waiting: (i: number) => boolean } {
  const creds = useStore(getSession().store, (s) => s.creds);
  // a reload with a saved sign-in asks as that user, not first as nobody
  const ready = useStore(getSession().store, (s) => s.ready);
  const answers = useStore(pagesAnswered, (n) => n);
  const user = creds?.username;
  const key = comic ? `${user ?? ""}:${comic.pool.id}:${comic.pool.post_ids.length}` : "";
  useEffect(() => {
    // an Inkbunny comic holds its pages already
    if (!comic || comic.posts || !ready || asking.has(key)) return;
    const retry = pagesRetry.get(key);
    if (retry === undefined ? pages.has(key) : Date.now() < retry) return;
    asking.add(key);
    const ids = comic.pool.post_ids.slice(0, PAGES_MAX);
    const era = pagesEra;
    const out = new Set<number>();
    pagesOut.set(key, out);
    let failed = false;
    const batches: Promise<void>[] = [];
    for (let i = 0, b = 0; i < ids.length; i += ID_BATCH, b++) {
      const batch = ids.slice(i, i + ID_BATCH);
      const n = b;
      out.add(n);
      // the first hundred are on screen (the strip, the sheet, the page a drag turns to); the rest can wait
      const asked = searchPosts(`id:${batch.join(",")}`, 1, ID_BATCH, creds, undefined, n === 0 ? "user" : "bg");
      batches.push(
        asked
          .then(
            (got) => {
              // the account that asked signed out meanwhile (or the comic was refreshed): its pages aren't kept
              if (era !== pagesEra) return;
              const byId = new Map(got.map((p) => [e6Number(p.id), p]));
              pages.set(key, mergeBatch(pages.get(key) ?? [], ids, n, ID_BATCH, byId));
              // the viewer turning to a page asks for nothing more
              rememberPosts(user, batch, byId);
            },
            () => {
              failed = true;
              // a batch that failed keeps what an earlier ask had (or "not known yet")
              if (era === pagesEra) pages.set(key, mergeBatch(pages.get(key) ?? [], ids, n, ID_BATCH, null));
            },
          )
          .finally(() => {
            out.delete(n);
            pagesAnswered.set((k) => k + 1);
          }),
      );
    }
    // what is shown now waits on these
    pagesAnswered.set((k) => k + 1);
    void Promise.all(batches).finally(() => {
      asking.delete(key);
      if (pagesOut.get(key) === out) pagesOut.delete(key);
      if (era === pagesEra) {
        if (failed) {
          pagesRetry.set(key, Date.now() + RETRY_MS);
          setTimeout(() => pagesAnswered.set((k) => k + 1), RETRY_MS);
        } else pagesRetry.delete(key);
      }
      pagesAnswered.set((k) => k + 1);
    });
  }, [key, ready, answers]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = comic ? (comic.posts ?? pages.get(key) ?? null) : null;
  // read when asked (a turn), not when drawn: an ask that starts again is waited for at once
  return { list, waiting: (i) => !comic?.posts && pageWaiting(list, pagesOut.get(key), i, ID_BATCH) };
}

/** A comic's pages, each hundred as it comes (see `usePagesOf`). */
export const usePages = (comic: Comic | null): Page[] | null => usePagesOf(comic).list;

/** A page's thumb, or nothing to show: hidden by e621, or on your blacklist (and not shown once). */
export function thumbOf(p: Post | null | undefined, rules: BlacklistRule[], username: string | undefined): string | null {
  if (!p) return null;
  const src = p.files.preview.jpg ?? p.files.sample.jpg;
  if (!src) return null;
  if (!revealed.has(p.id) && blacklistedBy(rules, p, { username })) return null;
  return src;
}

function useThumbs(list: Page[] | null) {
  const blacklist = useStore(getPrefs().store, blacklistOf);
  const username = useStore(getSession().store, (s) => s.user?.name);
  const rules = parseBlacklist(blacklist);
  return (i: number) => thumbOf(list?.[i], rules, username);
}

// ---- an Inkbunny submission, asked for by number -----------------------------------------

/**
 * An Inkbunny submission's first page (it carries every page) by its number, for the viewer and the reader
 * when no feed on screen holds it (a link, a reload): the post, null when Inkbunny has none or won't show
 * it, undefined until known. A failed ask is `error` (the lane's words and cause), with `retry` to ask
 * again and `retryNow` to lift the lane's back-off first. The Inkbunny code comes in by its door (`ibCore`),
 * so an e621 visit never loads it.
 */
/**
 * Submissions asked with their description this visit, by who asked and the number: a page turned to
 * (a new viewer page) has its post at once, even when Inkbunny gave it no description to keep.
 */
const describedAnswers = new Map<string, Post>();

export function useIbSubmission(sub: number | null, { describe = false }: { describe?: boolean } = {}): { post: Post | null | undefined; error: IbAskError | null; auto: boolean; retry: () => void; retryNow: () => void } {
  const [got, setGot] = useState<{ sub: number; account: string | null; post: Post | null; error: IbAskError | null } | null>(null);
  // Try again's count is this submission's: another one is asked as usual, from the cache
  const [tries, setTries] = useState({ sub, n: 0 });
  const fresh = tries.sub === sub && tries.n > 0;
  // busy answers in a row: the panel asks again by itself for BUSY_AUTO_MAX of them, then leaves Try now
  const [busy, setBusy] = useState<{ sub: number | null; n: number }>({ sub, n: 0 });
  const busyRuns = busy.sub === sub ? busy.n : 0;
  // a feed's post has no description (feeds ask for none): a screen that shows it asks, and `ibSubmission` keeps the answer
  // who Inkbunny is asked as: a sign-in or sign-out changes what a submission is (a guest-blocked one shows), so it is asked again
  const account = useStore(getIbFlags().store, (f) => f.user);
  const owned = sub === null ? undefined : ownerOf(sub);
  const answered = describe && sub !== null && !fresh ? describedAnswers.get(`${account}:${sub}`) : undefined;
  const known = owned && (!describe || owned.ib?.description) ? owned : answered;
  useEffect(() => {
    if (sub === null || known) return;
    // not cancelled on leaving: an aborted call takes a guest sign-in being made with it, and the answer is kept
    let live = true;
    ibCore()
      .then((m) => m.ibSubmission(sub, { fresh, describe }))
      .then((post) => {
        if (post && describe) describedAnswers.set(`${account}:${sub}`, post);
        if (!live) return;
        setBusy({ sub, n: 0 });
        setGot({ sub, account, post, error: null });
      })
      .catch(async (e: unknown) => {
        if (!live || (e instanceof DOMException && e.name === "AbortError")) return;
        // a chunk that won't load must not leave the panel on its loader
        const until = await ibCore().then((m) => m.ibPausedUntil()).catch(() => null);
        if (!live) return;
        const error = askError(e, until);
        setBusy((b) => ({ sub, n: error.cause === "busy" && b.sub === sub ? b.n + 1 : error.cause === "busy" ? 1 : 0 }));
        setGot({ sub, account, post: null, error });
      });
    return () => {
      live = false;
    };
  }, [sub, known, tries, describe, account]); // eslint-disable-line react-hooks/exhaustive-deps -- `fresh` is `tries`'s
  const retry = () => {
    setGot(null);
    if (sub !== null) describedAnswers.delete(`${account}:${sub}`);
    setTries((t) => ({ sub, n: t.sub === sub ? t.n + 1 : 1 }));
  };
  const retryNow = () => void ibCore().then((m) => m.skipIbBackOff()).finally(retry);
  const auto = autoAllowed(busyRuns);
  if (sub === null) return { post: undefined, error: null, auto, retry, retryNow };
  if (known) return { post: known, error: null, auto, retry, retryNow };
  // an answer given to another account isn't this one's (a sign-in or sign-out since): wait for the new ask
  return got?.sub === sub && got.account === account ? { post: got.post, error: got.error, auto, retry, retryNow } : { post: undefined, error: null, auto, retry, retryNow };
}

// ---- on a feed card --------------------------------------------------------------

/** The card's well: the pages glyph and "3 / 12". It opens the viewer on this page. */
export function ComicWell({ post, onOpen }: { post: Post; onOpen: () => void }) {
  return siteOf(post.id) === "ib" ? <IbWell post={post} /> : <PoolWell post={post} onOpen={onOpen} />;
}

/**
 * An Inkbunny multi-page submission's well (UX §6): "Comic · 12 pages ›" when Inkbunny types it a Comic,
 * else "12 pages ›". Either opens the reader (`/ib-comic/<sub>`), not the viewer.
 */
function IbWell({ post }: { post: Post }) {
  const n = post.ib?.pageCount ?? 1;
  if (!post.ib || n < 2) return null;
  const words = `${post.ib.comic ? "Comic · " : ""}${n} pages`;
  const sub = post.ib.sub;
  return (
    <button type="button" className="post-comic" aria-label={`${words}, open`} onClick={() => getNav().push({ screen: { kind: "ibComic", sub }, play: null })} data-testid="card-comic">
      <Pages />
      {words}
      <ChevronRight aria-hidden />
    </button>
  );
}

function PoolWell({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const comic = useComic(post);
  if (!comic) return null;
  return (
    <button type="button" className="post-comic" aria-label={`${comic.name}, page ${comic.page} of ${comic.total}`} onClick={onOpen} data-testid="card-comic">
      <Pages />
      {comic.page} / {comic.total}
    </button>
  );
}

// ---- on the post page ------------------------------------------------------------

/** The post page's comic: a row (it opens the comic's page), then every page as a thumb. */
export function ComicGroup({ post }: { post: Post }) {
  const comic = useComic(post);
  const list = usePages(comic);
  const thumb = useThumbs(list);
  const strip = useRef<HTMLDivElement>(null);
  // the current page in view, in the strip's middle
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[aria-current]");
    const box = strip.current;
    if (!el || !box) return;
    box.scrollLeft = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
  }, [list, comic?.page]);
  if (!comic) return null;
  const ids = comic.pool.post_ids.slice(0, PAGES_MAX);
  return (
    <section className="list-group post-comic-group" aria-label={`${comic.name}, a comic`} data-testid="post-comic">
      <button type="button" className="list-row" onClick={() => openComic(comic.pool.id)} data-testid="post-comic-open">
        <span className="row-well" aria-hidden>
          <Pages />
        </span>
        <span className="row-text">
          <b>{comic.name}</b>
          <small>
            Page {comic.page} of {comic.total}
          </small>
        </span>
        <ChevronRight aria-hidden className="row-chev" />
      </button>
      <div ref={strip} className="comic-strip" data-testid="post-comic-strip">
        {ids.map((id, i) => {
          const src = thumb(i);
          return (
            <button
              key={id}
              type="button"
              className="comic-thumb"
              aria-label={`Page ${i + 1}`}
              aria-current={idFrom(id) === post.id ? "page" : undefined}
              onClick={() => {
                const page = idFrom(id);
                if (page !== null && page !== post.id) getNav().push({ screen: postScreen(page), play: null });
              }}
              data-testid="comic-thumb"
            >
              {src && <WaitImg src={src} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The comic's own page. */
export function openComic(id: number) {
  getNav().push({ screen: comicScreen(id), play: null });
}

/**
 * Close the reader or the viewer (and the sheet over it) onto the comic's page: the one under it, or
 * a new one pushed over what was under.
 */
export async function closeOntoComic(id: number, entries: number) {
  for (let i = 0; i < entries; i++) await getNav().back();
  const now = getNav().current().route;
  const s = now.screen;
  const own = comicScreen(id);
  if (s.kind === own.kind && (s.kind === "comic" ? s.id === id : s.kind === "ibComic" && s.sub === -id) && !now.play && !now.view && !now.read) return;
  openComic(id);
}

// ---- in the viewer ------------------------------------------------------------------

/**
 * The viewer's comic bar: the comic's name and the page; it opens the Pages sheet. In a slideshow
 * (`onRead`) it says "Read from page 3" and opens the reader there, its chevron pointing on.
 */
export function ComicBar({ comic, onRead, onWarm, up, everyPage }: { comic: Comic; onRead?: () => void; onWarm?: () => void; up?: boolean; everyPage?: boolean }) {
  // an Inkbunny set in Play says where it is ("Page 3 of 5") when every page plays, else how long it is ("5 pages");
  // the reader opens on that page either way (DESIGN.md "Inkbunny sets in Play")
  // `everyPage` is only ever given by Play's capsule (`onRead`); the viewer's bar always says "Page 3 of 5"
  const ib = isIbPool(comic.pool.id);
  const read = `Read from page ${comic.page}`;
  const words = onRead ? (ib ? (everyPage ? `Page ${comic.page} of ${comic.total}` : `${comic.total} pages`) : read) : `Page ${comic.page} of ${comic.total}`;
  // the name includes what the capsule shows (WCAG 2.5.3); e621's stays as it was
  const label = onRead ? (ib ? `${comic.name}. ${words}. ${read}` : `${comic.name}. ${read}`) : `${comic.name}. Show all pages`;
  return (
    <button
      type="button"
      className="viewer-comic"
      data-go={onRead ? "" : undefined}
      data-up={up || undefined}
      data-site={isIbPool(comic.pool.id) ? "ib" : undefined}
      aria-label={label}
      onClick={onRead ?? (() => getNav().openSheet("comic-pages"))}
      onPointerDown={onWarm}
      data-testid={onRead ? "slide-comic" : "viewer-comic"}
    >
      <Pages />
      <b>{comic.name}</b>
      <small>{words}</small>
      <ChevronRight aria-hidden className="viewer-comic-chev" />
    </button>
  );
}

/** The Pages sheet: every page as a thumb, the current one ringed gold; "Open comic". */
export function PagesSheet({ comic, post, onPage }: { comic: Comic; post: Post; onPage: (id: number) => void }) {
  const list = usePages(comic);
  const thumb = useThumbs(list);
  const by = artists(post)[0]?.replaceAll("_", " ");
  const [now] = useState(() => Date.now());
  const ids = comic.pool.post_ids.slice(0, PAGES_MAX);
  const last = list?.[list.length - 1];
  // close the sheet and the viewer (or the reader), onto the comic's page
  const open = () => closeOntoComic(comic.pool.id, 2);
  return (
    <Sheet
      title={comic.name}
      testId="sheet-pages"
      footer={
        <div className="pages-foot">
          {last && <small>Last page {ago(last.created_at, now)} ago</small>}
          <button type="button" className="link-row" onClick={() => void open()} data-testid="pages-feed">
            Open comic
            <ChevronRight aria-hidden />
          </button>
        </div>
      }
    >
      <p className="sheet-sub">
        {by ? `A comic by ${by}` : "A comic"} · {comic.total} {comic.total === 1 ? "page" : "pages"}
      </p>
      <div className="pages-grid">
        {ids.map((id, i) => {
          const src = thumb(i);
          return (
            <button
              key={id}
              type="button"
              aria-label={`Page ${i + 1}`}
              aria-current={idFrom(id) === post.id ? "page" : undefined}
              onClick={() => onPage(id)}
              data-testid="pages-thumb"
            >
              <span className="pages-pic">{src && <WaitImg src={src} />}</span>
              {i + 1}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

// ---- as a feed -------------------------------------------------------------------------

/** `pool:<id>` alone: Results asks for the pool's pages in its order, not e621's newest first. */
export const poolIdOf = (tags: string) => {
  const m = tags.trim().match(/^pool:(\d+)$/);
  return m ? Number(m[1]) : null;
};

/** The ratings you have on, as e621 search words ("" with all three on), as a feed asks them. */
function ratingWords(r: SearchSettings["ratings"]): string {
  const on = (["s", "q", "e"] as const).filter((k) => r[k]);
  if (on.length === 1) return `rating:${on[0]}`;
  if (on.length === 2) return `-rating:${(["s", "q", "e"] as const).find((k) => !r[k])}`;
  return "";
}

/** Results' feed for a comic: the pool's pages in order, 100 at a time, through your ratings and blacklist. */
export function usePoolFeed(id: number | null, media: SearchSettings["media"], ratingsOverride: SearchSettings["ratings"] | null): Feed | null {
  const session = useStore(getSession().store, (s) => s);
  const saved = useStore(getPrefs().store, (p) => p.search.ratings);
  const ratings = ratingWords(ratingsOverride ?? saved);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const feed = useMemo(() => {
    if (id === null || !session.ready) return null;
    const { creds } = session;
    const username = session.user?.name;
    const ask = () =>
      fetchPool(id, creds).then((p) => {
        if (!p) throw new Error(`No pool #${id} on e621`);
        return p.post_ids;
      });
    return reg.custom(JSON.stringify(["pool", id, media, ratings, creds?.username ?? null, username ?? null]), (onChange, rules) =>
      new IdListQueue(ask, (q, page, limit) => searchPosts(`${q} ${ratings}`.trim(), page, limit, creds), { media, rules, ctx: { username } }, onChange, null, `pool:${id}`),
    );
  }, [id, media, ratings, session, reg, generation]); // eslint-disable-line react-hooks/exhaustive-deps
  useShownFeed(feed);
  return feed;
}
