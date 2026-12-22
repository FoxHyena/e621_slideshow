"use client";

/**
 * Following on Both (`/following`, docs/inkbunny/UX.md §7, §10, §16; PLAN P8): the tags you follow on e621 and the artists
 * you watch on Inkbunny in one feed. New is measured by each site's own marker (e621's number, Inkbunny's inbox time),
 * so every New post of either site is on top, in time order, above one "You're caught up" divider. e621 paints first
 * (its saved first page is instant); Inkbunny is waited for 1.5 s, and past that it arrives behind the new-posts pill,
 * never into the list being read. Marking seen moves both markers in one go, with one toast. In the Inkbunny chunk
 * (`src/shell/lazy.ts`): only a Following on Both's chip loads it.
 */
import { ArrowUp, Eye, MoreHorizontal, Search } from "lucide-react";
import { createElement, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StateBlock } from "@/components/State";
import type { Post } from "@/lib/e621/types";
import { DEFAULT_FILTERS, isDefaultFilters } from "@/lib/feed/filters";
import { dividerIndex, feedRows, newCountLabel } from "@/lib/following/feed";
import { scrolledPast, SEEN_IDLE_MS, shouldMarkSeen } from "@/lib/following/marker";
import { bothFollowing, bothFollowingEnv, type BothFollowingEnv } from "@/lib/ib/bothFeeds";
import { isNewIb, laterTime } from "@/lib/ib/following";
import { e6Number, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";
import { MergedQueue } from "@/lib/ib/merge";
import { FEED_HEAD_POSTS, storage } from "@/lib/storage";
import { getNav } from "@/nav/history";
import { paramId } from "@/nav/routes";
import { isLocked, setLockedY } from "@/nav/scroll";
import { ChipsRow } from "@/feed/Chips";
import { onSiteTag } from "./tags";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, REFRESHING, useRefresh, useShownFeed, useGrid } from "@/screens/feedParts";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { toast } from "@/shell/toast";
import { favCountOf, favedOf, getFavs } from "@/state/favs";
import { feedQuery, getFeeds, type FeedSpec } from "@/state/feeds";
import { getFollowing, newOnFollowing, RETRY_FAILED_MS } from "@/state/following";
import { getIbFlags } from "@/state/ibFlags";
import { getIbFollowing } from "@/state/ibFollowing";
import { getIbWatches } from "@/state/ibWatches";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { shallow, useStore } from "@/state/store";
import { BothRow } from "./BothRow";
import { LateChip } from "./LateChip";
import { EmptyInbox } from "./EmptyInbox";
import { ibNoMatch } from "./params";

const PullToRefresh = lazy(() => import("@/feed/PullToRefresh").then((m) => ({ default: m.PullToRefresh })));
const FollowingSheets = lazy(() => import("@/screens/FollowingSheets"));

const NO_POSTS: Post[] = [];
/** A screen coming back checks for new posts at most this often (as each site's own screen does). */
const RECHECK_MS = 15_000;
/** e621's marker, the half of both thresholds that needs a request, waits this long before e621 counts as failed (P8). */
const THRESHOLD_WAIT_MS = 10_000;
/** "+N more" runs opened this session */
const expandedRuns = new Set<PostId>();
/** Feeds already started from their saved first page (once each). */
const seededFeeds = new WeakSet<object>();

const CHIPS = ["media", "hideFaved"] as const;

function toTop(visible: boolean) {
  if (!visible) return;
  if (isLocked()) setLockedY(0);
  else window.scrollTo(0, 0);
}

/** The pill's words, as each site's: "6 new posts", "30+ new posts", "New posts" before a count. */
const pillLabel = (n: { count: number; more: boolean } | null) => (!n || n.count === 0 ? "New posts" : `${n.count}${n.more ? "+" : ""} new post${n.count === 1 && !n.more ? "" : "s"}`);

export function BothFollowingScreen() {
  const session = useStore(getSession().store, (s) => s);
  const ibUser = useStore(getIbFlags().store, (f) => f.user);
  const following = getFollowing();
  const fs = useStore(following.store, (s) => s, shallow);
  const fol = getIbFollowing();
  const e6 = !!session.creds && !!session.user && !session.link;
  // Inkbunny's threshold is read (and made, on a first sign-in) before the feed is shown
  useLayoutEffect(() => {
    if (ibUser) fol.open(ibUser);
  }, [ibUser, fol]);
  const ibOpen = useStore(fol.store, (s) => !!ibUser && s.user === ibUser.toLowerCase() && s.threshold !== null);
  useEffect(() => {
    if (e6 && fs.user && fs.status === "idle") void following.load();
  }, [e6, fs.user, fs.status, following]);
  // e621's marker is a request: 10 s without it and e621 is a failed side (the other's posts still show)
  const [late, setLate] = useState<string | null>(null);
  const waiting = e6 && fs.status !== "ready" && fs.status !== "error";
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setLate(fs.user), THRESHOLD_WAIT_MS);
    return () => clearTimeout(t);
  }, [waiting, fs.user, tries]);
  // e621's marker never came (or came too late): read it again where it failed, and build the feed afresh with what is known now
  const startRetry = () => {
    setTries((n) => n + 1);
    // the marker failed: read it again; it was only slow: wait for it again (the 10 s start over), so the feed is rebuilt with it
    setLate(null);
    if (fs.status === "error") void following.load();
  };
  const e6Known = fs.status === "ready" || fs.status === "error" || (late !== null && late === fs.user);
  const [grid, setGrid] = useGrid();
  const { sheet } = useScreen();
  const head = (count: string | null, tools: ReactNode) => (
    <TitleRow title="Following" count={count}>
      {tools}
    </TitleRow>
  );
  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        {ibUser && ibOpen && e6Known && session.user ? (
          <BothFeed key={`${session.user.name}|${ibUser}|${tries}`} e6User={session.user.name} ibUser={ibUser} grid={grid} setGrid={setGrid} sheet={sheet} head={head} onStartRetry={startRetry} e6Failed={fs.status === "error" ? (fs.error ?? "e621 didn't answer") : fs.status !== "ready" ? "e621 didn't answer" : null} />
        ) : (
          <>
            {head(null, null)}
            <div className="feed-list" data-testid="feed-waiting" />
          </>
        )}
      </div>
    </GridSet>
  );
}

function BothFeed({
  e6User,
  ibUser,
  grid,
  setGrid,
  sheet,
  head,
  e6Failed: e6FailedAtStart,
  onStartRetry,
}: {
  e6User: string;
  ibUser: string;
  grid: boolean;
  setGrid: (g: boolean) => void;
  sheet: string | null;
  head: (count: string | null, tools: ReactNode) => ReactNode;
  e6Failed: string | null;
  /** e621's marker never came: Retry reads it again and builds the feed afresh (the thresholds are frozen per feed) */
  onStartRetry: () => void;
}) {
  const { entry, visible, play } = useScreen();
  const following = getFollowing();
  const fol = getIbFollowing();
  const fs = useStore(following.store, (s) => s, shallow);
  const ibs = useStore(fol.store, (s) => s, shallow);
  const session = useStore(getSession().store, (s) => s);
  const filters = useStore(getPrefs().store, (p) => p.following);
  const ratings = useStore(getPrefs().store, (p) => p.search.ratings);
  const route = entry.route;
  // the thresholds and e621's failure are the session's, as this feed began: a marker that arrives late must not swap the feed under the reader
  const [{ e6Failed, e6Follows }] = useState(() => {
    const a = following.store.get().anchor;
    return { e6Failed: e6FailedAtStart, e6Follows: a !== null && (a.tag_count ?? 1) > 0 };
  });
  // New starts at what each side had marked seen when this feed started (its order and its divider are built on it), so a feed started
  // after a mark (the pill, a refresh, a filter change) starts from the marks; what is marked while it is on screen only clears the dots.
  const [{ e6T, ibT }, setStart] = useState(() => {
    const f = following.store.get();
    const b = fol.store.get();
    return { e6T: f.threshold === null ? null : Math.max(f.threshold, f.seenTo ?? 0), ibT: b.threshold === null ? null : laterTime(b.threshold, b.marker) };
  });
  const [patient, setPatient] = useState(false);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);

  const env = useMemo<BothFollowingEnv | null>(() => {
    if (ibT === null || !session.creds || !session.user) return null;
    return bothFollowingEnv({ ratings, filters, e6: { creds: session.creds, user: session.user }, ib: { user: ibUser }, e6Threshold: e6T, ibThreshold: ibT, e6Follows, e6Failed, patient, remember: session.remember });
  }, [ratings, filters, session.creds, session.user, session.remember, ibUser, e6T, ibT, e6Follows, e6Failed, patient]);
  const feed = useMemo(
    () => (env ? bothFollowing(reg, env) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `generation` re-asks after the registry dropped feeds; the env names the rest
    [reg, env, generation],
  );
  useShownFeed(feed);
  useStore(feed?.version ?? reg.generation, (v) => v);
  const q = feed?.queue instanceof MergedQueue ? feed.queue : null;
  const posts = q?.posts ?? NO_POSTS;
  const [expanded, setExpanded] = useState<ReadonlySet<PostId>>(() => new Set(expandedRuns));

  // New is each site's own: e621's number above its marker, Inkbunny's inbox time after its threshold (P8)
  // It ends at what each side has marked seen this session (the counts and the dots); the divider and the folded runs are the
  // feed's shape, so they keep the thresholds it started with, and a feed started after a mark starts from the marks.
  const e6Seen = e6T === null ? null : Math.max(e6T, fs.seenTo ?? 0);
  const ibSeen = ibT === null ? null : laterTime(ibT, ibs.marker);
  /** the next feed starts from the marks */
  const restartFromMarks = () => setStart({ e6T: e6Seen, ibT: ibSeen });
  const fresh = useCallback((p: Post) => (siteOf(p.id) === "ib" ? isNewIb(p, ibSeen) : e6Seen !== null && e6Number(p.id) > e6Seen), [e6Seen, ibSeen]);
  const inShape = useCallback((p: Post) => (siteOf(p.id) === "ib" ? isNewIb(p, ibT) : e6T !== null && e6Number(p.id) > e6T), [e6T, ibT]);
  const newCount = useMemo(() => posts.filter(fresh).length, [posts, posts.length, fresh]); // eslint-disable-line react-hooks/exhaustive-deps -- the queue grows in place
  const last = posts[posts.length - 1];
  const more = !!q && !q.exhausted && (!last || fresh(last));
  const failures = q?.failures ?? [];
  // a failed side can't be marked; neither can one left out of the first paint (its posts were never shown)
  const live = (site: "e6" | "ib") => {
    const c = q?.child(site);
    return !failures.some((f) => f.site === site) && !(q?.late ?? []).some((l) => l.site === site) && !(c && c.exhausted && c.posts.length === 0);
  };
  // seen: every side that is giving posts has nothing new left to mark: marked, or nothing above its marker (a failed side can't be).
  // Marked posts aren't new any more (the counts and the dots), and posts that came in since stay new.
  const ibTop = (q?.child("ib") as { inboxTop?: string | null } | undefined)?.inboxTop ?? null;
  const e6Nothing = e6Seen === null || (q?.rawMax ?? 0) <= e6Seen;
  const ibNothing = ibTop === null || ibTop <= (ibSeen ?? "");
  const seen = (!live("e6") || e6Nothing) && (!live("ib") || ibNothing) && (fs.marked !== null || ibs.marked);
  const unseen = newCount;
  const label = newCountLabel(unseen, more);
  useEffect(() => newOnFollowing.set({ user: e6User, count: unseen, more }), [e6User, unseen, more]);
  // remembered posts of an artist you no longer watch go once the watch list is known
  const ibChild = q?.child("ib") as { pruneUnwatched?: () => void; memoryCount?: number } | undefined;
  const remembered = ibChild?.memoryCount ?? 0;
  useEffect(() => {
    if (ibChild?.pruneUnwatched && remembered > 0) void getIbWatches().ensure().then(() => ibChild.pruneUnwatched?.());
  }, [ibChild, remembered]);
  const filtered = !isDefaultFilters(filters);

  const rowsFor = useCallback((list: Post[], exhausted: boolean) => feedRows(list, inShape, dividerIndex(list, inShape, exhausted), expanded), [inShape, expanded]);

  // ---- instant paint: e621's saved first page is in the feed already (`bothFollowingEnv` reads it); check for newer behind it ----
  const [counted, setCounted] = useState<{ q: object; n: { count: number; more: boolean } } | null>(null);
  const newer = counted && counted.q === q ? counted.n : null;
  const lastCheck = useRef(0);
  const checkNewer = useRef<(force: boolean) => Promise<void>>(async () => {});
  useLayoutEffect(() => {
    checkNewer.current = async (force: boolean) => {
      if (!q || (!force && Date.now() - lastCheck.current < RECHECK_MS)) return;
      lastCheck.current = Date.now();
      try {
        const n = await q.countNewer();
        if (n.count > 0) setCounted({ q, n });
      } catch {
        // offline or busy: the next return asks again
      }
    };
  });
  const e6q = q?.child("e6");
  useEffect(() => {
    if (!q || !e6q || !(e6q as { seeded?: boolean }).seeded || seededFeeds.has(q)) return;
    seededFeeds.add(q);
    void checkNewer.current(true);
  }, [q, e6q]);

  // Save e621's first posts once it sent them, as e621's own Following does (hearts given since folded in): the next visit paints from them
  const favState = useStore(getFavs().store, (s) => s);
  const headAt = useRef<{ q: object; at: number } | null>(null);
  const headSig = useRef("");
  useEffect(() => {
    if (!e6q || !session.user || !env || e6q.posts.length === 0) return;
    if (e6q.posts.length < FEED_HEAD_POSTS && !e6q.exhausted) return;
    if (headAt.current?.q !== e6q) {
      if (e6q.seeded) return;
      headAt.current = { q: e6q, at: Date.now() };
      headSig.current = "";
    }
    const list = (e6q.headPosts?.(FEED_HEAD_POSTS) ?? e6q.posts.slice(0, FEED_HEAD_POSTS)).map((p) => (favState.overlay.has(p.id) ? { ...p, stats: { ...p.stats, is_favorited: favedOf(favState, p), fav_count: favCountOf(favState, p) } } : p));
    const sig = list.map((p) => `${p.id}${p.stats.is_favorited ? "f" : ""}`).join();
    if (sig === headSig.current) return;
    headSig.current = sig;
    storage.saveFeedHead(session.user.name, { key: env.e6Key, at: headAt.current.at, posts: list, rawMax: e6q.rawMax ?? 0 }, session.remember);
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
    if (fs.newer || ibs.newer) void checkNewer.current(true);
  }, [fs.newer, ibs.newer]);

  // ---- marking seen: both markers, one toast ----
  const marking = useRef(false);
  const failedAt = useRef<number | null>(null);
  const attempt = useRef<(force: boolean) => void>(() => {});
  const markIfDue = (force: boolean) => {
    if (!q || marking.current) return;
    const s = following.store.get();
    const b = fol.store.get();
    // (once per post: what's marked stays marked, and newer posts loaded since can be marked again)
    const e6Due = live("e6") && !!s.anchor && !s.marking;
    const ibDue = live("ib") && b.threshold !== null;
    if (!e6Due && !ibDue) return;
    if (!force && failedAt.current !== null && Date.now() - failedAt.current < RETRY_FAILED_MS) return;
    // with a filter on, some new posts were never shown (rule 2); a mark you asked for skips that
    if (!force && filtered) return;
    const rawMax = q.rawMax ?? 0;
    const covered = s.seenTo !== null && rawMax <= s.seenTo;
    const e6Step = e6Due ? shouldMarkSeen({ threshold: s.threshold, rawMax, seenPast: true, filtered, force, newer: null, done: covered }) : "wait";
    const top = (q.child("ib") as { inboxTop?: string | null } | undefined)?.inboxTop ?? null;
    const ibMoves = ibDue && top !== null && top > (b.marker ?? b.threshold ?? "");
    if (e6Step !== "check" && !ibMoves) {
      if (force) toast("Nothing newer to mark as seen");
      return;
    }
    marking.current = true;
    const env = { ratings: getPrefs().store.get().search.ratings, creds: session.creds, user: session.user };
    const spec: FeedSpec = { kind: "search", tags: "", filters };
    const query = (above: number) => feedQuery({ ...spec, tags: `search:subscriptions id:>${above}` }, env);
    // Both sides mark what was shown, whether or not newer posts wait (e621's own check is inside `markSeen`, which keeps the mark on
    // this device then; Inkbunny's marker is ours alone); newer posts only bring the pill. One toast for both markers.
    void (async () => {
      let ibCheck: { count: number } | null = null;
      if (ibMoves) {
        // Inkbunny's check failing leaves its marker alone; e621's still goes
        ibCheck = await q.child("ib")!.countNewer!().catch(() => null);
        if (ibCheck === null) failedAt.current = Date.now();
      }
      const firstMark = !(s.seenTo !== null || b.marked);
      const e6r = e6Step === "check" ? await following.markSeen(rawMax, query, force, true) : "skipped";
      if (e6r === "failed") failedAt.current = Date.now();
      const ibMarked = ibMoves && ibCheck !== null && top !== null;
      if (ibMarked) fol.mark(top, ibUser);
      const newerWaits = (ibMarked && ibCheck!.count > 0) || e6r === "newer";
      if (ibMarked && ibCheck!.count > 0) fol.setNewer(true);
      const where = [e6r === "marked" ? "on e621" : null, e6r === "local" || e6r === "newer" || ibMarked ? "on this device" : null].filter(Boolean);
      // both sides: two lines, so a phone doesn't cut "on this device" (DESIGN "Toast"; S4 round 1)
      // (newer posts waiting is said once a session, or when asked: with busy follows it would come after every pill)
      const waiting = newerWaits && (force || firstMark);
      if (newerWaits && !waiting) return;
      if (where.length === 2) toast("Marked as seen", { description: waiting ? "On e621 and on this device. Newer posts are waiting." : "On e621 and on this device", icon: createElement(Eye) });
      else if (where.length > 0) toast(`Marked as seen ${where.join(" and ")}${waiting ? ". Newer posts are waiting." : ""}`, { icon: createElement(Eye) });
    })()
      .catch((e: unknown) => {
        failedAt.current = Date.now();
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

  // Rule 1, playing: the player went past the last new post (to an old one).
  const playedNew = useRef(false);
  useEffect(() => {
    const pid = paramId(play);
    const sub = pid !== null && siteOf(pid) === "ib" ? submissionOf(pid) : null;
    const at = pid === null ? undefined : sub === null ? posts.find((p) => p.id === pid) : posts.find((p) => p.ib?.sub === sub);
    if (!play || !at) {
      playedNew.current = false;
      return;
    }
    if (fresh(at)) {
      playedNew.current = true;
      return;
    }
    if (playedNew.current) attempt.current(false);
  }, [play, posts, fresh]);

  const lateIb = q?.late.find((l) => l.site === "ib");
  const { busy, offer, refresh: renew } = useRefresh(feed);
  const pill = !busy && (offer || fs.newer || fs.stale || ibs.newer || !!newer || !!lateIb?.ready);
  /** the list stays until the new one is in: that one starts from the marks, waits for Inkbunny, and not from the saved first page */
  const refresh = async (up = true) => {
    if (!env || ibSeen === null) return;
    following.clearNewer();
    fol.setNewer(false);
    lastCheck.current = 0;
    failedAt.current = null;
    const from: BothFollowingEnv = { ...env, e6Threshold: e6Seen, ibThreshold: ibSeen, patient: true, e6Head: null };
    await renew(
      pill,
      up,
      (r) => bothFollowing(r, from),
      () => {
        setPatient(true);
        setStart({ e6T: e6Seen, ibT: ibSeen });
      },
    );
  };
  const pull = () => {
    void following.reread();
    return refresh(false);
  };
  const change = (f: typeof filters) => {
    getPrefs().setFollowing(f);
    restartFromMarks();
    toTop(visible);
  };

  const caughtNote = ibs.marked ? "Inkbunny still shows them as unread" : fs.marked === "e621" ? "Marked as seen on e621" : fs.marked === "local" ? "Marked as seen on this device" : ibs.olderNote ? "Older posts are below." : undefined;
  // a site that has not answered yet, past the 1.5 s Both waits: its chip stands at the end of the status line
  const waiting = q?.late.find((l) => !l.ready);
  const followCount = fs.anchor?.tag_count ?? null;

  const tools = (
    <div className="tools">
      <button type="button" className="toolbar-circle tool-search" aria-label="Search" onClick={() => getNav().push({ screen: { kind: "search" }, play: null }, { from: "following" })}>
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
        <PullToRefresh enabled={visible && !sheet && !play} onRefresh={pull} />
      </Suspense>
      <div className="both-status" data-late={waiting ? "" : undefined}>
        <p className="screen-sub" aria-live="polite" data-testid="following-status">
          {busy ? (
            REFRESHING
          ) : label && unseen > 0 ? (
            <>
              <b>{label}</b> since your last visit
            </>
          ) : (
            label
          )}
        </p>
        {waiting && <LateChip site={waiting.site} />}
      </div>
      <ChipsRow filters={filters} chips={[...CHIPS]} onChange={change} />
      {q && <BothRow failures={failures} lift={() => q.lift("ib")} retry={() => {
        // e621's marker never came: read it again and start afresh; any other failed side (Inkbunny's) starts over too
        if (e6FailedAtStart && failures.some((f) => f.site === "e6")) onStartRetry();
        if (!e6FailedAtStart || failures.some((f) => f.site !== "e6")) q.retry();
      }} />}
      {pill && (
        <div className="top-pill-row">
          <button type="button" className="top-pill" onClick={() => void refresh()} data-testid="new-posts-pill">
            <ArrowUp aria-hidden /> {pillLabel(newer)}
          </button>
        </div>
      )}
      {!e6Follows && e6Failed === null && fs.status === "ready" && (
        <div className="ib-nag" data-testid="both-e6-none">
          <span>You don&rsquo;t follow anyone on e621 yet</span>
          <button type="button" className="ib-nag-go" onClick={() => getNav().push({ screen: { kind: "search" }, play: null })}>
            Find artists
          </button>
        </div>
      )}
      <FeedBody
        feed={feed}
        grid={grid}
        route={route}
        anchorKey={feed ? `following:${feed.key}` : undefined}
        // (its key names the marks it started from, which a refresh moves)
        viewKey={JSON.stringify([filters.media, filters.hideFaved, ratings])}
        empty={(stats) =>
          filtered || stats.blacklisted + stats.hidden + (stats.rated ?? 0) + (stats.snoozed ?? 0) > 0 ? (
            <StateBlock
              mood="look"
              screen
              head="No posts match"
              text={stats.snoozed ? ibNoMatch(filtered ? 1 : 0, stats) : "Your filters, ratings or blacklist hide everything new."}
              testId="following-empty"
              actions={
                filtered || stats.snoozed ? (
                  <>
                    {filtered && (
                      <button type="button" className="btn-tonal" onClick={() => change({ ...filters, media: DEFAULT_FILTERS.media, hideFaved: false })}>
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
          ) : followCount === null || followCount === 0 ? (
            <EmptyInbox />
          ) : (
            <StateBlock mood="snooze" screen head="No posts yet" text="None of the artists you follow or watch has posted since you looked." testId="following-empty" />
          )
        }
        onTag={onSiteTag}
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
          <FollowingSheets sheet={sheet} count={{ n: newCount, more }} canMark={newCount > 0 && !seen} onRefresh={() => void refresh()} onMark={() => attempt.current(true)} where={live("e6") ? (live("ib") ? "on e621 and on this device" : "on e621") : "on this device"} />
        </Suspense>
      )}
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </>
  );
}
