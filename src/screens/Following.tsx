"use client";

/**
 * Following (`/following`, the home tab, UX §5): new posts from the tags you follow on e621,
 * newest first. Posts above e621's "seen" marker (as read at the start of the session) are New;
 * a "You're caught up" divider sits at the marker, and runs of one artist's new posts fold to
 * three and "+N more". Once you've scrolled a screen past the divider and rested (or played past
 * it), with no filter on and nothing newer on e621, the marker moves (owner Q8), and a toast says so.
 */
import { paramId } from "@/nav/routes";
import { ArrowUp, MoreHorizontal, Search } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Wordmark } from "@/components/Wordmark";
import { DEFAULT_FILTERS, filtersOn, isDefaultFilters, type Filters } from "@/lib/feed/filters";
import type { Post } from "@/lib/e621/types";
import { dividerIndex, feedRows, isNew, newCountLabel, SUBSCRIPTIONS, withSuggestions } from "@/lib/following/feed";
import { scrolledPast, SEEN_IDLE_MS, shouldMarkSeen } from "@/lib/following/marker";
import { ChipsRow, FilterSheet, type ChipId } from "@/feed/Chips";
import { getNav, openSheetName } from "@/nav/history";
import { isLocked, setLockedY } from "@/nav/scroll";
import { useScreen } from "@/shell/context";
import { afterFirstPictures, FeedSuggestions, watchFeedSuggestions } from "@/shell/lazy";
import { TitleRow } from "@/shell/TitleRow";
import { getFeeds, feedQuery, type Feed, type FeedSpec } from "@/state/feeds";
import { getFollowing, newOnFollowing, RETRY_FAILED_MS, type FollowingState } from "@/state/following";
import { FEED_HEAD_KEEP, FEED_HEAD_POSTS, FEED_HEAD_TTL, storage } from "@/lib/storage";
import { favCountOf, favedOf, getFavs } from "@/state/favs";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { shallow, useStore } from "@/state/store";
import { Goo } from "@/components/Goo";
import { getIbFlags } from "@/state/ibFlags";
import { useSwitch } from "@/state/site";
import { feedSite, sourcesMode, type FeedSite, type SourcesMode } from "@/state/sources";
import { BothFollowingScreen, IbFollowingScreen, IbNag, SignInE621Row } from "@/shell/lazy";
import { ErrorPanel, noMatchSentence, quietEmpty, StateBlock } from "@/components/State";
import { onFeedTag, openSignIn } from "./actions";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, useFeed } from "./feedParts";
import { e6Number, idFrom, siteOf, type PostId } from "@/lib/ib/ids";

/** only the signed-in feed pulls to refresh: a signed-out cold load never fetches it */
const PullToRefresh = lazy(() => import("@/feed/PullToRefresh").then((m) => ({ default: m.PullToRefresh })));

const CHIPS: ChipId[] = ["media", "hideFaved"];
const POPULAR: FeedSpec = { kind: "search", tags: "order:rank", filters: DEFAULT_FILTERS };

const NO_POSTS: Post[] = [];
/** Runs opened with "+N more" (by first post id): they stay open for the session, reloads too. */
const RUNS_KEY = "e6ss:v1:followingRuns";
const expandedRuns = new Set<PostId>();
let runsRead = false;
function readRuns(): Set<PostId> {
  if (!runsRead) {
    runsRead = true;
    try {
      const ids = JSON.parse(sessionStorage.getItem(RUNS_KEY) ?? "[]");
      if (Array.isArray(ids)) for (const id of ids) {
        const k = idFrom(id);
        if (k) expandedRuns.add(k);
      }
    } catch {
      // unreadable: start folded
    }
  }
  return expandedRuns;
}
function expandRun(id: PostId): Set<PostId> {
  readRuns().add(id);
  try {
    sessionStorage.setItem(RUNS_KEY, JSON.stringify([...expandedRuns].slice(-200)));
  } catch {
    // full or off: kept for this page only
  }
  return new Set(expandedRuns);
}

const onTag = onFeedTag;

function toTop(visible: boolean) {
  if (!visible) return;
  if (isLocked()) setLockedY(0);
  else window.scrollTo(0, 0);
}

/** Smooth-scroll to the top (instant with reduced motion), then run `then`. */
function scrollUpThen(then: () => void) {
  if (isLocked() || window.scrollY <= 0) return then();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  const started = performance.now();
  const wait = () => {
    if (window.scrollY <= 1 || performance.now() - started > 900) then();
    else requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}

/** The new-posts pill's label: "↑ 6 new posts", "↑ 30+ new posts", or just "New posts" before a count. */
export function newPostsLabel(n: { count: number; more: boolean } | null): string {
  if (!n || n.count === 0) return "New posts";
  return `${n.count}${n.more ? "+" : ""} new post${n.count === 1 && !n.more ? "" : "s"}`;
}
/** A screen coming back checks for new posts at most this often. */
const RECHECK_MS = 15_000;
/** Feeds already started from their saved first page (once each). */
const seededFeeds = new WeakSet<object>();

export function FollowingScreen() {
  const { sheet } = useScreen();
  const session = useStore(getSession().store, (s) => s);
  const signedIn = !!session.creds && !!session.user && !session.link;
  const following = getFollowing();
  const fs = useStore(following.store, (s) => s, shallow);
  // the top bar's gold count: what the feed found new
  const fresh = useStore(newOnFollowing, (n) => n);
  const [grid, setGrid] = useState(false);
  // Inkbunny's inbox, when Inkbunny is on and signed in and the chip (or the lone sign-in) says so (UX §16)
  const { mode, site, chip, onBoth } = useFollowingSite(session.creds !== null && !session.link);
  // e621 signed in, Inkbunny not: the row to sign in (on Both, the banner)
  const nag = <Nag text="Sign in to Inkbunny to see its new posts" both={onBoth ? "e6" : undefined} />;

  useEffect(() => {
    // an Inkbunny screen asks e621 for nothing (the marker is read when e621's own feed shows)
    if (signedIn && fs.user && fs.status === "idle" && site === "e6") void following.load();
  }, [signedIn, fs.user, fs.status, following, site]);

  const follows = fs.anchor !== null && (fs.anchor.tag_count ?? 1) > 0;
  const feedReady = signedIn && fs.status === "ready" && follows;

  const tools = (
    <div className="tools">
      <button
        type="button"
        className="toolbar-circle tool-search"
        aria-label="Search"
        onClick={() => getNav().push({ screen: { kind: "search" }, play: null }, { from: "following" })}
      >
        <Search aria-hidden />
      </button>
      <GridToggle grid={grid} setGrid={setGrid} />
      {feedReady && (
        <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" data-menu="menu" onClick={() => getNav().openSheet("menu")} data-testid="following-more">
          <MoreHorizontal aria-hidden />
        </button>
      )}
    </div>
  );
  // the title row, with something else in place of the tools on the first run's pick list
  const head = (right: ReactNode = tools) => (
    <TitleRow title="Following" count={fresh.user !== null && fresh.user === session.user?.name && fresh.site !== "ib" && fresh.count > 0 ? newCountLabel(fresh.count, fresh.more) : null}>
      {right}
    </TitleRow>
  );
  const noOne = session.ready && signedIn && fs.status === "ready" && !follows;
  // followed someone from Popular artists: the list stays up (to follow more) until "Show my feed"
  // (kept per account: another account signing in starts from its own Following)
  const [browsingAs, setBrowsingAs] = useState<string | null>(null);
  const browsing = signedIn && browsingAs !== null && browsingAs === session.user?.name;
  const first = noOne || browsing;

  if (chip === "both")
    return (
      <Suspense fallback={<div className="screen-frame">{head(null)}<Waiting /></div>}>
        <BothFollowingScreen />
      </Suspense>
    );
  if (site === "ib")
    return (
      <Suspense fallback={<div className="screen-frame">{head(null)}<Waiting /></div>}>
        <IbFollowingScreen below={mode === 3 ? <Suspense fallback={null}><SignInE621Row both={onBoth} /></Suspense> : undefined} />
      </Suspense>
    );

  return (
    <GridSet value={setGrid}>
    <div className="screen-frame" data-grid={grid || undefined}>
      {first ? (
        <Suspense
          fallback={
            <>
              {head()}
              <Waiting />
            </>
          }
        >
          <FirstRun
            key={session.user?.name}
            // a first run (no follows yet) keeps the "Sign in to Inkbunny" row under the title too (UX §16 row 5)
            head={mode === 5 ? (right) => <>{head(right)}{nag}</> : head}
            popular={<Popular grid={grid} />} browsing={(on) => setBrowsingAs(on ? (session.user?.name ?? null) : null)} hasFollows={browsing && !noOne} />
        </Suspense>
      ) : (
        <>
          {head()}
          {mode === 5 && nag}
          {!session.ready || (signedIn && (fs.status === "idle" || fs.status === "loading")) ? (
            <Waiting />
          ) : !signedIn ? (
            <Landing grid={grid} nag={mode === 2 ? <Nag text="Or sign in to Inkbunny" /> : undefined} />
          ) : fs.status === "error" ? (
            <ErrorPanel error={fs.error ?? "e621 didn't answer"} onRetry={() => void following.load()} testId="following-error" />
          ) : (
            <FollowingFeed fs={fs} grid={grid} sheet={sheet} />
          )}
        </>
      )}
    </div>
    </GridSet>
  );
}

function FollowingFeed({ fs, grid, sheet }: { fs: FollowingState; grid: boolean; sheet: string | null }) {
  const { entry, visible, play } = useScreen();
  const following = getFollowing();
  const filters = useStore(getPrefs().store, (p) => p.following);
  const spec = useMemo<FeedSpec>(() => ({ kind: "search", tags: SUBSCRIPTIONS, filters }), [filters]);
  const feed = useFeed(spec, null);
  useStore(feed?.version ?? getFeeds().generation, (v) => v);
  const threshold = fs.threshold;
  const [expanded, setExpanded] = useState<ReadonlySet<PostId>>(() => new Set(readRuns()));
  const route = entry.route;
  const session = useStore(getSession().store, (s) => s);

  const q = feed?.queue ?? null;
  // New ends at what's been marked seen this session (UX §5 Following): the counts and the dots. The
  // divider and the folded runs are the feed's shape, so they keep the threshold the feed started
  // with; a feed started after a mark (the pill, a refresh, a filter change) starts from the mark.
  const seenTo = threshold === null ? null : Math.max(threshold, fs.seenTo ?? 0);
  const [shapeOf, setShapeOf] = useState<{ q: object | null; user: string | null; t: number | null }>({ q, user: fs.user, t: seenTo });
  // (the threshold itself can arrive after the feed: a first follow, a slow anchor; and it's per account)
  if (shapeOf.q !== q || shapeOf.user !== fs.user || (shapeOf.t === null && seenTo !== null)) setShapeOf({ q, user: fs.user, t: seenTo });
  const shape = shapeOf.q === q && shapeOf.user === fs.user && shapeOf.t !== null ? shapeOf.t : seenTo;

  // ---- the new-posts pill: checked on coming back to the screen (UX §4), never inserted unasked ----
  // Kept with the queue it counted for: a new feed starts without a pill.
  const [counted, setCounted] = useState<{ q: object; n: { count: number; more: boolean } } | null>(null);
  const newer = counted && counted.q === q ? counted.n : null;
  const lastCheck = useRef(0);
  const checkNewer = useRef<(now: boolean) => Promise<void>>(async () => {});
  useLayoutEffect(() => {
    checkNewer.current = async (force: boolean) => {
      if (!q?.countNewer || !q.rawMax || (!force && Date.now() - lastCheck.current < RECHECK_MS)) return;
      lastCheck.current = Date.now();
      try {
        const n = await q.countNewer();
        if (n.count > 0) setCounted({ q, n });
      } catch {
        // offline or busy: the next return asks again
      }
    };
  });
  // ---- instant paint: start from the first posts saved last time (Remember only, up to a day) ----
  /**
   * when the first posts on show came from e621 (for the queue they belong to); `kept`: e621's first page
   * was read behind them and saved for the next launch, so these stay as they are on screen but not on disk
   */
  const headAt = useRef<{ q: object; at: number; kept?: boolean } | null>(null);
  const headSig = useRef("");
  /** e621's first page as read behind a paint, saved for the feed with this key: the pill starts from it */
  const readBehind = useRef<{ key: string; at: number } | null>(null);
  useLayoutEffect(() => {
    if (!feed || !session.user || !session.remember || seededFeeds.has(feed)) return;
    const name = session.user.name;
    const head = storage.loadFeedHead(name, feed.key, Date.now(), FEED_HEAD_KEEP);
    // Kept longer than FEED_HEAD_TTL: not before e621 has answered for the key, as they were filtered by that
    // visit's blacklist and one changed on e621.net since must never show (a review, 2026-12-07). Within it,
    // painted at once as before.
    if (head && !session.checked && Date.now() - head.at > FEED_HEAD_TTL) return;
    seededFeeds.add(feed);
    const q = feed.queue;
    if (!head || !q.seed?.(head.posts, head.rawMax)) return;
    headAt.current = { q, at: head.at };
    // Fresh enough to be the feed: only count what came since. Older: read e621's first page behind the
    // paint (one request, as the count is), count from it, and keep it for the next launch.
    if (Date.now() - head.at <= FEED_HEAD_TTL || !q.freshHead) return void checkNewer.current(true);
    lastCheck.current = Date.now();
    const remember = session.remember;
    q.freshHead().then(
      (fresh) => {
        if (fresh.newer.count > 0) setCounted({ q, n: fresh.newer });
        if (fresh.posts.length === 0 || getSession().store.get().user?.name !== name) return;
        const at = Date.now();
        storage.saveFeedHead(name, { key: feed.key, at, posts: fresh.posts.slice(0, FEED_HEAD_POSTS), rawMax: fresh.rawMax }, remember);
        readBehind.current = { key: feed.key, at };
        if (headAt.current?.q === q) headAt.current = { ...headAt.current, kept: true };
      },
      () => {
        // offline or busy: the next return counts again
      },
    );
  }, [feed, session.user, session.remember, session.checked]);
  // Save the first posts once e621 sent them, and again when they change (a heart, a hidden post),
  // keeping when they came from e621: a seeded copy still ages out on time. Hearts given since are
  // folded in (cards read them from the favorites overlay, not the post).
  const favState = useStore(getFavs().store, (s) => s);
  useEffect(() => {
    if (!feed || !q || q.posts.length === 0 || !session.user) return;
    if (q.posts.length < FEED_HEAD_POSTS && !q.exhausted) return;
    if (headAt.current?.q !== q) {
      if (q.seeded) return;
      headAt.current = { q, at: Date.now() };
      headSig.current = "";
    }
    // the posts on show are older than the first page already kept
    if (headAt.current.kept) return;
    const posts = (q.headPosts?.(FEED_HEAD_POSTS) ?? q.posts.slice(0, FEED_HEAD_POSTS)).map((p) =>
      favState.overlay.has(p.id) ? { ...p, stats: { ...p.stats, is_favorited: favedOf(favState, p), fav_count: favCountOf(favState, p) } } : p,
    );
    const sig = posts.map((p) => `${p.id}${p.stats.is_favorited ? "f" : ""}`).join();
    if (sig === headSig.current) return;
    headSig.current = sig;
    storage.saveFeedHead(session.user.name, { key: feed.key, at: headAt.current.at, posts, rawMax: q.rawMax }, session.remember);
  });

  // Coming back: a hidden <Activity> runs no effects, so its effects coming back is the sign.
  const shownBefore = useRef(false);
  useEffect(() => {
    if (shownBefore.current && visible) void checkNewer.current(false);
    shownBefore.current = true;
  }, [visible]);
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && visible) void checkNewer.current(false);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [visible]);
  // The mark's own check found newer posts: count them for the pill.
  useEffect(() => {
    if (fs.newer) void checkNewer.current(true);
  }, [fs.newer]);
  const posts = q?.posts ?? NO_POSTS;
  const newCount = useMemo(() => posts.filter((p) => isNew(p, seenTo)).length, [posts, posts.length, seenTo]); // eslint-disable-line react-hooks/exhaustive-deps -- the queue grows in place
  const last = posts[posts.length - 1];
  // A failed page doesn't end the list: more new posts may still be past it.
  const more = !!q && !q.exhausted && (!last || isNew(last, seenTo));
  // Marked seen: what it covered isn't new any more, so the counts (subtitle, badge, Play) and the
  // dots clear; posts that came in since stay new.
  const unseen = newCount;
  const label = newCountLabel(unseen, more);
  const me = useStore(getSession().store, (s) => s.user?.name ?? null);
  useEffect(() => newOnFollowing.set({ user: me, count: unseen, more }), [me, unseen, more]);
  const filtered = !isDefaultFilters(filters);

  // ---- "Artists you might like" (UX §5): got ready once the first page and its pictures are up, at idle ----
  const [sugg, setSugg] = useState(false);
  const started = !!q && (q.posts.length > 0 || q.exhausted);
  useEffect(() => {
    if (!started || sugg) return;
    let off: (() => void) | null = null;
    let gone = false;
    const go = () =>
      void watchFeedSuggestions(() => setSugg(true)).then(
        (o) => (gone ? o() : (off = o)),
        () => {},
      );
    // (after the first pictures: its chunk and its reads never race them)
    const later = afterFirstPictures(go);
    return () => {
      gone = true;
      later();
      off?.();
    };
  }, [started, sugg]);
  const suggest = sugg ? (
    <Suspense fallback={null}>
      <FeedSuggestions />
    </Suspense>
  ) : undefined;

  const rowsFor = useCallback(
    (list: Post[], exhausted: boolean) => {
      const divider = dividerIndex(list, shape, exhausted);
      const rows = feedRows(list, shape, divider, expanded);
      // every post so far is new and more are coming: the divider (and the row) are on a later page
      const dividerAhead = divider === null && !exhausted && list.length > 0 && isNew(list[0], shape);
      return sugg ? withSuggestions(rows, exhausted, dividerAhead) : rows;
    },
    [shape, expanded, sugg],
  );
  const fresh = useCallback((p: Post) => isNew(p, seenTo), [seenTo]);

  // ---- marking seen ----
  const attempt = useRef<(force: boolean) => void>(() => {});
  const markIfDue = (force: boolean) => {
    if (!feed || !q) return;
    const s = following.store.get();
    // Newer posts are known to be waiting (the pill is up): no point asking again until a refresh.
    if (s.newer && !force) return;
    // A mark just failed (offline, rate limit): wait a minute before trying again on our own.
    if (!force && s.failedAt !== null && Date.now() - s.failedAt < RETRY_FAILED_MS) return;
    const rawMax = q.rawMax ?? 0;
    const covered = s.seenTo !== null && rawMax <= s.seenTo;
    const step = shouldMarkSeen({ threshold: s.threshold, rawMax, seenPast: true, filtered, force, newer: null, done: covered || s.marking });
    if (step !== "check") return;
    const session = getSession().store.get();
    const env = { ratings: getPrefs().store.get().search.ratings, creds: session.creds, user: session.user };
    // The feed's own search, filters and all: anything it would never show can't hold the mark.
    const query = (above: number) => feedQuery({ kind: "search", tags: `${SUBSCRIPTIONS} id:>${above}`, filters }, env);
    void following.markSeen(rawMax, query, force);
  };
  useLayoutEffect(() => {
    attempt.current = markIfDue;
  });

  // Rule 1, scrolling: a screen past the divider, then at rest for 0.5 s.
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onView = useCallback(
    (v: { top: number; height: number; dividerTop: number | null; total: number }) => {
      clearTimeout(idle.current);
      if (!visible || !scrolledPast(v.dividerTop, v, v.total)) return;
      idle.current = setTimeout(() => attempt.current(false), SEEN_IDLE_MS);
    },
    [visible],
  );
  useEffect(() => () => clearTimeout(idle.current), []);
  useEffect(() => {
    if (!visible) clearTimeout(idle.current);
  }, [visible]);

  // Rule 1, playing: the player went past the last new post (to an old one). Opening an old post
  // straight away (a tap below the divider, a link, a reload) isn't playing past anything.
  const playedNew = useRef(false);
  useEffect(() => {
    const pid = paramId(play);
    // Inkbunny's inbox has its own New (S2): only an e621 post counts here
    const id = pid !== null && siteOf(pid) === "e6" ? e6Number(pid) : NaN;
    if (!play || !Number.isInteger(id) || seenTo === null) {
      playedNew.current = false;
      return;
    }
    if (id > seenTo) {
      // P6: e621-only today
      playedNew.current = true;
      return;
    }
    if (playedNew.current && posts.some((p) => p.id === pid)) attempt.current(false);
  }, [play, seenTo, posts]);

  const change = (f: Filters) => {
    getPrefs().setFollowing(f);
    toTop(visible);
  };
  /** `pill`: the new-posts pill starts from e621's first page read behind the launch's paint, if it's recent. */
  const refresh = (pill = false) => {
    if (!feed) return;
    following.clearNewer();
    setCounted(null);
    lastCheck.current = 0;
    const behind = readBehind.current;
    readBehind.current = null;
    const fromBehind = pill && behind?.key === feed.key && Date.now() - behind.at < FEED_HEAD_TTL && !fs.stale;
    // The saved first page is now old: the new feed starts from e621, not from it.
    if (session.user && !fromBehind) storage.saveFeedHead(session.user.name, null, session.remember);
    getFeeds().drop(feed.key);
    toTop(visible);
  };
  const showNewer = () => scrollUpThen(() => refresh(true));
  // Pull to refresh: what you follow, and the feed from its first page; the spinner waits for it.
  const pull = async () => {
    if (!feed) return;
    void following.reread();
    refresh();
    const env = { ratings: getPrefs().store.get().search.ratings, creds: session.creds, user: session.user };
    await getFeeds().get(spec, env).queue.ensure(0);
  };

  const caughtNote = fs.marked === "e621" ? "Marked as seen on e621" : fs.marked === "local" ? "Marked as seen on this device" : undefined;
  const followCount = fs.anchor?.tag_count ?? null;

  return (
    <>
      <Suspense fallback={null}>
        <PullToRefresh enabled={visible && !sheet && !play} onRefresh={pull} />
      </Suspense>
      <p className="screen-sub" aria-live="polite" data-testid="following-status">
        {label && unseen > 0 ? (
          <>
            <b>{label}</b> since your last visit
          </>
        ) : (
          label
        )}
      </p>
      <ChipsRow filters={filters} chips={CHIPS} onChange={change} />
      {(fs.newer || fs.stale || newer) && (
        <div className="top-pill-row">
          <button type="button" className="top-pill" onClick={showNewer} data-testid="new-posts-pill">
            <ArrowUp aria-hidden /> {newPostsLabel(newer)}
          </button>
        </div>
      )}
      <FeedBody
        feed={feed}
        grid={grid}
        route={route}
        anchorKey={feed ? `following:${feed.key}` : undefined}
        empty={(stats) =>
          // something was there, and the filters or the blacklist took it: say so, never "nothing yet"
          filtered || stats.blacklisted + stats.hidden + (stats.snoozed ?? 0) > 0 ? (
            <StateBlock
              mood="look"
              screen
              head="No posts match"
              text={noMatchSentence(filtersOn(filters), stats)}
              testId="following-empty"
              actions={
                filtered || stats.snoozed ? (
                  <>
                    {filtered && (
                      <button type="button" className="btn-tonal" onClick={() => change({ ...DEFAULT_FILTERS })}>
                        Reset filters
                      </button>
                    )}
                    {stats.snoozed ? (
                      <button type="button" className="btn-tonal" onClick={() => void getNav().goTab("artists")} data-testid="see-artists">
                        See your artists
                      </button>
                    ) : null}
                  </>
                ) : undefined
              }
            />
          ) : (
            <>
              <StateBlock
                mood="snooze"
                screen
                head="No posts yet"
                text={
                  followCount === 1
                    ? "The artist you follow hasn't posted since you joined."
                    : `None of the ${followCount ? `${followCount} ` : ""}artists you follow has posted since you joined.`
                }
                testId="following-empty"
                actions={
                  <button type="button" className="btn-tonal" onClick={() => getNav().push({ screen: { kind: "search" }, play: null })}>
                    Find more artists
                  </button>
                }
              />
              {suggest && <div className="feed-sugg feed-sugg-empty">{suggest}</div>}
            </>
          )
        }
        onTag={onTag}
        rowsFor={rowsFor}
        suggest={suggest}
        fresh={fresh}
        caughtNote={caughtNote}
        onExpand={(run) => setExpanded(expandRun(run))}
        onView={onView}
      />
      <PlayFab feed={feed} route={route} count={unseen} />
      <FilterSheet
        sheet={sheet}
        filters={filters}
        apply={(f) => {
          change(f);
          if (openSheetName()) void getNav().back();
        }}
      />
      {(sheet === "menu" || sheet === "mark-all") && (
        <Suspense fallback={null}>
          <FollowingSheets
            sheet={sheet}
            count={{ n: newCount, more }}
            canMark={newCount > 0 && !fs.marking}
            onRefresh={() => refresh()}
            onMark={() => attempt.current(true)}
          />
        </Suspense>
      )}
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </>
  );
}

/**
 * Waiting for e621 before the feed can start (the sign-in's first check, the marker's first read) or for
 * a screen's code: the feed's own first-load skeleton (UX §3 "First load"), not an empty page.
 */
function Waiting() {
  return (
    <div className="feed-list" data-testid="feed-waiting">
      <div className="feed-skeletons" role="status" aria-label="Loading posts">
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
    </div>
  );
}

/**
 * Which site Following shows (UX §16): the app-wide switch, as far as sign-in allows. Both is its own screen
 * (`BothFollowingScreen`, in the Inkbunny chunk); `site` is what the other two screens need.
 */
function useFollowingSite(e6: boolean): { mode: SourcesMode; site: "e6" | "ib"; chip: FeedSite; onBoth: boolean } {
  const flags = useStore(getIbFlags().store, (f) => f);
  const choice = useSwitch().choice;
  const mode = sourcesMode({ e6, ibOn: flags.on, ibSignedIn: flags.user !== null });
  const chip = feedSite(mode, choice);
  return { mode, site: chip === "ib" ? "ib" : "e6", chip, onBoth: choice === "both" };
}

/** The "Sign in to Inkbunny" row, from the Inkbunny chunk (it is only there while Inkbunny is on). */
const Nag = (p: { text: string; both?: "e6" | "ib" }) => (
  <Suspense fallback={null}>
    <IbNag {...p} />
  </Suspense>
);

/** Signed out (or on someone's share link): what Following is, and what's popular meanwhile. */
function Landing({ grid, nag }: { grid: boolean; nag?: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={card} className="state-hello" data-testid="following-signed-out">
        <Goo mood="wave" size={104} />
        <Wordmark />
        <h2 className="state-head">Follow the artists you love</h2>
        <p className="state-text">See their new posts first, all in one feed.</p>
        <button type="button" className="btn-gold" onClick={openSignIn} data-testid="following-sign-in">
          Sign in with e621
        </button>
        {/* the states' lesser way out, for someone not sure yet (DESIGN.md "The landing") */}
        <button type="button" className="btn-quiet" onClick={() => getNav().push({ screen: { kind: "features" }, play: null })} data-testid="following-features">
          See what it does
        </button>
      </div>
      {/* "Or sign in to Inkbunny" follows e621's own sign-in, under its card (UX §16 row 2; owner, 2026-11-30) */}
      {nag}
      <Popular grid={grid} gate={card} />
    </>
  );
}

/**
 * Signed in, following nothing yet: the first run (src/screens/FirstRun.tsx) in its own chunk. If
 * the chunk can't come (offline), the plain state and Popular today.
 */
const FollowingSheets = lazy(() => import("./FollowingSheets"));

const FirstRun = lazy(() =>
  import("./FirstRun").then(
    (m) => ({ default: m.FirstRun }),
    () => ({ default: FollowsNoOne }),
  ),
);

function FollowsNoOne({ head, popular }: { head: (right?: ReactNode) => ReactNode; popular: ReactNode }) {
  return (
    <>
      {head()}
      <StateBlock
        mood="snooze"
        head="You don't follow anyone yet"
        text="Tap Follow on an artist, and their new posts show up here first."
        testId="following-none"
      />
      {popular}
    </>
  );
}

function Popular({ grid, gate }: { grid: boolean; gate?: RefObject<HTMLElement | null> }) {
  const { entry, sheet } = useScreen();
  const feed: Feed | null = useFeed(POPULAR, null);
  return (
    <>
      <h2 className="section-title">Popular today</h2>
      <FeedBody
        feed={feed}
        grid={grid}
        route={entry.route}
        anchorKey={feed ? `following:${feed.key}` : undefined}
        empty={quietEmpty("Nothing popular right now", "Popular fills up through the day. Check back soon.", { testId: "popular-empty" })}
        onTag={onTag}
        follow
      />
      <PlayFab feed={feed} route={entry.route} gate={gate} />
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </>
  );
}
