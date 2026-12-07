"use client";

/**
 * For You (`/for-you`, UX §5): your favorites profile ranks the window's posts, then the list shows.
 * The ranked ids are kept for 30 minutes (with Remember on), so a reload or a return shows the same
 * order. Nothing re-ranks on its own: a changed profile (Tune, a sync) offers **Update ranking**, and
 * ⋯ › Refresh ranks again in the background, keeping the old list until you swap it in.
 */
import { ArrowUp, MoreHorizontal, RotateCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loader, recSteps } from "@/components/Loader";
import { searchPosts } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { DEFAULT_FILTERS, type Filters } from "@/lib/feed/filters";
import { DEFAULT_TAG_LIMIT } from "@/lib/query/build";
import { QUALITY_WEIGHT } from "@/lib/recommend/rank";
import { IdListQueue } from "@/lib/recommend/restore";
import { recQueries, RecommendedQueue, SEARCH_TIERS, searchTiers } from "@/lib/recommend/stream";
import { isName, NO_OVERRIDES } from "@/lib/recommend/weights";
import { DEFAULT_SEARCH, type SearchSettings } from "@/lib/settings";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { storage, type RankedList } from "@/lib/storage";
import { ChipsRow, FilterSheet, type ChipId } from "@/feed/Chips";
import { PullToRefresh } from "@/feed/PullToRefresh";
import { getNav, openSheetName } from "@/nav/history";
import { isLocked, setLockedY } from "@/nav/scroll";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { Dropdown } from "@/shell/Dropdown";
import { SheetAction } from "@/shell/Sheet";
import { getFeeds, type Feed, type FeedSpec } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { getRec, impliedOf, inputsOf, learnedOf, lookingUp, reasonsOf, staleOf, staleWords, weightsOf, type RecState } from "@/state/rec";
import { getSession } from "@/state/session";
import { shallow, useStore } from "@/state/store";
import type { TagAction } from "@/components/TagActions";
import type { Route } from "@/nav/routes";
import { toast } from "@/shell/toast";
import { named } from "@/shell/toastLook";
import { onFeedTag } from "./actions";
import { useIbSeedsWait } from "./ibSeedsWait";
import { FeedBody, GridSet, GridToggle, NeedsSignIn, PlayFab, PostMenu, postSheet, useFeed, useShownFeed } from "./feedParts";
import { ErrorPanel, quietEmpty, StateBlock } from "@/components/State";
import { exceptPinned, MIN_SUPPORT, pickedFor, type Implied } from "@/lib/recommend/weights";
import { e6Id, e6Number } from "@/lib/ib/ids";

/** How long a saved ranking is shown again instead of ranking afresh (UX §3). */
export const RANKED_TTL = 30 * 60_000;
/** The most ids kept: past this, a reload would rarely get that far down. */
const RANKED_MAX = 3000;
const CHIPS: ChipId[] = ["media", "date", "score"];
/** What an unset Date chip means here (build.ts `recommendedWindow`). */
const DATE_ANY = "Last 7 days";
const DEBOUNCE_MS = 600;

/** The ranking on show (or being made): for these filters, from these profile inputs. */
interface Choice {
  filterKey: string;
  inputs: string;
  nonce: number;
  /** a saved ranking played back by id */
  restore: RankedList | null;
}

/** Every ranking gets its own feed key, so a new one never picks up an old one from the registry. */
let nonces = 0;
const nextNonce = () => ++nonces;

/** When each ranking finished, for "Ranked 3 min ago". */
/** Pull to refresh ranks again only after this long (UX §5). */
const FRESH_MS = 10 * 60_000;
const rankedAt = new WeakMap<SlideQueue, number>();
export const rankedAtOf = (q: SlideQueue): number | null =>
  q instanceof IdListQueue ? q.savedAt : (rankedAt.get(q) ?? null);

const POPULAR: FeedSpec = { kind: "search", tags: "order:rank", filters: DEFAULT_FILTERS };

/**
 * A card's marked tags, one array per post while `weights` holds, so a memoized card doesn't redraw.
 * `weights` are the ones that ranked the list: the learned ones when fit, else tag match with `implied`.
 */
function markerFor(weights: ReadonlyMap<string, number>, implied?: Implied): (post: Post) => string[] {
  const seen = new WeakMap<Post, string[]>();
  return (post) => {
    let m = seen.get(post);
    if (!m) seen.set(post, (m = pickedFor(post, weights, 2, implied)));
    return m;
  };
}

function minutesAgo(at: number, now: number): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return "Ranked just now";
  if (m < 60) return `Ranked ${m} min ago`;
  const h = Math.floor(m / 60);
  return `Ranked ${h} hour${h === 1 ? "" : "s"} ago`;
}

/** Re-render every minute while shown, for the "Ranked N min ago" line. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now()); // eslint-disable-line react-hooks/set-state-in-effect -- catch up on becoming visible
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

export function ForYouScreen() {
  const { entry, visible, sheet, play } = useScreen();
  const session = useStore(getSession().store, (s) => s);
  const rec = getRec();
  // Everything but the sync's progress, which ticks many times a second (only the loader reads it).
  const r = useStore(rec.store, (s) => ({ ...s, step: null }), shallow);
  const prefs = getPrefs();
  const applied = useStore(prefs.store, (p) => p.forYou);
  const ratings = useStore(prefs.store, (p) => p.search.ratings);
  const breadth = useStore(prefs.store, (p) => p.search.breadth);
  // Tune's "Search further": the next tags' rounds when the top ones run out (off: the top tags only)
  const rounds = useStore(prefs.store, (p) => (p.search.moreTags ? SEARCH_TIERS : 1));
  // Tune's Taste ↔ Popular: re-sorts a finished ranking in place (no new searches)
  const qw = useStore(prefs.store, (p) => p.search.qualityWeight ?? QUALITY_WEIGHT);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const [grid, setGrid] = useState(false);
  const now = useMinute(visible);

  // Chips show a change at once; the feed follows 600 ms after the last one (UX §5).
  const [draft, setDraft] = useState<Filters>(applied);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = useRef(visible);
  useEffect(() => {
    shown.current = visible;
  }, [visible]);
  const pending = useRef<Filters | null>(null);
  // Hiding (another tab, Tune) runs this cleanup: apply a change still waiting out its pause.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current) prefs.setForYou(pending.current);
      pending.current = null;
    },
    [prefs],
  );
  const change = (f: Filters) => {
    setDraft(f);
    pending.current = f;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      prefs.setForYou(f);
      // The new list starts at the top; only For You's own page, and under a sheet, where it'll land.
      if (!shown.current) return;
      if (isLocked()) setLockedY(0);
      else window.scrollTo(0, 0);
    }, DEBOUNCE_MS);
  };

  const signedIn = !!session.creds && !!session.user && !session.link;
  const name = signedIn ? session.user!.name : null;
  // Inkbunny on and signed in: the favorites it matched on e621 join the profile before the first ranking (S3b)
  const ibWait = useIbSeedsWait();
  const ready = session.ready && r.loaded && r.name === name && !ibWait;

  const weights = useMemo(() => weightsOf(r), [r.profile, r.cache, r.overrides]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(
    () => (r.profile ? searchTiers(weights, r.overrides, breadth, (t) => isName(r.profile?.tags[t]?.cat), rounds, impliedOf(r)) : []),
    [weights, r.profile, r.cache, r.overrides, breadth, rounds], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const filterKey = JSON.stringify([name, applied.media, applied.date, applied.minScore, ratings]);
  // (off reads as before the switch, so a ranking saved then isn't offered as stale)
  const inputs = inputsOf(r, [breadth, rounds]);
  const canRank = ready && !!name && plan.length > 0;
  const inputsRef = useRef(inputs);
  useEffect(() => {
    inputsRef.current = inputs;
  }, [inputs]);

  const [choice, setChoice] = useState<Choice | null>(null);
  const [refresh, setRefresh] = useState<Choice | null>(null);
  // Signed out: a later sign-in starts over (restored or ranked afresh, with that sign-in's key).
  if (!signedIn && (choice || refresh)) {
    setChoice(null);
    setRefresh(null);
  }
  // The first ranking waits for a first-ever sync to finish learning, so it isn't stale at once, and for any
  // favorites a sync just merged to have their tags looked up, so they count in it (rec.ts `lookingUp`).
  const firstWait = choice === null && r.syncing && (!r.fit || lookingUp(r) > 0);
  // A new account or new filters: show the saved ranking for them if it's fresh, else rank now.
  if (canRank && !firstWait && choice?.filterKey !== filterKey) {
    const saved = storage.loadRanked(name);
    // eslint-disable-next-line react-hooks/purity -- read once, when the choice is made
    const fresh = saved && saved.key === filterKey && Date.now() - saved.at < RANKED_TTL ? saved : null;
    setChoice({ filterKey, inputs: fresh ? fresh.inputs : inputs, nonce: nextNonce(), restore: fresh });
    setRefresh(null);
  }

  const make = (c: Choice | null): Feed | null => {
    if (!c || !canRank || c.filterKey !== filterKey || !session.creds) return null;
    const creds = session.creds;
    // A restored list is what's on screen; a ranking run reads ahead of it (ENGINEERING §3 lanes).
    const fetch = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds);
    const rankFetch = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds, undefined, "page");
    const ctx = { username: name ?? undefined };
    if (c.restore) {
      const saved = c.restore;
      return reg.custom(
        JSON.stringify(["for-you:saved", c.filterKey, saved.at]),
        (onChange, rules) => new IdListQueue(saved.ids, fetch, { media: applied.media, rules, ctx }, onChange, saved.at),
        { keep: true },
      );
    }
    return reg.custom(
      JSON.stringify(["for-you", c.filterKey, c.inputs, c.nonce]),
      (onChange, rules) => {
        const s: SearchSettings = { ...DEFAULT_SEARCH, ratings, media: applied.media, date: applied.date, minScore: applied.minScore, breadth };
        const tagLimit = session.user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;
        const holder: { q?: RecommendedQueue } = {};
        const q = new RecommendedQueue(
          recQueries(s, plan, tagLimit),
          rankFetch,
          weights,
          { media: applied.media, rules, ctx },
          new Set(r.overrides.muted),
          () => {
            const x = holder.q;
            if (x?.exhausted && !rankedAt.has(x)) rankedAt.set(x, Date.now());
            onChange();
          },
          learnedOf(r),
          r.overrides.noArtists ? new Set(r.overrides.pinned) : null,
          qw,
          exceptPinned(impliedOf(r), r.overrides.pinned),
          r.profile?.ib?.map(e6Id),
        );
        holder.q = q;
        return q;
      },
      { keep: true },
    );
  };
  // The registry hands back the same feed for the same key, so these are safe to re-run.
  const feed = useMemo(() => make(choice), [choice, canRank, filterKey, generation]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = useMemo(() => make(refresh), [refresh, canRank, filterKey, generation]); // eslint-disable-line react-hooks/exhaustive-deps
  useShownFeed(feed);
  // The tags For You picked each post for (DESIGN.md "Tag", a marked tag): one array per post. Named by
  // the profile as it was when this list was made, so a fit or a sync that lands later doesn't change
  // the marks under you (the list, too, keeps its order until Update ranking); weights.ts `reasonWeights`.
  const marks = useMemo(() => {
    const { weights: w, implied } = reasonsOf(r);
    return markerFor(w, implied);
  }, [feed, r.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => (next ? reg.retain(next) : undefined), [reg, next]);
  useStore(feed?.version ?? reg.generation, (v) => v);
  useStore(next?.version ?? reg.generation, (v) => v);

  const q = feed?.queue;
  const done = q instanceof RecommendedQueue && q.exhausted && !q.error;
  // Taste ↔ Popular moved: a ranking still searching takes the new weight for its order; a finished
  // one re-sorts and starts at the top, like a new ranking. Tune is pushed over For You (hidden: no
  // effects), so this runs when For You is shown again, after the shell has put its place back.
  const toTop = useRef(false);
  useEffect(() => {
    if (next?.queue instanceof RecommendedQueue) next.queue.reweigh(qw);
    if (q instanceof RecommendedQueue && q.reweigh(qw) && shown.current) toTop.current = true;
  }, [q, next, qw]);
  // The top once the re-sorted list is committed: FeedView's own layout effect (a child's, so first)
  // keeps the card that was in view in place, which would pull the page back down.
  useLayoutEffect(() => {
    if (!toTop.current) return;
    toTop.current = false;
    if (isLocked()) setLockedY(0);
    else window.scrollTo(0, 0);
  });
  // Keep a finished ranking for a reload or a return (only where the sign-in itself is kept).
  useEffect(() => {
    if (!done || !choice || !name || !getSession().store.get().remember) return;
    const at = rankedAtOf(q);
    if (at === null) return;
    storage.saveRanked(name, { key: choice.filterKey, inputs: choice.inputs, ids: q.posts.slice(0, RANKED_MAX).map((p) => e6Number(p.id)), at, qw: q.weight });
  }, [done, q, choice, name, qw]);
  // For You's feeds are never evicted (a ranking is costly to redo): drop the ones left behind (new
  // filters, a swap, a dropped refresh), stopping any still fetching, so the same key would make a
  // new ranking instead of handing back a stopped one.
  const live = useRef<Set<Feed>>(new Set());
  useEffect(() => {
    const keep = new Set([feed, next].filter((f): f is Feed => f !== null));
    for (const f of live.current) {
      if (keep.has(f)) continue;
      if (!f.queue.exhausted) f.queue.dispose?.();
      if (reg.peek(f.key) === f) reg.drop(f.key);
    }
    live.current = keep;
  }, [reg, feed, next]);

  // A saved list e621 won't replay (its first batch failed): forget it and rank afresh.
  const restoreFailed = q instanceof IdListQueue && !!q.error && q.posts.length === 0;
  useEffect(() => {
    if (!restoreFailed || !choice?.restore || !name) return;
    storage.saveRanked(name, null);
    setChoice({ ...choice, inputs: inputsRef.current, nonce: nextNonce(), restore: null });
  }, [restoreFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextReady = !!next && next.queue.exhausted && !next.queue.error;
  const nextFailed = !!refresh && !!next?.queue.error;
  // a restored list holds ids only: ordered by another Taste ↔ Popular, it can't re-sort, so it's stale
  const otherWeight = !!choice?.restore && (choice.restore.qw ?? QUALITY_WEIGHT) !== qw;
  // what you changed since this list was ranked offers the pill, saying what; what only the model
  // changed (`staleOf` "quiet") is taken by the next ranking without asking (rec.ts `inputsOf`)
  const changed = choice && canRank ? staleOf(choice.inputs, inputs) : null;
  // offered once the sync has settled: favorites join the profile before their tags are looked up and the fit
  // is learned again, so a tap mid-sync ranked without them and needed a second pill (the quiet part) after
  const stale = !!choice && canRank && ((changed !== null && changed !== "quiet" && !r.syncing) || otherWeight);
  const outdated = !!choice && canRank && (changed !== null || otherWeight);
  const why = !nextReady && changed && changed !== "quiet" ? staleWords(changed) : otherWeight && !nextReady ? "Tune changed" : null;
  const ranking = q instanceof RecommendedQueue && !q.exhausted && !q.error;
  const at = q ? rankedAtOf(q) : null;

  const update = () => {
    if (refresh && nextReady) setChoice(refresh);
    else if (choice) setChoice({ ...choice, inputs, nonce: nextNonce(), restore: null });
    setRefresh(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const busy = ranking || (!!refresh && !nextReady && !nextFailed);
  const doRefresh = async () => {
    await getNav().back();
    if (choice) setRefresh({ ...choice, inputs: inputsRef.current, nonce: nextNonce(), restore: null });
  };

  // Pull to refresh (UX §5): ranks again only once the ranking is 10 minutes old; the old list
  // stays until the Update ranking pill swaps the new one in. ⋯ › Refresh always ranks again.
  const pull = () => {
    if (!choice || busy) return;
    if (!outdated && at !== null && Date.now() - at < FRESH_MS) {
      const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
      toast(`Already fresh, ranked ${m} min ago`);
      return;
    }
    setRefresh({ ...choice, inputs: inputsRef.current, nonce: nextNonce(), restore: null });
  };
  const subtitle = !signedIn
    ? null
    : nextFailed
      ? `Couldn't rank again: ${next!.queue.error}`
      : refresh && !nextReady
        ? "Ranking again…"
        : ranking
        ? "Ranking…"
        : at !== null
          ? minutesAgo(at, now)
          : null;
  const route = entry.route;
  // Holding a tag here offers Pin (UX §5 "Hold a tag").
  const onTag = (tag: string, action: TagAction) => {
    if (action !== "pin") return onFeedTag(tag, action);
    if (rec.store.get().overrides.pinned.includes(tag)) return void toast(named(`${tag.replaceAll("_", " ")} is already pinned`, tag.replaceAll("_", " ")));
    rec.togglePin(tag);
    toast(named(`Pinned ${tag.replaceAll("_", " ")}. Update ranking to use it.`, tag.replaceAll("_", " ")));
  };

  return (
    <GridSet value={setGrid}>
    <div className="screen-frame" data-grid={grid || undefined}>
      {signedIn && <PullToRefresh enabled={visible && !sheet && !play} onRefresh={pull} />}
      <TitleRow title="For You">
        <div className="tools">
          {signedIn && (
            <button
              type="button"
              className="toolbar-circle"
              aria-label="Tune For You"
              onClick={() => getNav().push({ screen: { kind: "tune" }, play: null }, { from: "for-you" })}
              data-testid="open-tune"
            >
              <SlidersHorizontal aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="toolbar-circle tool-search"
            aria-label="Search"
            onClick={() => getNav().push({ screen: { kind: "search" }, play: null }, { from: "for-you" })}
          >
            <Search aria-hidden />
          </button>
          <GridToggle grid={grid} setGrid={setGrid} />
          {signedIn && (
            <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" data-menu="menu" onClick={() => getNav().openSheet("menu")} data-testid="for-you-more">
              <MoreHorizontal aria-hidden />
            </button>
          )}
        </div>
      </TitleRow>
      {subtitle && (
        <p className="screen-sub" aria-live="polite" data-testid="for-you-status">
          {subtitle}
        </p>
      )}
      {!session.ready ? (
        <div className="feed-list" data-testid="feed-waiting" />
      ) : !signedIn ? (
        <SignedOut grid={grid} />
      ) : (
        <>
          <ChipsRow filters={draft} chips={CHIPS} onChange={change} dateAny={DATE_ANY} />
          {(stale || nextReady) && !ranking && (
            <div className="top-pill-row">
              <button type="button" className="top-pill" onClick={update} data-testid="update-ranking">
                <ArrowUp aria-hidden /> Update ranking
                {why && <span className="top-pill-why">· {why}</span>}
              </button>
            </div>
          )}
          <Body r={r} ready={ready} feed={feed} planEmpty={plan.length === 0} grid={grid} route={route} onTag={onTag} marks={marks} />
          {!ranking && <PlayFab feed={feed} route={route} />}
          <FilterSheet
            sheet={sheet}
            filters={draft}
            apply={(f) => {
              change(f);
              if (openSheetName()) void getNav().back();
            }}
            dateAny={DATE_ANY}
          />
          {sheet === "menu" && (
            // a dropdown under the tools capsule (DESIGN.md "A screen's ⋯ menu")
            <Dropdown anchor="menu" label="For You" width={260} testId="sheet-for-you-menu">
              <div className="sheet-rows" data-wells>
                <SheetAction icon={RotateCw} label="Refresh" onClick={() => void doRefresh()} disabled={!choice || busy} data-testid="for-you-refresh" />
              </div>
            </Dropdown>
          )}
          {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
        </>
      )}
    </div>
    </GridSet>
  );
}

function Body({
  r,
  ready,
  feed,
  planEmpty,
  grid,
  route,
  onTag,
  marks,
}: {
  marks: (post: Post) => string[];
  r: RecState;
  ready: boolean;
  feed: Feed | null;
  planEmpty: boolean;
  grid: boolean;
  route: Route;
  onTag: (tag: string, action: TagAction) => void;
}) {
  if (!ready) return <div className="feed-list" data-testid="feed-waiting" />;
  // Reading the favorites (the first time, or a first sync that's still learning).
  if (!feed && r.syncing) {
    return (
      <div className="feed-loader">
        <SyncLoader />
      </div>
    );
  }
  if (!feed && planEmpty) {
    if (r.error && !r.profile) {
      return (
        <ErrorPanel error={r.error} onRetry={() => getRec().rebuild()} testId="for-you-error" />
      );
    }
    const allMuted = r.profile && r.overrides.muted.length > 0 && weightsOf({ ...r, overrides: NO_OVERRIDES }).size > 0;
    if (allMuted) {
      return (
        <StateBlock
          mood="look"
          screen
          head="Every tag is muted"
          text="Unmute a few in Tune to get posts here."
          testId="for-you-all-muted"
          actions={
            <button type="button" className="btn-tonal" onClick={() => getNav().push({ screen: { kind: "tune" }, play: null }, { from: "for-you" })}>
              <SlidersHorizontal aria-hidden className="state-icon" /> Tune
            </button>
          }
        />
      );
    }
    return (
      <StateBlock
        mood="look"
        screen
        head="For You needs a little more"
        text={`A tag needs ${MIN_SUPPORT} favorites. Favorite a few more posts and it starts picking.`}
        testId="for-you-too-few"
        actions={
          <button type="button" className="btn-tonal" onClick={() => getNav().push({ screen: { kind: "search" }, play: null })}>
            <Search aria-hidden className="state-icon" /> Search
          </button>
        }
      />
    );
  }
  if (!feed) return <div className="feed-list" data-testid="feed-waiting" />;
  const q = feed.queue;
  if (q instanceof RecommendedQueue && !q.exhausted && !q.error) {
    const p = q.progress;
    return (
      <div className="feed-loader">
        <Loader
          step={{ phase: "search", done: p.done, total: p.max, bound: true, startedAt: p.startedAt, at: p.at }}
          label="Finding posts for you"
          detail={p.done > 0 ? `${p.found.toLocaleString()} matches so far` : "Starting the search"}
          steps={recSteps("search", { favorites: r.profile?.favIds.length, learned: !!learnedOf(r) })}
          delayMs={0}
          testId="search-progress"
        />
      </div>
    );
  }
  return (
    <FeedBody
      feed={feed}
      grid={grid}
      route={route}
      anchorKey={`for-you:${feed.key}`}
      empty={quietEmpty("Nothing new for you", "Nothing in this date window yet. A wider Date finds more.", { screen: true, testId: "for-you-empty" })}
      onTag={onTag}
      recommended
      follow
      marks={marks}
    />
  );
}

/** Signed out (or on someone's share link): what For You is, and what's popular meanwhile. */
function SignedOut({ grid }: { grid: boolean }) {
  const { entry, sheet } = useScreen();
  const feed = useFeed(POPULAR, null);
  const block = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={block} data-testid="for-you-signed-out">
        <NeedsSignIn head="For You learns from your favorites" text="Sign in and it picks posts from the tags and artists you favorite most." />
      </div>
      <h2 className="section-title">Popular today</h2>
      <FeedBody
        feed={feed}
        grid={grid}
        route={entry.route}
        anchorKey={feed ? `for-you:${feed.key}` : undefined}
        empty={quietEmpty("Nothing popular right now", "Popular fills up through the day. Check back soon.", { testId: "popular-empty" })}
        onTag={onFeedTag}
        follow
      />
      <PlayFab feed={feed} route={entry.route} gate={block} />
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </>
  );
}

/** The favorites read's progress: the only part of For You that follows each sync tick. */
function SyncLoader() {
  const step = useStore(getRec().store, (s) => s.step);
  return <Loader step={step ?? { phase: "favorites" }} steps={recSteps(step?.phase ?? "favorites")} delayMs={0} testId="rec-sync-progress" />;
}
