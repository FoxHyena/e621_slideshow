"use client";

/**
 * A windowed feed of post cards, or a grid of tiles (UX §5 "Feed card", "Grid view", "Shared feed
 * states"). The page scrolls the document; only cards within two screens of the view are in the
 * DOM, placed from `layout.ts` so nothing jumps as pictures load. Where you were (a post and an
 * offset into it) is saved for a day, so a reload comes back to the same post.
 */
import { ArrowUp, ChevronDown, Heart, Play } from "lucide-react";
import { lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ScreenContext } from "@/shell/context";
import { mediaKind, type Post, type TagCategoryName } from "@/lib/e621/types";
import { GRID, gridRange, indexAt, layoutGrid, layoutRows, mediaHeight, plainRows, tallCap, tileAt, visibleRange, type FeedRow } from "@/lib/feed/layout";
import { tagTargets, useTagHold, type TagAction } from "@/components/TagActions";
import { tagTargetsChunk } from "@/shell/lazy";
import { noteHere, type Feed } from "@/state/feeds";
import { DevSlot } from "@/state/dev";
import { useInFront, useTilesInView } from "@/state/pred";
import type { QueueStats } from "@/lib/slideshow/queue";
import { ErrorPanel, SitePanel, SlowDownPanel, SlowDownRow } from "@/components/State";
import { skipBackOff } from "@/lib/e621/client";
import { useStore } from "@/state/store";
import { favCountOf, favedOf, getFavs } from "@/state/favs";
import { compact } from "@/lib/feed/format";
import { isLocked, registerRevealer, scrollY } from "@/nav/scroll";
import { applyTuck } from "./tuck";
import { AppMark } from "@/components/Avatar";
import { PostCard } from "./PostCard";
import { usePicWait } from "./picWait";
import { RAIL_QUERY } from "@/shell/rail";
import { ANCHOR_PREFIX } from "@/lib/storage";

/** The targets over a held tag come with the first hold (and at idle, src/shell/lazy.ts). */
const TagActionsOverlay = lazy(tagTargetsChunk);
import { getSession } from "@/state/session";
import { siteOf, type PostId } from "@/lib/ib/ids";
import { IB_BACKOFF_MS } from "@/lib/ib/worker";
import { nearestOlder } from "@/lib/feed/order";
import { postRef } from "@/nav/postLinks";
import { pictureLoaded } from "@/state/ibFlags";
import { PagesGlyph, tilePages } from "./tileMark";
import { useAskAgain } from "./useAskAgain";

/** Start the next page this far before the end (UX §5). */
const PREFETCH_PX = 1500;
/** How often the device came back online this visit, and what each list knew of it while last on screen. */
let onlines = 0;
const seenOnline = new WeakMap<object, number>();
if (typeof window !== "undefined") window.addEventListener("online", () => onlines++);
/** Rate limited: try again after this long. */
const RETRY_MS = 5000;
/** A place names the account's feed: on the device only with Remember (or signed out). */
function anchorStore(): Storage {
  const s = getSession().store.get();
  return !s.creds || (s.remember && !s.link) ? localStorage : sessionStorage;
}
const ANCHOR_TTL_MS = 24 * 60 * 60_000;
/** Load this many posts at most looking for a saved place after a reload. */
const ANCHOR_SEARCH_MAX = 600;
/** Save the place once scrolling has rested this long. */
const ANCHOR_SAVE_MS = 250;

interface Anchor {
  id: PostId;
  off: number;
  at: number;
}

function readAnchor(key: string): Anchor | null {
  try {
    const a = JSON.parse(sessionStorage.getItem(ANCHOR_PREFIX + key) ?? localStorage.getItem(ANCHOR_PREFIX + key) ?? "null") as Anchor | null;
    return a && Date.now() - a.at < ANCHOR_TTL_MS ? a : null;
  } catch {
    return null;
  }
}
function writeAnchor(key: string, a: Anchor | null) {
  try {
    const keep = anchorStore();
    for (const s of [localStorage, sessionStorage]) {
      if (a && s === keep) s.setItem(ANCHOR_PREFIX + key, JSON.stringify(a));
      else s.removeItem(ANCHOR_PREFIX + key);
    }
  } catch {
    // storage full or off: the place just isn't kept across a reload
  }
}

/** Drop places older than a day (once per load). */
let swept = false;
function sweepAnchors() {
  if (swept) return;
  swept = true;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(ANCHOR_PREFIX) && !readAnchor(k.slice(ANCHOR_PREFIX.length))) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

const reducedQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (l) => {
      const m = reducedQuery();
      m.addEventListener("change", l);
      return () => m.removeEventListener("change", l);
    },
    () => reducedQuery().matches,
    () => false,
  );
}

/** room above a post the grid opened the feed at */
const REVEAL_GAP = 12;

export interface FeedViewProps {
  feed: Feed;
  grid: boolean;
  /** names this feed's saved place (the history entry plus the feed) */
  anchorKey: string;
  /** the history entry, so the player closing over this list can land on its last post */
  entryKey: string;
  /** what an empty result says (screen-specific); a function gets the real counts of what was left out */
  empty: ReactNode | ((stats: QueueStats) => ReactNode);
  /** For You: holding a tag offers Pin in place of Search */
  recommended?: boolean;
  /** an Inkbunny feed's way out to its page on Inkbunny, in the busy, off and unreachable panels' own actions (UX §0.5) */
  siteOut?: ReactNode | ((lone: boolean) => ReactNode);
  /** cards offer Follow for artists you don't follow (For You, Results, Favorites) */
  follow?: boolean;
  /** For You: the tags it picked each post for, marked and first in the card's tag row (same array per post, for memo) */
  marks?: (post: Post) => string[];
  /**
   * Following: the rows between cards (the "You're caught up" divider, folded runs), from the
   * posts as they are now. Without it every post is its own row.
   */
  rowsFor?: (posts: Post[], exhausted: boolean) => FeedRow[];
  /** Following: posts marked New */
  fresh?: (post: Post) => boolean;
  /** Following: the line under "You're caught up" */
  caughtNote?: string;
  /** the divider's words when it isn't "You're caught up" (Pred mode's "Older posts") */
  caughtTitle?: string;
  /** Following: a folded run's "+N more" was tapped (`run` is its first post's id) */
  onExpand?: (run: PostId) => void;
  /** Following: what a "suggest" row shows ("Artists you might like") */
  suggest?: ReactNode;
  /** Following: where the view is, and the divider's top (list coordinates), as the page scrolls */
  onView?: (v: { top: number; height: number; dividerTop: number | null; total: number }) => void;
  onOpen: (post: Post, index: number) => void;
  /** A tile tapped: the screen turns the grid back into the feed, which opens at that post. Without
   * it a tile opens the player. */
  onList?: () => void;
  /** a card's ⋯, or a held or right-clicked tile (`tile`) */
  onMenu: (post: Post, tile?: boolean) => void;
  onTag: (tag: string, action: TagAction, category?: TagCategoryName, id?: Post["id"]) => void;
}

export function FeedView({
  feed,
  grid,
  anchorKey,
  entryKey,
  empty,
  onList,
  onOpen,
  onMenu,
  onTag,
  recommended = false,
  siteOut,
  follow = false,
  marks,
  rowsFor,
  fresh,
  caughtNote,
  caughtTitle,
  onExpand,
  onView,
  suggest,
}: FeedViewProps) {
  useStore(feed.version, (v) => v);
  const q = feed.queue;
  const posts = q.posts;
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ top: 0, height: 800 });
  const [now] = useState(() => Date.now());
  const still = useReducedMotion();
  const hold = useTagHold(onTag);
  /** Tuck the cards as they pass the edges (not in the grid, not with reduced motion). */
  const tucking = useRef(false);
  useLayoutEffect(() => {
    tucking.current = !still && !grid;
    // turning it off leaves no card half-tucked
    if (!tucking.current && list.current)
      for (const slot of list.current.children) {
        const el = slot.firstElementChild as HTMLElement | null;
        if (el) el.style.transform = el.style.opacity = el.style.transformOrigin = "";
      }
  }, [still, grid]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cheap (one pass over the loaded posts), so it's simply recomputed with each render.
  const cap = useTallCap();
  const offered = rowsFor ? rowsFor(posts, q.exhausted) : plainRows(posts.length);
  let rows = suggest ? offered : offered.filter((r) => r.kind !== "suggest");
  let layout = layoutRows(rows, posts, width, cap);
  // The suggestions come in late (after the first page, once idle): never where you're reading. They
  // wait while their place is in view, and go in once it's below the view or above it (where `keep`
  // holds the cards still), or when nothing comes after them (a short list that has run out: they
  // push nothing); on a list's first paint they go in at once. Once in, they stay.
  const [held, setHeld] = useState({ in: false, painted: false });
  const s = rows.findIndex((r) => r.kind === "suggest");
  const outOfView = s >= 0 && (layout.tops[s] >= view.top + view.height || layout.tops[s] + layout.heights[s] <= view.top);
  if (s >= 0 && !grid && !held.in && !outOfView && held.painted && s < rows.length - 1) {
    rows = rows.filter((r) => r.kind !== "suggest");
    layout = layoutRows(rows, posts, width, cap);
  }
  // the grid shows no rows: going back to the list, the row still has to wait its turn
  const suggestIn = !grid && rows.some((r) => r.kind === "suggest");
  if ((suggestIn && !held.in) || (!held.painted && rows.length > 0)) setHeld({ in: held.in || suggestIn, painted: held.painted || rows.length > 0 });
  /** The post a row stands for: itself, else the nearest shown post above it (then below). */
  const postAt = (r: number): number => {
    for (let k = r; k >= 0; k--) if (rows[k]?.kind === "post") return (rows[k] as { index: number }).index;
    for (let k = r + 1; k < rows.length; k++) if (rows[k].kind === "post") return (rows[k] as { index: number }).index;
    return -1;
  };
  const topOf = (i: number) => layout.tops[layout.rowOf[i]];
  const tiles = layoutGrid(posts.length, width);
  const total = grid ? tiles.total : layout.total;

  // Rows that just mounted take their tuck at once, from the last measured place.
  useEffect(() => {
    if (tucking.current) applyTuck(list.current, -view.top, view.height);
  });

  /** Where the list is in the document, and the window over it. */
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return null;
    const top = -el.getBoundingClientRect().top;
    return { top, height: window.innerHeight };
  }, []);

  // Window the cards as the page scrolls; ask for more near the end; keep the place.
  useEffect(() => {
    sweepAnchors();
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const m = measure();
        if (!m) return;
        if (tucking.current) applyTuck(list.current, -m.top, m.height);
        setView((v) => (Math.abs(v.top - m.top) < 1 && v.height === m.height ? v : m));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [measure]);

  // Load the first page, and more as the end comes within reach.
  const inReach = posts.length === 0 || view.top + view.height > total - PREFETCH_PX;
  useEffect(() => {
    if (q.error || q.exhausted) return;
    if (inReach) void q.ensure(posts.length - 1);
  }, [q, posts.length, view, total, inReach, q.error, q.exhausted]);
  // a load that stopped with nothing new (cancelled while nobody held the feed) asks again while the end is in reach
  useAskAgain(q, inReach);

  // a site asked us to slow down: try again in a moment (Inkbunny's by its own cause and 30 s, UX §12)
  const ib = q.site === "ib";
  const limited = q.error !== null && (ib ? q.cause === "busy" : /rate limited/i.test(q.error));
  const waitMs = ib ? IB_BACKOFF_MS : RETRY_MS;
  const retry = useCallback(() => {
    q.retry();
    void q.ensure(q.posts.length - 1);
  }, [q]);
  /** a tap: Try now really is now, past the lane's back-off */
  const retryNow = useCallback(() => {
    if (q.retryNow) q.retryNow();
    else skipBackOff();
    retry();
  }, [q, retry]);
  // Inkbunny counts to the lane's own end of pause, else the same 30 s
  const resumeAt = ib ? (q.resumeAt ?? null) : null;
  useEffect(() => {
    if (!limited) return;
    const t = setTimeout(retry, resumeAt ? Math.max(0, resumeAt - Date.now()) : waitMs);
    return () => clearTimeout(t);
  }, [limited, retry, waitMs, resumeAt]);
  // any other failure asks again once the device is back online, or on coming back to the list if that happened meanwhile
  const failed = q.error !== null && !limited;
  useEffect(() => {
    const missed = (seenOnline.get(q) ?? onlines) < onlines;
    const online = () => {
      seenOnline.set(q, onlines);
      if (failed) retry();
    };
    seenOnline.set(q, onlines);
    if (missed && failed) retry();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [failed, retry, q]);
  // the hour's limit lifts by itself while the screen is open (O12.4)
  // (only while this screen shows: a hidden one waits, and goes on as it comes back if the time has passed)
  const capped = ib && q.cause === "cap" && q.exhausted;
  const showing = useContext(ScreenContext)?.visible ?? true;
  useEffect(() => {
    if (!capped || !resumeAt || !showing) return;
    const t = setTimeout(retry, Math.max(0, resumeAt - Date.now()));
    return () => clearTimeout(t);
  }, [capped, retry, resumeAt, showing]);

  // After a reload: the saved place, until we've gone back to it (or given up).
  const [saved] = useState(() => readAnchor(anchorKey));
  const restored = useRef(saved === null);

  // Save the place: the first card in view and how far into it. Written once scrolling rests (and
  // on leaving), not every frame.
  const unsaved = useRef<{ key: string; a: Anchor | null } | null>(null);
  const flush = useCallback(() => {
    const u = unsaved.current;
    unsaved.current = null;
    if (u) writeAnchor(u.key, u.a);
  }, []);
  useEffect(() => {
    if (grid || posts.length === 0 || !restored.current) return;
    const i = postAt(Math.min(indexAt(layout, view.top), rows.length - 1));
    if (i < 0) return;
    const a = view.top <= 0 ? null : { id: posts[i].id, off: Math.round(view.top - topOf(i)), at: Date.now() };
    unsaved.current = { key: anchorKey, a };
    const t = setTimeout(flush, ANCHOR_SAVE_MS);
    return () => clearTimeout(t);
  }, [view, grid, layout, posts, anchorKey, flush]); // eslint-disable-line react-hooks/exhaustive-deps -- postAt/topOf read this render's layout
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  // Go back to the saved post once it has loaded.
  useLayoutEffect(() => {
    if (restored.current || !saved || width === 0 || grid) return;
    const i = posts.findIndex((p) => p.id === saved.id);
    if (i >= 0) {
      restored.current = true;
      const el = list.current;
      if (!el) return;
      const listTop = el.getBoundingClientRect().top + window.scrollY;
      // Folded since (its run closed): land on the run's "+N more" row instead.
      const off = rows[layout.rowOf[i]]?.kind === "post" ? saved.off : 0;
      window.scrollTo(0, listTop + topOf(i) + off);
      return;
    }
    if (q.exhausted || q.error || posts.length >= ANCHOR_SEARCH_MAX) restored.current = true;
    else if (!q.loading && posts.length > 0) void q.ensure(posts.length - 1);
  });

  // Posts hidden above the view (a new blacklist line), a list read again or a new width move the cards: keep the first
  // card in view where it was, so what's under your finger stays put (UX §5 "hides in place"). If that one is gone (a
  // favorite taken back), the next one that is still here.
  const keep = useRef<{ grid: boolean; cards: { id: PostId; top: number }[] } | null>(null);
  useLayoutEffect(() => {
    const at = grid ? (i: number) => Math.floor(i / tiles.cols) * tiles.pitch : topOf;
    if (keep.current?.grid === grid && !isLocked())
      for (const k of keep.current.cards) {
        const i = posts.findIndex((p) => p.id === k.id);
        if (i < 0) continue;
        if (at(i) !== k.top) window.scrollBy(0, at(i) - k.top);
        break;
      }
    const i = !rows.length || view.top <= 0 ? -1 : grid ? Math.floor(view.top / tiles.pitch) * tiles.cols : postAt(Math.min(indexAt(layout, view.top), rows.length - 1));
    keep.current = i >= 0 ? { grid, cards: posts.slice(i, i + 4).map((p, k) => ({ id: p.id, top: at(i + k) })) } : null;
  });

  // The grid switched on or off: the page's offset alone would land somewhere else (the grid is far
  // shorter than the feed), so the post you were looking at stays in view. The feed turning into the
  // grid centres that post's tile; the grid turning back opens the feed at the middle tile's post, as
  // a tap on it would. At the top of the list nothing moves.
  const revealing = useRef<{ id: PostId; unfolded: boolean } | null>(null);
  /** the post in the middle of the view, from the last render that was in the mode it showed */
  const looking = useRef<PostId | null>(null);
  const wasGrid = useRef(grid);
  const gridding = useRef<PostId | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every render: it reads this render's layout, like the effects below
  useLayoutEffect(() => {
    const switched = wasGrid.current !== grid;
    wasGrid.current = grid;
    if (switched) {
      gridding.current = null;
      if (looking.current !== null) {
        if (grid) gridding.current = looking.current;
        else revealing.current ??= { id: looking.current, unfolded: false };
      }
      // this render's view is still the other mode's: read it again once the page has scrolled
      looking.current = null;
    } else if (gridding.current === null && revealing.current === null) {
      const y = view.top + view.height / 2;
      let i = -1;
      if (view.top <= 0 || posts.length === 0) i = -1;
      else if (!grid) i = postAt(Math.min(indexAt(layout, y), rows.length - 1));
      else if (tiles.pitch > 0) i = Math.min(posts.length - 1, Math.floor(y / tiles.pitch) * tiles.cols + Math.floor(tiles.cols / 2));
      looking.current = i >= 0 ? posts[i].id : null;
    }

    const id = gridding.current;
    const el = list.current;
    if (id === null) return;
    // (under a sheet or the player the page is held: a later render mustn't move it on its own)
    if (!grid || !el || isLocked()) return void (gridding.current = null);
    // On a computer the grid is wider than the feed's column: wait for its width, as below.
    if (width === 0 || el.clientWidth !== width) return;
    gridding.current = null;
    const i = posts.findIndex((p) => p.id === id);
    if (i < 0) return;
    const listTop = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, listTop + tileAt(tiles, i).top + tiles.cell / 2 - window.innerHeight / 2));
    // window the tiles from the new place now, not a frame later (once: `gridding` is cleared above)
    const m = measure();
    if (m) setView(m); // eslint-disable-line react-hooks/set-state-in-effect -- the page just scrolled under it
  });

  // A tile tapped: the feed opens with that post at the top (under the screen's own top inset).
  useLayoutEffect(() => {
    const r = revealing.current;
    const el = list.current;
    if (r === null) return;
    // still the grid: the tap didn't turn it into the feed after all
    if (grid) return void (revealing.current = null);
    // On a computer the grid is wider than the feed's column: wait for the column's width, or the
    // cards' heights (and so the post's place) are the grid's.
    if (!el || width === 0 || el.clientWidth !== width) return;
    const i = posts.findIndex((p) => p.id === r.id);
    if (i < 0) return void (revealing.current = null);
    // Following: a post folded into "+N more" has no card yet; open the run, then go to it
    const row = rows[layout.rowOf[i]];
    if (row?.kind === "more" && onExpand && !r.unfolded) {
      r.unfolded = true;
      onExpand(row.run);
      return;
    }
    revealing.current = null;
    const top = topOf(i);
    if (!Number.isFinite(top)) return;
    const listTop = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, listTop + top - REVEAL_GAP));
    keep.current = null;
    // a saved place still being looked for doesn't take the view back later
    restored.current = true;
  });

  // The furthest post on screen (any part of it), read from the page after the switches above have scrolled it: Inkbunny's
  // late e621 match leaves it and those above it, and may still hide what the reader hasn't reached (P3). Not `ensure`'s index.
  // The feed is told too, so one read again reaches this far before it takes this one's place (`feeds.ts` `renew`).
  useLayoutEffect(() => {
    const m = width > 0 && posts.length > 0 ? measure() : null;
    if (!m) return;
    const at = (y: number) => (grid ? Math.floor(y / tiles.pitch) * tiles.cols : postAt(Math.min(indexAt(layout, y), rows.length - 1)));
    const last = Math.min(posts.length - 1, at(m.top + m.height) + (grid ? tiles.cols - 1 : 0));
    const first = Math.max(0, Math.min(last, at(m.top)));
    q.reached?.(last, last - first + 1);
    const mid = Math.max(first, Math.min(last, at(m.top + m.height / 2) + (grid ? tiles.cols >> 1 : 0)));
    noteHere(feed, m.top > 0 ? { id: posts[first].id, index: last, span: last - first, mid: posts[mid].id } : null);
  });

  // The player closing over this list centres the last post it showed (or the nearest older one).
  const geometry = useRef({ grid, layout, tiles, posts });
  useLayoutEffect(() => {
    geometry.current = { grid, layout, tiles, posts };
  });
  useEffect(
    () =>
      registerRevealer(entryKey, (id) => {
        const el = list.current;
        const g = geometry.current;
        if (!el || g.posts.length === 0) return null;
        let i = g.posts.findIndex((p) => p.id === id);
        // Gone (blacklisted, say): the nearest older post, which only means something newest-first
        if (i < 0) i = nearestOlder(g.posts, id);
        if (i < 0) return null;
        const docTop = el.getBoundingClientRect().top + scrollY();
        const r = g.layout.rowOf[i];
        const [top, h] = g.grid
          ? [tileAt(g.tiles, i).top, g.tiles.cell]
          : [g.layout.tops[r], g.layout.heights[r]];
        return docTop + top + h / 2 - window.innerHeight / 2;
      }),
    [entryKey],
  );

  const [start, end] = grid ? gridRange(tiles, view.top, view.height) : visibleRange(layout, view.top, view.height);
  const mid = grid ? -1 : indexAt(layout, view.top + view.height / 2);
  const live = rows[mid]?.kind === "post" ? (rows[mid] as { index: number }).index : -1;
  // Pred mode (src/state/pred.ts): the card in front, or the tiles wholly in view
  useInFront("feed", posts[live], live);
  const wholeRow = (y: number) => Math.max(0, Math.min(posts.length, Math.floor(y / tiles.pitch) * tiles.cols));
  useTilesInView(posts, grid ? wholeRow(Math.max(0, view.top) + tiles.pitch - 1) : 0, grid ? wholeRow(view.top + view.height) : 0);

  // Following: where the view and the divider are (rule 1 of marking seen). In the grid, the divider
  // is the top of the tile row holding the first post after it.
  const dividerRow = rowsFor ? rows.findIndex((r) => r.kind === "divider") : -1;
  let dividerTop: number | null = null;
  if (dividerRow >= 0 && !grid) dividerTop = layout.tops[dividerRow];
  else if (dividerRow >= 0) {
    const after = rows.slice(dividerRow).find((r) => r.kind === "post");
    const first = after?.kind === "post" ? after.index : posts.length;
    dividerTop = tileAt(tiles, first).top;
  }
  const report = useRef(onView);
  useLayoutEffect(() => {
    report.current = onView;
  });
  useEffect(() => {
    report.current?.({ top: view.top, height: view.height, dividerTop, total });
  }, [view, dividerTop, total]);

  const stats = q.stats;
  // an Inkbunny feed also counts what your ratings leave out (UX §12 words in hiddenNote)
  const hidden = stats.blacklisted + stats.hidden + (ib ? (stats.rated ?? 0) : 0);
  const firstLoad = posts.length === 0 && !q.error && !q.exhausted;
  // Loading more in the grid: one row of skeleton tiles after the last real row (in the list, so it
  // lines up with the tiles), not the spinner.
  const moreTiles = grid && q.loading && posts.length > 0 && !q.error;

  return (
    <>
      <div
        ref={list}
        className="feed-list"
        style={{ height: firstLoad ? undefined : moreTiles ? total + GRID.rowGap + tiles.cell : total }}
        data-testid={grid ? "feed-grid" : "feed"}
      >
        {firstLoad && (grid ? <TileSkeletons cols={tiles.cols} count={Number.isFinite(cap) ? tiles.cols * 3 : 12} /> : <Skeletons />)}
        {moreTiles && <TileSkeletons cols={tiles.cols} count={tiles.cols} top={total + GRID.rowGap} />}
        {grid
          ? posts.slice(start, end).map((p, k) => {
              const i = start + k;
              return (
                <Tile
                  key={String(p.id)}
                  post={p}
                  fresh={fresh?.(p) ?? false}
                  style={tileAt(tiles, i)}
                  onOpen={() => {
                    if (!onList) return onOpen(p, i);
                    revealing.current = { id: p.id, unfolded: false };
                    onList();
                  }}
                  onMenu={() => onMenu(p, true)}
                />
              );
            })
          : rows.slice(start, end).map((r, k) => {
              const at = { top: layout.tops[start + k], height: layout.heights[start + k] };
              const tuck = { "data-top": at.top, "data-h": at.height };
              if (r.kind === "divider")
                return (
                  <div key="divider" className="feed-slot feed-caught" style={at} data-testid="caught-up">
                    {/* a seed that draws in gold and pale blue, the caught-up colours of the approved mock */}
                    <AppMark className="feed-caught-mark" popInView={entryKey} themed />
                    <b>{caughtTitle ?? <>You&rsquo;re caught up</>}</b>
                    {caughtNote && <small data-testid="caught-note">{caughtNote}</small>}
                  </div>
                );
              if (r.kind === "suggest")
                return (
                  <div key="suggest" className="feed-slot feed-sugg" style={at} data-testid="feed-suggest">
                    {suggest}
                  </div>
                );
              if (r.kind === "more")
                return (
                  <div key={`more:${r.run}`} className="feed-slot" style={at} {...tuck}>
                    <button type="button" className="btn-tonal feed-burst" onClick={() => onExpand?.(r.run)} data-testid="burst-more">
                      <span>
                        {r.count} more from {r.artist.replaceAll("_", " ")}
                      </span>
                      <ChevronDown aria-hidden />
                    </button>
                  </div>
                );
              const p = posts[r.index];
              return (
                <div key={String(p.id)} className="feed-slot" style={at} {...tuck}>
                  <PostCard
                    post={p}
                    index={r.index}
                    mediaHeight={mediaHeight(p, width, cap)}
                    live={r.index === live}
                    still={still}
                    now={now}
                    hold={hold}
                    fresh={fresh?.(p) ?? false}
                    follow={follow}
                    marked={marks?.(p)}
                    onOpen={onOpen}
                    onMenu={onMenu}
                  />
                </div>
              );
            })}
      </div>
      <div className="feed-foot" data-testid="feed-state">
        {ib && q.cause && (q.error || (q.exhausted && q.cause === "cap")) ? (
          // Inkbunny's words, by cause (UX §12); the cap's, too, ends a feed that still shows posts
          <SitePanel cause={q.cause} waitMs={waitMs} until={resumeAt} onNow={retryNow} onRetry={retryNow} row={posts.length > 0} extra={siteOut} />
        ) : q.error && posts.length === 0 ? (
          limited ? (
            <SlowDownPanel waitMs={waitMs} onNow={retryNow} />
          ) : (
            <ErrorPanel error={q.error} onRetry={retryNow} testId="feed-error" />
          )
        ) : limited ? (
          <SlowDownRow waitMs={waitMs} onNow={retryNow} />
        ) : q.error ? (
          <div className="feed-more-row" role="alert" data-testid="feed-more-failed">
            <span>Couldn&rsquo;t load more posts</span>
            <button type="button" className="btn-tonal" data-size="compact" onClick={retryNow} data-testid="state-retry">
              Try again
            </button>
          </div>
        ) : q.exhausted && posts.length === 0 ? (
          typeof empty === "function" ? (
            empty(stats)
          ) : (
            <div className="feed-empty">
              {empty}
              {hidden > 0 && <p className="feed-note">{hiddenNote(stats, ib)}</p>}
            </div>
          )
        ) : q.exhausted ? (
          <div className="feed-caught feed-end-moment" data-testid="feed-end">
            <AppMark className="feed-caught-mark" themed />
            <b>That&rsquo;s everything</b>
            {hidden > 0 && <small>{hiddenNote(stats, ib)}</small>}
          </div>
        ) : q.loading && posts.length > 0 && !grid ? (
          <span className="feed-spinner" role="status" aria-label="Loading more" />
        ) : null}
      </div>
      {hold.held && (
        <Suspense fallback={null}>
          <TagActionsOverlay hold={hold} onAction={onTag} targets={tagTargets(recommended)} />
        </Suspense>
      )}
    </>
  );
}

function hiddenNote(s: { blacklisted: number; hidden: number; rated?: number }, ib = false): string {
  const parts: string[] = [];
  if (ib && s.rated) parts.push(`${s.rated} left out by your ratings`);
  if (s.blacklisted) parts.push(`${s.blacklisted} hidden by your blacklist`);
  if (s.hidden) parts.push(`${s.hidden} ${s.hidden === 1 ? "post needs" : "posts need"} you signed in${ib ? " to Inkbunny" : ""}`);
  return parts.join(" · ");
}

function Skeletons() {
  return (
    <div className="feed-skeletons" role="status" aria-label="Loading posts" data-testid="feed-loading">
      {[0.8, 1.25, 1].map((a, i) => (
        <div key={i} className="post post-skeleton" aria-hidden>
          <div className="post-head">
            <span className="sk-dot" />
            <span className="sk-line" />
          </div>
          <div className="post-media sk-block" style={{ aspectRatio: `1 / ${a}` }} />
          <div className="post-foot">
            <span className="sk-pill" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The grid loading (DESIGN.md "Grid loading"): a tile's own shapes as wells, the square and two short
 * bars where the score and favorites go, with a light band crossing them. Nothing to press. First
 * load: 12 on a phone (four rows of three), three full rows on a computer; loading more: one row. */
function TileSkeletons({ cols, count, top }: { cols: number; count: number; top?: number }) {
  return (
    <div
      className="tile-skeletons"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, top }}
      data-more={top !== undefined || undefined}
      role="status"
      aria-label={top === undefined ? "Loading posts" : "Loading more"}
      data-testid={top === undefined ? "feed-loading" : "grid-loading-more"}
    >
      {Array.from({ length: count }, (_, k) => (
        <div key={k} className="sk-tile" aria-hidden>
          <span className="sk-band" />
          <span className="tile-nums">
            <span className="sk-band" style={{ width: [28, 22, 32][k % 3] }} />
            <span className="sk-band" style={{ width: [34, 28, 24][(k + 1) % 3] }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** The window's cap on a feed picture's height (none on a phone). */
function useTallCap(): number {
  return useSyncExternalStore(
    (cb) => {
      addEventListener("resize", cb);
      return () => removeEventListener("resize", cb);
    },
    () => tallCap(matchMedia(RAIL_QUERY).matches, innerHeight),
    () => Infinity,
  );
}

/** A grid tile (DESIGN.md "Grid view"): the picture cropped square, the score and favs under it. */
function Tile({ post, fresh, style, onOpen, onMenu }: { post: Post; fresh: boolean; style: React.CSSProperties; onOpen: () => void; onMenu: () => void }) {
  const src = post.files.preview.jpg ?? post.files.sample.jpg;
  // the pages capsule comes in with the picture: a waiting tile has only its band, a picture that fails never gets one
  const [shown, setShown] = useState(false);
  const { wait, well, img: pic } = usePicWait(
    src,
    () => {
      setShown(true);
      pictureLoaded(post.id, true);
    },
    () => {
      setShown(false);
      pictureLoaded(post.id, false);
    },
  );
  const favs = getFavs();
  const faved = useStore(favs.store, (s) => favedOf(s, post));
  const count = useStore(favs.store, (s) => favCountOf(s, post));
  const score = post.stats.score.total;
  // Inkbunny has no score (UX §15)
  const ib = siteOf(post.id) === "ib";
  const pages = tilePages(post);
  // Holding a tile (400 ms) or right-clicking it opens its menu (DESIGN.md "Holding a grid tile"; on a
  // computer, right-click or the menu key). Nothing shows on the tile under the pointer.
  const held = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number; done: boolean } | null>(null);
  /** when a hold last opened the menu: the click or menu event that follows it isn't a tap */
  const heldAt = useRef(-Infinity);
  const [sunk, setSunk] = useState(false);
  useEffect(() => () => clearTimeout(held.current?.t), []);
  const justHeld = () => performance.now() - heldAt.current < 600;
  const cancel = () => {
    if (held.current) clearTimeout(held.current.t);
    if (!held.current?.done) held.current = null;
    setSunk(false);
  };
  return (
    <button
      type="button"
      className="feed-tile"
      style={style}
      data-held={sunk || undefined}
      onClick={(e) => {
        // the click that ends a hold isn't a tap
        if (justHeld()) {
          heldAt.current = -Infinity;
          e.preventDefault();
          return;
        }
        onOpen();
      }}
      onPointerDown={(e) => {
        held.current = null;
        if (e.pointerType === "mouse") return;
        const at = { x: e.clientX, y: e.clientY };
        const t = setTimeout(() => {
          if (!held.current) return;
          held.current.done = true;
          heldAt.current = performance.now();
          setSunk(false);
          onMenu();
        }, 400);
        held.current = { t, ...at, done: false };
        setSunk(true);
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (h && !h.done && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) cancel();
      }}
      onPointerUp={() => {
        if (held.current && !held.current.done) cancel();
        else setSunk(false);
      }}
      onPointerCancel={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        // (a phone's own long-press menu event, after the hold already opened it)
        if (justHeld()) return;
        cancel();
        onMenu();
      }}
      aria-label={`Post ${postRef(post)}${fresh ? ", new" : ""}${ib ? "" : `, score ${score}`}, ${count} ${count === 1 ? "favorite" : "favorites"}${faved ? ", favorited" : ""}${pages ? `, ${pages.say}` : ""}`}
      data-testid="grid-tile"
      data-post-id={post.id}
      data-new={fresh || undefined}
    >
      <span ref={well} className="tile-art" style={{ height: (style.width as number) || undefined }} data-pic-wait={wait}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote CDN thumbnails */}
        {src && <img {...pic} ref={(el) => { pic.ref(el); if (el?.complete && el.naturalWidth > 0) setShown(true); }} src={src} alt="" loading="lazy" decoding="async" draggable={false} />}
        {mediaKind(post) === "video" && (
          <span className="tile-video" aria-hidden>
            <Play />
          </span>
        )}
        {/* a sign, not a button: the tap is the tile's */}
        {pages && shown && (
          <span className="tile-pages" aria-hidden data-testid="tile-pages">
            <PagesGlyph />
            {pages.count}
          </span>
        )}
        <DevSlot post={post} as="tile" />
      </span>
      <span className="tile-nums" aria-hidden>
        {!ib && (
          <span className="tile-up">
            <ArrowUp />
            {compact(score)}
          </span>
        )}
        <span className="tile-favs" data-on={faved || undefined}>
          <Heart />
          {compact(count)}
        </span>
      </span>
    </button>
  );
}
