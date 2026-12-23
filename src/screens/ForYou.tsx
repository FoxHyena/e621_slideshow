"use client";

/**
 * For You (`/for-you`, UX §5): your favorites profile ranks the window's posts, then the list shows.
 * The ranked ids are kept for 30 minutes (with Remember on), so a reload or a return shows the same
 * order. Nothing re-ranks on its own: a changed profile (Tune, a sync) offers **Update ranking**, and
 * ⋯ › Refresh ranks again in the background, keeping the old list until you swap it in.
 */
import { ArrowUp, Eye, FlaskConical, MoreHorizontal, RotateCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loader, recSteps } from "@/components/Loader";
import { searchPosts } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { DEFAULT_FILTERS, type Filters } from "@/lib/feed/filters";
import { DEFAULT_TAG_LIMIT, olderWindow, recommendedWindow } from "@/lib/query/build";
import { QUALITY_WEIGHT } from "@/lib/recommend/rank";
import { IdListQueue } from "@/lib/recommend/restore";
import { recQueries, RecommendedQueue, SEARCH_TIERS, searchTiers } from "@/lib/recommend/stream";
import { isName, NO_OVERRIDES, type Shares } from "@/lib/recommend/weights";
import { DEFAULT_SEARCH, type SearchSettings } from "@/lib/settings";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { storage, type RankedList } from "@/lib/storage";
import { ChipsRow, FilterSheet, type ChipId } from "@/feed/Chips";
import { PullToRefresh } from "@/feed/PullToRefresh";
import { getNav, openSheetName } from "@/nav/history";
import { isLocked, setLockedY, startAtTop, whenUnlocked } from "@/nav/scroll";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { Dropdown } from "@/shell/Dropdown";
import { SheetAction } from "@/shell/Sheet";
import { getFeeds, type Feed, type FeedSpec } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { needPred, predStore, useKept, useTaste, VISIT_MS } from "@/state/pred";
import { getRec, impliedOf, inputsOf, learnedOf, reasonsOf, reasonTags, setShownMarks, setShownList, settling, staleOf, staleWords, tunedSince, weightsOf, type Reasons, type RecState } from "@/state/rec";
import { getSession } from "@/state/session";
import { DevList, DevTop, setDev, useDev } from "@/state/dev";
import { shallow, useStore } from "@/state/store";
import type { TagAction } from "@/components/TagActions";
import type { Route } from "@/nav/routes";
import { toast } from "@/shell/toast";
import { named } from "@/shell/toastLook";
import { onFeedTag } from "./actions";
import { useIbSeedsWait } from "./ibSeedsWait";
import { FeedBody, GridSet, GridToggle, NeedsSignIn, PlayFab, PostMenu, postSheet, useFeed, useShownFeed, useGrid } from "./feedParts";
import { ErrorPanel, quietEmpty, StateBlock } from "@/components/State";
import { exceptPinned, MIN_SUPPORT } from "@/lib/recommend/weights";
import { e6Id, e6Number } from "@/lib/ib/ids";

/** How long a saved ranking is shown again instead of ranking afresh (UX §3). */
export const RANKED_TTL = 30 * 60_000;
/** The most ids kept: past this, a reload would rarely get that far down. */
const RANKED_MAX = 3000;
const CHIPS: ChipId[] = ["media", "date", "score"];
/** What an unset Date chip means here (build.ts `recommendedWindow`). */
const DATE_ANY = "Last 7 days";
/** …and in Pred mode, which mixes in older ones. */
const DATE_MIXED = "New and older";
/** Pages of the weeks before the window, best-scored first (Pred mode's older posts). */
const OLDER_PAGES = 6;
const DEBOUNCE_MS = 600;

/** The ranking on show (or being made): for these filters, from these profile inputs. */
interface Choice {
  filterKey: string;
  inputs: string;
  nonce: number;
  /** a saved ranking played back by id */
  restore: RankedList | null;
  /** Pred mode's (docs/pred-mode): decided when it's made, so the switch moves nothing until Update ranking */
  pred: boolean;
  /** Pred mode's: when this visit began. Its rankings take over from one another in place, so they share a view and a reading place */
  opened?: number;
  /** `restore` is what a new visit begins with: unseen posts of an earlier ranking, while the next is made */
  begin?: boolean;
  /** the switch was on, but this is a list made without: its code or first fit wasn't there yet, now or when it was saved */
  early?: boolean;
}

/** A ranking made beside the list on show, to take its place. */
interface Rerank extends Choice {
  /** it starts once the favorites are checked (`settling`), with what the profile holds then */
  wait: boolean;
  /** Update ranking asked for it: it takes over by itself (⋯ › Refresh and a pull offer the pill) */
  auto: boolean;
}

/** The feed key of a ranking: how For You finds it in the registry again. */
const keyOf = (c: Choice): string => JSON.stringify(c.restore ? ["for-you:saved", c.filterKey, c.restore.at, ...(c.begin ? [c.opened] : [])] : ["for-you", c.filterKey, c.inputs, c.nonce]);

/** How long a ranking waits for the favorites check, and for what new ones teach once it's in, before it goes without. */
const CHECK_MS = 8_000;
const LEARN_MS = 25_000;
/** How long a ranking waits for Pred mode's code and what it kept, before it goes as if the switch were off. */
const PRED_MS = 3_000;
/** Whose pick each post is, as it is saved. */
const byTeam = (ids: number[], teams: NonNullable<SlideQueue["teams"]>): RankedList["teams"] => {
  const out: NonNullable<RankedList["teams"]> = {};
  for (const id of ids) {
    const t = teams.get(id);
    if (t) (out[t] ??= []).push(id);
  }
  return out;
};
/** …and longer for the ranking it saved: played back without it, that list has no reasons and "Not interested" can't reach it. */
const PRED_SAVED_MS = 12_000;
/** A visit in Pred mode doesn't begin with a ranking older than this: its week is over. */
const BEGIN_MS = 7 * 24 * 3600_000;
/** The rankings of other filters kept, so a chip undone brings its list back. */
const PAST_KEPT = 2;
/** Within this much of the top, a ranking asked for swaps in by itself. */
const NEAR_TOP = 80;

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

/** A card's marked tags (rec.ts `reasonTags`), one array per post, so a memoized card doesn't redraw: again only once the list's shares are known (a search that failed and went on). */
function markerFor(q: SlideQueue | undefined, reasons: (shares?: Shares) => Reasons): (post: Post) => string[] {
  let made: { shares?: Shares; by: Reasons; seen: WeakMap<Post, string[]> } | undefined;
  return (post) => {
    const shares = q?.shares;
    if (!made || made.shares !== shares) made = { shares, by: reasons(shares), seen: new WeakMap() };
    let m = made.seen.get(post);
    if (!m) made.seen.set(post, (m = reasonTags(post, made.by)));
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
  const [grid, setGrid] = useGrid();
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

  // Pred mode: null while it's off or on its way
  // (the switch itself, not the store's word for it: the Shell starts Pred mode after this screen's first render)
  const predOn = useStore(prefs.store, (p) => !!p.search.pred) && signedIn;
  const { pred: predMode, failed: predFailed } = useStore(predStore, (s) => s);
  const taste = useTaste(predMode);
  const pred = taste ? predMode : null;
  const dateAny = predOn ? DATE_MIXED : DATE_ANY;
  const compare = useStore(prefs.store, (p) => p.search.predCompare);
  const predComing = predOn && !pred && !predFailed;
  const [predLate, setPredLate] = useState(false);
  useEffect(() => {
    if (!predComing) return;
    needPred();
    const t = setTimeout(() => setPredLate(true), name && storage.loadRanked(name)?.pred ? PRED_SAVED_MS : PRED_MS);
    return () => {
      clearTimeout(t);
      setPredLate(false);
    };
  }, [predComing, name]);
  const predWait = predComing && !predLate;
  // it ranks by its own profile and fit (src/pred/taste.ts): never today's
  const mine = useMemo(() => (taste ? { ...r, profile: taste.profile, fit: taste.fit } : r), [taste?.profile, taste?.fit, r]); // eslint-disable-line react-hooks/exhaustive-deps

  const weights = useMemo(() => weightsOf(mine), [mine.profile, mine.cache, mine.overrides]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(
    () => (mine.profile ? searchTiers(weights, r.overrides, breadth, (t) => isName(mine.profile?.tags[t]?.cat), rounds, impliedOf(r)) : []),
    [weights, mine.profile, r.cache, r.overrides, breadth, rounds], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const filterKey = JSON.stringify([name, applied.media, applied.date, applied.minScore, ratings]);
  // (one that isn't kept has a new one each visit, which says nothing)
  const predEpoch = useKept(pred?.log.durable ? pred.log : null, (k) => k?.epoch ?? null);
  // (off reads as before the switch, so a ranking saved then isn't offered as stale)
  const inputs = inputsOf(r, [breadth, rounds, ...(pred ? [...(compare ? [compare === "looks" ? "compare looks" : "compare"] : []), "pred", 2, predEpoch] : [])]);
  const canRank = ready && !!name && plan.length > 0;
  const inputsRef = useRef(inputs);
  useEffect(() => {
    inputsRef.current = inputs;
  }, [inputs]);

  const [choice, setChoice] = useState<Choice | null>(null);
  const [refresh, setRefresh] = useState<Rerank | null>(null);
  /** finished rankings of the filters before these, newest first */
  const [past, setPast] = useState<Choice[]>([]);
  // Signed out: a later sign-in starts over (restored or ranked afresh, with that sign-in's key).
  if (!signedIn && (choice || refresh)) {
    setChoice(null);
    setRefresh(null);
    setPast([]);
  }
  // A return visit has last time's profile and fit at once, but ranking with them before the sync has looked for new favorites
  // would offer Update ranking a moment later. A slow e621 can't hold it for long; a first-ever read has nothing to go by.
  const wait = settling(r) || (!!pred && !pred.taste.fresh(r));
  const [late, setLate] = useState<"check" | "learn" | null>(null);
  useEffect(() => {
    if (!wait) return;
    const t = [setTimeout(() => setLate("check"), CHECK_MS), setTimeout(() => setLate("learn"), LEARN_MS)];
    return () => {
      t.forEach(clearTimeout);
      setLate(null);
    };
  }, [wait]);
  const holdFirst = wait && (!r.fit || (late !== "learn" && !(late === "check" && !r.checked)));
  // A new account or new filters: show the ranking kept for them (this visit's, else the saved one) if it's fresh, else rank now
  // (the first one once the profile has settled).
  if (canRank && !predWait && choice?.filterKey !== filterKey) {
    // eslint-disable-next-line react-hooks/purity -- read once, when the choice is made
    const recent = (at: number | null) => at !== null && Date.now() - at < RANKED_TTL;
    const finished = (c: Choice) => {
      const f = reg.peek(keyOf(c))?.queue;
      // (a saved ranking played back is whole from the start: only its posts come in as you scroll)
      return !!f && ((f instanceof RecommendedQueue ? f.complete : f.exhausted) || (!!c.restore && f.posts.length > 0)) && !f.error && recent(rankedAtOf(f));
    };
    const saved = storage.loadRanked(name);
    // Pred mode's goes on while the visit does, however old; a new visit begins with what's unseen of it, at the top, and a new ranking beside it
    const theirs = pred && saved?.pred && saved.key === filterKey ? saved : null;
    // eslint-disable-next-line react-hooks/purity -- as above
    const today = Date.now();
    // (a reload can come before a look was kept: what was ranked or opened just now is this visit's, too)
    const goesOn = !!theirs && (choice !== null || pred!.sameVisit(today) || today - Math.max(theirs.at, theirs.opened ?? 0) < VISIT_MS);
    const unseen = theirs && !goesOn && today - theirs.at < BEGIN_MS ? pred!.unseen(theirs.ids) : null;
    const begin = unseen && { ...theirs!, ids: unseen, opened: today };
    const fresh = theirs ? (goesOn ? theirs : begin) : saved && saved.key === filterKey && recent(saved.at) ? saved : null;
    const kept = past.find((c) => c.filterKey === filterKey && finished(c));
    if (kept || fresh || choice || !holdFirst) {
      const as = fresh ? !!fresh.pred && !!pred : !!pred;
      setChoice(kept ?? { filterKey, inputs: fresh ? fresh.inputs : inputs, nonce: nextNonce(), restore: fresh, pred: as, ...(as && { opened: fresh?.opened ?? today, begin: !!begin }), early: predOn && !as });
      setPast([...(choice && finished(choice) ? [choice] : []), ...past.filter((c) => c.filterKey !== filterKey)].slice(0, PAST_KEPT));
      // (begun with an earlier one, or gone on with one that's a while old: the next is made beside it)
      setRefresh(!kept && theirs && fresh && (begin || !recent(theirs.at)) ? { filterKey, inputs, nonce: nextNonce(), restore: null, pred: true, opened: fresh.opened ?? today, wait: true, auto: true } : null);
    }
  }
  // ranking again starts once the favorites are checked, with what the profile holds by then (there is a list to look at: it can wait longer)
  if (refresh?.wait && canRank && !predWait && !(wait && late !== "learn")) setRefresh({ ...refresh, inputs, wait: false, pred: !!pred });

  const make = (c: (Choice & { wait?: boolean }) | null): Feed | null => {
    if (!c || c.wait || !canRank || c.filterKey !== filterKey || !session.creds) return null;
    const creds = session.creds;
    // A restored list is what's on screen; a ranking run reads ahead of it (ENGINEERING §3 lanes).
    const fetch = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds);
    const rankFetch = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds, undefined, "page");
    const ctx = { username: name ?? undefined };
    if (c.restore) {
      const saved = c.restore;
      return reg.custom(
        keyOf(c),
        (onChange, rules) => {
          const args = [fetch, { media: applied.media, ratings, rules, ctx }, onChange, saved.at] as const;
          const list = c.pred && pred ? pred.replay(saved, { muted: new Set(r.overrides.muted), fresh: c.begin }, ...args) : new IdListQueue(saved.ids, ...args);
          list.shares = saved.shares && new Map(saved.shares);
          return list;
        },
        { keep: true },
      );
    }
    return reg.custom(
      keyOf(c),
      (onChange, rules) => {
        const s: SearchSettings = { ...DEFAULT_SEARCH, ratings, media: applied.media, date: applied.date, minScore: applied.minScore, breadth };
        const tagLimit = session.user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;
        const holder: { q?: RecommendedQueue } = {};
        const args: ConstructorParameters<typeof RecommendedQueue> = [
          recQueries(s, plan, tagLimit),
          rankFetch,
          weights,
          { media: applied.media, ratings, rules, ctx },
          new Set(r.overrides.muted),
          () => {
            const x = holder.q;
            if (x?.complete && !rankedAt.has(x)) rankedAt.set(x, Date.now());
            onChange();
          },
          learnedOf(mine),
          r.overrides.noArtists ? new Set(r.overrides.pinned) : null,
          qw,
          exceptPinned(impliedOf(r), r.overrides.pinned),
          r.profile?.ib?.map(e6Id),
        ];
        // the window all read: the weeks before it, unless Date was set by hand (then it ends as today)
        const anyAge = recommendedWindow(applied.date) !== applied.date;
        const older = !anyAge ? undefined : (i: number) => {
          const date = olderWindow(i, Date.now());
          return date && recQueries({ ...s, date }, plan, tagLimit).map((x) => ({ ...x, pages: Math.min(x.pages, OLDER_PAGES) }));
        };
        // and good ones from any time before it, mixed in
        const old = anyAge && mine.profile ? { s, tags: plan[0] ?? [], tagLimit, profile: mine.profile, overrides: r.overrides } : undefined;
        const q = c.pred && pred ? pred.rank({ pinned: new Set(r.overrides.pinned), older, old, compare }, ...args) : new RecommendedQueue(...args);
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
  // (in Pred mode, only the tags that did count most: src/lib/recommend/pred/why.ts)
  const why = (feed?.queue as SlideQueue | undefined)?.why;
  const marks = useMemo(() => {
    const by = choice?.pred ? mine : r;
    const mark = markerFor(feed?.queue, (shares) => reasonsOf(by, shares));
    return why ? (p: Post) => why(p)?.tags ?? mark(p) : mark;
  }, [feed, r.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // Post info's "For you because" names what the card marks (player/sheets.tsx)
  useEffect(() => {
    setShownMarks(marks);
    setShownList(feed?.queue ?? null);
    return () => {
      setShownMarks(null);
      setShownList(null);
    };
  }, [marks, feed]);
  useEffect(() => (next ? reg.retain(next) : undefined), [reg, next]);
  const version = useStore(feed?.version ?? reg.generation, (v) => v);
  const dev = useDev();
  useStore(next?.version ?? reg.generation, (v) => v);

  const q = feed?.queue;
  const devList = useMemo(() => (q ? { q } : null), [q, version]); // eslint-disable-line react-hooks/exhaustive-deps -- (new when the list changes)
  const done = q instanceof RecommendedQueue && q.complete;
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
  // (a Pred ranking is kept again once a post said no to has left it, or its far end was put in tonight's order)
  const moved = (q as SlideQueue | undefined)?.moved ?? 0;
  const left = choice?.pred ? (q?.posts.length ?? 0) : 0;
  // Keep a finished ranking for a reload or a return (only where the sign-in itself is kept).
  useEffect(() => {
    if (!done || !choice || !name || !getSession().store.get().remember) return;
    // made of what has been cleared since: Clear deleted it (src/pred/log.ts)
    if (choice.pred && predEpoch && !choice.inputs.includes(predEpoch)) return;
    const at = rankedAtOf(q);
    if (at === null) return;
    const { kinds, teams } = q as SlideQueue;
    const ids = q.posts.slice(0, RANKED_MAX).map((p) => e6Number(p.id));
    storage.saveRanked(name, { key: choice.filterKey, inputs: choice.inputs, ids, at, qw: q.weight, shares: [...(q.shares ?? [])], ...(choice.pred && { pred: true, opened: choice.opened, by: ids.flatMap((id) => (kinds?.has(id) ? [[id, kinds.get(id)!]] : [])), ...(teams && { teams: byTeam(ids, teams) }) }) });
  }, [done, q, choice, name, qw, left, moved, predEpoch]);
  // What a new visit began with is the one to go on with after a reload, until the next is ready.
  useEffect(() => {
    if (choice?.begin && choice.restore && name && getSession().store.get().remember) storage.saveRanked(name, choice.restore);
  }, [choice, name]);
  // …and it begins at the top, whatever place the tab or a reload had kept.
  const began = choice?.begin ? choice.opened : undefined;
  useLayoutEffect(() => {
    if (began) startAtTop(entry.key);
  }, [began]); // eslint-disable-line react-hooks/exhaustive-deps
  // For You's feeds are never evicted (a ranking is costly to redo): drop the ones left behind (new
  // filters, a swap, a dropped refresh), stopping any still fetching, so the same key would make a
  // new ranking instead of handing back a stopped one.
  const live = useRef<Set<Feed>>(new Set());
  useEffect(() => {
    const keep = new Set([feed, next, ...past.map((c) => reg.peek(keyOf(c)))].filter((f): f is Feed => !!f));
    for (const f of live.current) {
      if (keep.has(f)) continue;
      if (!f.queue.exhausted) f.queue.dispose?.();
      if (reg.peek(f.key) === f) reg.drop(f.key);
    }
    live.current = keep;
  }, [reg, feed, next, past]);

  // A saved list e621 won't replay (its first batch failed): forget it and rank afresh.
  const restoreFailed = q instanceof IdListQueue && !!q.error && q.posts.length === 0;
  useEffect(() => {
    if (!restoreFailed || !choice?.restore || !name) return;
    storage.saveRanked(name, null);
    setChoice({ ...choice, inputs: inputsRef.current, nonce: nextNonce(), restore: null, begin: false, pred: !!pred });
    if (choice.pred) setRefresh(null);
  }, [restoreFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextReady = !!next && (next.queue as RecommendedQueue).complete && !next.queue.error;
  const nextFailed = !!refresh && !!next?.queue.error;
  // a restored list holds ids only: ordered by another Taste ↔ Popular, it can't re-sort, so it's stale
  const otherWeight = !!choice?.restore && (choice.restore.qw ?? QUALITY_WEIGHT) !== qw;
  // what you changed since this list was ranked offers the pill, saying what; what only the model
  // changed (`staleOf` "quiet") is taken by the next ranking without asking (rec.ts `inputsOf`)
  // (while Pred mode is on its way nothing is known to have changed)
  const differs = choice && canRank && !predWait ? staleOf(choice.inputs, inputs) : null;
  // its code couldn't come: a Pred ranking on show isn't out of date for that
  const changed = differs && differs !== "quiet" && differs.why === "predOff" && predOn ? null : differs;
  // offered once the sync has settled: favorites join the profile before their tags are looked up and the fit
  // is learned again, so a tap mid-sync ranked without them and needed a second pill (the quiet part) after
  const stale = !!choice && canRank && ((changed !== null && changed !== "quiet" && !r.syncing) || otherWeight);
  const outdated = !!choice && canRank && (changed !== null || otherWeight);
  const saying = !nextReady && changed && changed !== "quiet" ? staleWords(changed) : otherWeight && !nextReady ? "Tune changed" : null;
  const ranking = q instanceof RecommendedQueue && !q.complete && !q.error;
  const at = q ? rankedAtOf(q) : null;

  const swap = () => {
    if (refresh) setChoice({ filterKey: refresh.filterKey, inputs: refresh.inputs, nonce: refresh.nonce, restore: null, pred: refresh.pred, opened: refresh.opened });
    setRefresh(null);
  };
  /** Both Pred mode's: the new one takes over below what you've come near, and nothing on show moves. */
  const inPlace = !!pred && !!choice?.pred && !!refresh?.pred && refresh.opened === choice.opened;
  /** Rank again beside the list on show, with any favorites given since the last sync. */
  const rerank = (auto: boolean) => {
    if (!choice) return;
    if (!auto || rec.behind()) rec.resync();
    setRefresh({ filterKey: choice.filterKey, inputs: inputsRef.current, nonce: nextNonce(), restore: null, pred: !!pred, ...(pred && { opened: (choice.pred && choice.opened) || Date.now() }), wait: true, auto });
  };
  /** Pred mode: a new visit, at the top, with what you haven't seen of this list, and the next ranking beside it (`again`). */
  const reopen = (again: boolean) => {
    if (!choice || !pred || !q) return;
    const ids = pred.unseen(pred.idsOf(q));
    const opened = Date.now();
    const next = { filterKey: choice.filterKey, inputs: inputsRef.current, nonce: nextNonce(), restore: null, pred: true, opened };
    if (again) rec.resync();
    if (!ids) setChoice(next);
    else {
      const { kinds, teams, shares } = q as SlideQueue;
      const restore: RankedList = { key: choice.filterKey, inputs: choice.inputs, ids, at: at ?? opened, qw: choice.restore ? choice.restore.qw : (q as RecommendedQueue).weight, pred: true, opened, ...(shares && { shares: [...shares] }), by: ids.flatMap((id) => (kinds?.has(id) ? [[id, kinds.get(id)!]] : [])), ...(teams && { teams: byTeam(ids, teams) }) };
      setChoice({ ...choice, nonce: nextNonce(), restore, opened, begin: true });
    }
    setRefresh(ids && again ? { ...next, wait: true, auto: true } : null);
    startAtTop(entry.key);
  };
  const update = () => {
    if (nextReady) swap();
    // the list stays until the new one is ready; with none to keep, the new one shows itself being made
    else if (q?.posts.length || rec.behind()) rerank(true);
    else if (choice) {
      setChoice({ ...choice, inputs, nonce: nextNonce(), restore: null, pred: !!pred });
      setRefresh(null);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // A ranking Update ranking asked for takes over once it's ready; if you've scrolled on since, the pill offers it instead.
  const swapNow = useRef(swap);
  useEffect(() => {
    swapNow.current = swap;
  });
  const due = nextReady && !!refresh?.auto && visible;
  const joinNow = useRef<(() => void) | null>(null);
  useEffect(() => {
    joinNow.current = inPlace && q && next ? () => pred.goOn(q, next.queue) : null;
  });
  useEffect(() => {
    if (!due) return;
    let on = true;
    void (async () => {
      while (isLocked()) await whenUnlocked();
      if (!on) return;
      if (joinNow.current) {
        joinNow.current();
        swapNow.current();
      } else if (window.scrollY <= NEAR_TOP) swapNow.current();
      else setRefresh((x) => x && { ...x, auto: false });
    })();
    return () => {
      on = false;
    };
  }, [due]);
  // Hearts given elsewhere in the app: checked on coming back, so the pill can say so. (Taking one back means reading them all
  // again: that waits for Refresh or the next visit.)
  useEffect(() => {
    if (visible && canRank && rec.behind() === "added") rec.resync();
  }, [visible, canRank, rec]);
  // Pred mode has no Update ranking: a change in Tune, or its own code and fit coming in after a first list made without them, ranks
  // again by itself. New favorites wait for the next visit: they come all the time, and every ranking asks e621 for a lot.
  const own = !!pred && !!choice?.pred;
  const tuned = own && canRank && !predWait && !r.syncing && (otherWeight || tunedSince(choice.inputs, inputs));
  // (dev mode is for the scores, and a list played back has none)
  const unscored = dev === true && own && !!choice.restore && canRank && !predWait;
  const askSelf = visible && (tuned || unscored || (!!pred && !!choice?.early && canRank && !ranking)) && (!refresh || (nextFailed && refresh.inputs !== inputs));
  const rerankNow = useRef(rerank);
  const reopenNow = useRef(reopen);
  useEffect(() => {
    rerankNow.current = rerank;
    reopenNow.current = reopen;
  });
  useEffect(() => {
    if (askSelf) rerankNow.current(true);
  }, [askSelf]);
  // Back after long enough away, the app left open: a new visit, too. Not under the player or a sheet: something there is being looked at.
  const gone = useRef(0);
  useEffect(() => {
    if (!visible || !own) return;
    const back = () => {
      const away = gone.current ? Date.now() - gone.current : 0;
      gone.current = 0;
      // (on another screen all that time, but looking at posts there: still the same visit)
      if (away >= VISIT_MS && !isLocked() && !predStore.get().pred?.sameVisit()) reopenNow.current(true);
    };
    const seen = () => {
      if (document.visibilityState === "visible") back();
      else gone.current ||= Date.now();
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      gone.current ||= Date.now();
    };
  }, [visible, own]);
  const again = !!refresh && !nextReady && !nextFailed;
  const busy = ranking || again;
  const doRefresh = async () => {
    await getNav().back();
    if (pred) reopen(true);
    else rerank(false);
  };

  // Pull to refresh (UX §5): ranks again only once the ranking is 10 minutes old; the old list
  // stays until the Update ranking pill swaps the new one in. ⋯ › Refresh always ranks again.
  const pull = () => {
    if (!choice || busy) return;
    // (Pred mode's always brings something: the next unseen ones at once, and a new ranking when this one has aged)
    if (pred) return reopen(!choice.pred || outdated || !!rec.behind() || at === null || Date.now() - at >= FRESH_MS);
    if (!outdated && !rec.behind() && at !== null && Date.now() - at < FRESH_MS) {
      const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
      toast(`Already fresh, ranked ${m} min ago`);
      return;
    }
    rerank(false);
  };
  const subtitle = !signedIn
    ? null
    : nextFailed
      ? `Couldn't ${own ? "find new posts" : "rank again"}: ${next!.queue.error}`
      : again
        ? own
          ? "Finding new posts…"
          : "Ranking again…"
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
    toast(named(`Pinned ${tag.replaceAll("_", " ")}. ${own ? "It counts from the next ranking." : "Update ranking to use it."}`, tag.replaceAll("_", " ")));
  };

  return (
    <GridSet value={setGrid}>
    <DevList value={devList}>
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
          <ChipsRow filters={draft} chips={CHIPS} onChange={change} dateAny={dateAny} />
          {!own && (nextReady ? !refresh?.auto : stale && !again) && !ranking && (
            <div className="top-pill-row">
              <button type="button" className="top-pill" onClick={update} data-testid="update-ranking">
                <ArrowUp aria-hidden /> Update ranking
                {saying && <span className="top-pill-why">· {saying}</span>}
              </button>
            </div>
          )}
          <DevTop onRank={() => rerank(true)} />
          <Body r={r} ready={ready} feed={feed} planEmpty={plan.length === 0} anyAge={!!choice?.pred && recommendedWindow(applied.date) !== applied.date} viewKey={own && choice.opened ? `for-you:pred:${choice.filterKey}:${choice.opened}` : undefined} grid={grid} route={route} onTag={onTag} marks={marks} />
          {!ranking && <PlayFab feed={feed} route={route} />}
          <FilterSheet
            sheet={sheet}
            filters={draft}
            apply={(f) => {
              change(f);
              if (openSheetName()) void getNav().back();
            }}
            dateAny={dateAny}
          />
          {sheet === "menu" && (
            // a dropdown under the tools capsule (DESIGN.md "A screen's ⋯ menu")
            <Dropdown anchor="menu" label="For You" width={260} testId="sheet-for-you-menu">
              <div className="sheet-rows" data-wells>
                <SheetAction
                  icon={Eye}
                  label="Pred mode"
                  line={predOn ? "On, in Tune" : "Off, in Tune"}
                  onClick={() => void getNav().back().then(() => getNav().push({ screen: { kind: "tune" }, play: null }, { from: "for-you" }))}
                  data-testid="for-you-pred"
                />
                {dev !== null && (
                  <SheetAction icon={FlaskConical} label="Dev mode" line={dev ? "On" : "Off"} onClick={() => void getNav().back().then(() => setDev(!dev))} data-testid="for-you-dev" />
                )}
                <SheetAction icon={RotateCw} label="Refresh" onClick={() => void doRefresh()} disabled={!choice || busy} data-testid="for-you-refresh" />
              </div>
            </Dropdown>
          )}
          {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
        </>
      )}
    </div>
    </DevList>
    </GridSet>
  );
}

function Body({
  r,
  ready,
  feed,
  planEmpty,
  anyAge,
  viewKey,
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
  /** Pred mode with no Date set: it looked for posts of any age */
  anyAge: boolean;
  /** Pred mode's visit: its rankings take over from one another in one view, with one reading place */
  viewKey?: string;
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
  if (q instanceof RecommendedQueue && !q.complete && !q.error) {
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
      viewKey={viewKey}
      anchorKey={viewKey ?? `for-you:${feed.key}`}
      empty={quietEmpty("Nothing new for you", anyAge ? "You\u2019ve seen what it found. Check back later." : "Nothing in this date window yet. A wider Date finds more.", { screen: true, testId: "for-you-empty" })}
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
