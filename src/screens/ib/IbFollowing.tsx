"use client";

/**
 * Following with Inkbunny's inbox (`/following`, docs/inkbunny/UX.md §7, PLAN P7): the "New Submissions" of the
 * artists you watch, newest added first. A post is New when it entered the inbox after the session's threshold T
 * (`state/ibFollowing.ts`); the "You're caught up" divider sits where New ends, dots and divider stay put all
 * session, and an `Updated` submission is New again with that word in place of "New". Inkbunny's inbox has no
 * API for "read", so marking seen moves a marker of our own, on this device, with the e621 screen's rules: a
 * screen past the divider and at rest, no filter on, nothing newer in the inbox (else the pill). In this
 * chunk: only an Inkbunny-on, signed-in Following loads it (`src/shell/lazy.ts`).
 */
import { ArrowUp, Eye, MoreHorizontal, Search } from "lucide-react";
import { createElement, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StateBlock } from "@/components/State";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import type { Post } from "@/lib/e621/types";
import { dividerIndex, feedRows, newCountLabel } from "@/lib/following/feed";
import { scrolledPast, SEEN_IDLE_MS } from "@/lib/following/marker";
import { isNewIb } from "@/lib/ib/following";
import { submissionOf, siteOf, type PostId } from "@/lib/ib/ids";
import { IbQueue } from "@/lib/ib/queue";
import { getNav } from "@/nav/history";
import { paramId } from "@/nav/routes";
import { isLocked, setLockedY } from "@/nav/scroll";
import { onFeedTag } from "@/screens/actions";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet } from "@/screens/feedParts";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { toast } from "@/shell/toast";
import { getFeeds } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getIbFollowing } from "@/state/ibFollowing";
import { getIbWatches } from "@/state/ibWatches";
import { newOnFollowing } from "@/state/following";
import { getPrefs } from "@/state/prefs";
import { shallow, useStore } from "@/state/store";
import { EmptyInbox } from "./EmptyInbox";
import { IbChips } from "./IbChips";
import { useIbFeed } from "./useIbFeed";

const PullToRefresh = lazy(() => import("@/feed/PullToRefresh").then((m) => ({ default: m.PullToRefresh })));
const FollowingSheets = lazy(() => import("@/screens/FollowingSheets"));

const NO_POSTS: Post[] = [];
const INBOX = { kind: "inbox" } as const;
/** A screen coming back checks for new posts at most this often (as e621's does). */
const RECHECK_MS = 15_000;
/** A mark that failed waits this long before trying again on its own. */
const RETRY_FAILED_MS = 60_000;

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

/** The new-posts pill's words, as e621's: "6 new posts", "100+ new posts". */
const pillLabel = (n: { count: number; more: boolean } | null) => (!n || n.count === 0 ? "New posts" : `${n.count}${n.more ? "+" : ""} new post${n.count === 1 && !n.more ? "" : "s"}`);

/** Runs opened with "+N more" (by first post id): the session's, as on the e621 screen. */
const expandedRuns = new Set<PostId>();

export function IbFollowingScreen({ siteChip, below }: { siteChip?: ReactNode; below?: ReactNode }) {
  const user = useStore(getIbFlags().store, (f) => f.user);
  const fol = getIbFollowing();
  // the session's threshold is read (and made, on a first sign-in) before the feed is shown
  useLayoutEffect(() => {
    if (user) fol.open(user);
  }, [user, fol]);
  const open = useStore(fol.store, (s) => !!user && s.user === user.toLowerCase() && s.threshold !== null);
  const [grid, setGrid] = useState(false);
  const { sheet } = useScreen();
  const head = (count: string | null, tools: ReactNode) => (
    <TitleRow title="Following" count={count}>
      {tools}
    </TitleRow>
  );
  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        {user && open ? <InboxFeed key={user} user={user} grid={grid} setGrid={setGrid} sheet={sheet} head={head} siteChip={siteChip} below={below} /> : head(null, null)}
        {!open && <div className="feed-list" data-testid="feed-waiting" />}
      </div>
    </GridSet>
  );
}

function InboxFeed({
  user,
  grid,
  setGrid,
  sheet,
  head,
  siteChip,
  below,
}: {
  user: string;
  grid: boolean;
  setGrid: (g: boolean) => void;
  sheet: string | null;
  head: (count: string | null, tools: ReactNode) => ReactNode;
  siteChip?: ReactNode;
  below?: ReactNode;
}) {
  const { entry, visible, play } = useScreen();
  const fol = getIbFollowing();
  const fs = useStore(fol.store, (s) => s, shallow);
  const filters = useStore(getPrefs().store, (p) => p.following);
  const feed = useIbFeed(INBOX, filters.media, filters.hideFaved);
  useStore(feed?.version ?? getFeeds().generation, (v) => v);
  const q = feed?.queue instanceof IbQueue ? feed.queue : null;
  const route = entry.route;
  const threshold = fs.threshold;
  const [expanded, setExpanded] = useState<ReadonlySet<PostId>>(() => new Set(expandedRuns));
  const filtered = filters.media !== DEFAULT_FILTERS.media || filters.hideFaved;

  const fresh = useCallback((p: Post) => isNewIb(p, threshold), [threshold]);
  const posts = q?.posts ?? NO_POSTS;
  const newCount = useMemo(() => posts.filter(fresh).length, [posts, posts.length, fresh]); // eslint-disable-line react-hooks/exhaustive-deps -- the queue grows in place
  const last = posts[posts.length - 1];
  // A failed page doesn't end the list: more new posts may still be past it.
  const more = !!q && !q.exhausted && (!last || fresh(last));
  // Once marked seen this session nothing here is unseen: the counts clear, the dots and the divider stay on T.
  const unseen = fs.marked ? 0 : newCount;
  // watching no one: nothing to be caught up on, so no subtitle (the empty state says why)
  const watchesNone = useStore(getIbWatches().store, (w) => w.status === "ready" && w.watches.length === 0);
  const label = watchesNone ? "" : newCountLabel(unseen, more && !fs.marked);
  useEffect(() => newOnFollowing.set({ user, count: unseen, more: more && !fs.marked, site: "ib" }), [user, unseen, more, fs.marked]);

  const rowsFor = useCallback(
    (list: Post[], exhausted: boolean) => feedRows(list, fresh, dividerIndex(list, fresh, exhausted), expanded),
    [fresh, expanded],
  );

  // ---- the new-posts pill: checked on coming back to the screen (UX §4), never inserted unasked ----
  const [counted, setCounted] = useState<{ q: object; n: { count: number; more: boolean } } | null>(null);
  const newer = counted && counted.q === q ? counted.n : null;
  const lastCheck = useRef(0);
  const checkNewer = useRef<(force: boolean) => Promise<void>>(async () => {});
  useLayoutEffect(() => {
    checkNewer.current = async (force: boolean) => {
      if (!q || q.inboxTop === null || (!force && Date.now() - lastCheck.current < RECHECK_MS)) return;
      lastCheck.current = Date.now();
      try {
        const n = await q.countNewer();
        if (n.count > 0) setCounted({ q, n });
      } catch {
        // offline or busy: the next return asks again
      }
    };
  });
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
  useEffect(() => {
    if (fs.newer) void checkNewer.current(true);
  }, [fs.newer]);

  // ---- marking seen ----
  const marking = useRef(false);
  const failedAt = useRef<number | null>(null);
  const attempt = useRef<(force: boolean) => void>(() => {});
  const markIfDue = (force: boolean) => {
    if (!q) return;
    const s = fol.store.get();
    if (s.marked || marking.current || s.threshold === null) return;
    // Newer posts are known to be waiting (the pill is up): no point asking again until a refresh.
    if (s.newer && !force) return;
    // A mark just failed (offline, busy): wait a minute before trying again on our own.
    if (!force && failedAt.current !== null && Date.now() - failedAt.current < RETRY_FAILED_MS) return;
    // With a filter on, some new posts were never shown (rule 2); a mark you asked for skips that.
    if (!force && filtered) return;
    const top = q.inboxTop;
    // nothing in the inbox is above what's already marked, or above T: nothing to move
    if (top === null || top <= (s.marker ?? s.threshold)) {
      if (force) toast("Nothing newer to mark as seen");
      return;
    }
    marking.current = true;
    void q
      .countNewer()
      .then((n) => {
        if (n.count > 0) {
          fol.setNewer(true);
          if (force) toast("New posts came in, so nothing was marked. Refresh to see them.");
          return;
        }
        fol.mark(top, user);
        toast("Marked as seen on this device", { icon: createElement(Eye) });
      })
      .catch((e: unknown) => {
        failedAt.current = Date.now();
        // an automatic try backs off quietly; only a mark you asked for says why
        if (force) toast.error(`Couldn't mark as seen: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        marking.current = false;
      });
  };
  useLayoutEffect(() => {
    attempt.current = markIfDue;
  });

  // Rule 1, scrolling: a screen past the divider, then at rest.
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

  // Rule 1, playing: the player went past the last new post (to an old one). Opening an old post straight
  // away (a tap below the divider, a link, a reload) isn't playing past anything.
  const playedNew = useRef(false);
  useEffect(() => {
    const pid = paramId(play);
    const sub = pid !== null && siteOf(pid) === "ib" ? submissionOf(pid) : null;
    const at = sub === null ? undefined : posts.find((p) => p.ib?.sub === sub);
    if (!play || !at || threshold === null) {
      playedNew.current = false;
      return;
    }
    if (fresh(at)) {
      playedNew.current = true;
      return;
    }
    if (playedNew.current) attempt.current(false);
  }, [play, threshold, posts, fresh]);

  const refresh = () => {
    if (!feed) return;
    setCounted(null);
    lastCheck.current = 0;
    failedAt.current = null;
    getFeeds().drop(feed.key);
    toTop(visible);
    // the next feed reads the same threshold: it is the session's
    fol.setNewer(false);
  };
  const showNewer = () => scrollUpThen(refresh);
  const onMedia = (media: typeof filters.media) => {
    getPrefs().setFollowing({ ...filters, media });
    toTop(visible);
  };
  const onHideFaved = (hideFaved: boolean) => {
    getPrefs().setFollowing({ ...filters, hideFaved });
    toTop(visible);
  };

  const caughtNote = fs.marked ? "Inkbunny still shows them as unread" : fs.olderNote ? "Older unread posts from Inkbunny are below." : undefined;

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
      <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" data-menu="menu" onClick={() => getNav().openSheet("menu")} data-testid="following-more">
        <MoreHorizontal aria-hidden />
      </button>
    </div>
  );

  return (
    <>
      {head(unseen > 0 ? label : null, tools)}
      <Suspense fallback={null}>
        <PullToRefresh enabled={visible && !sheet && !play} onRefresh={async () => refresh()} />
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
      {siteChip}
      <IbChips media={filters.media} onMedia={onMedia} hideFaved={filters.hideFaved} onHideFaved={onHideFaved} />
      {below}
      {(fs.newer || newer) && (
        <div className="top-pill-row">
          <button type="button" className="top-pill" onClick={showNewer} data-testid="new-posts-pill">
            <ArrowUp aria-hidden /> {pillLabel(newer)}
          </button>
        </div>
      )}
      <FeedBody
        feed={feed}
        grid={grid}
        route={route}
        anchorKey={feed ? `following:${feed.key}` : undefined}
        empty={(stats) =>
          filtered || stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 ? (
            <StateBlock
              mood="look"
              screen
              head="No posts match"
              text="Your filters, ratings or blacklist hide everything in your inbox."
              testId="following-empty"
              actions={
                filtered && (
                  <button
                    type="button"
                    className="btn-tonal"
                    onClick={() => {
                      getPrefs().setFollowing({ ...filters, media: DEFAULT_FILTERS.media, hideFaved: false });
                      toTop(visible);
                    }}
                  >
                    Reset filters
                  </button>
                )
              }
            />
          ) : (
            <EmptyInbox />
          )
        }
        onTag={onFeedTag}
        rowsFor={rowsFor}
        fresh={fresh}
        caughtNote={caughtNote}
        onExpand={(run) => {
          expandedRuns.add(run);
          setExpanded(new Set(expandedRuns));
        }}
        onView={onView}
      />
      <PlayFab feed={feed} route={route} count={unseen} />
      {(sheet === "menu" || sheet === "mark-all") && (
        <Suspense fallback={null}>
          <FollowingSheets
            sheet={sheet}
            count={{ n: newCount, more }}
            canMark={newCount > 0 && !fs.marked}
            onRefresh={refresh}
            onMark={() => attempt.current(true)}
            where="on this device"
          />
        </Suspense>
      )}
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </>
  );
}
