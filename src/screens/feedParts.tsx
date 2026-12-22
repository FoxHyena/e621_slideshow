"use client";

/**
 * What every feed screen shares (Following, For You, Results, Favorites, an artist): the feed body,
 * the toolbar and grid toggle, Play with its step-aside and gate, the post menu, needs sign-in. Kept
 * apart from Results, Favorites and the artist page (FeedScreens.tsx), so those stay out of the first
 * load while Following, which uses these, is in it.
 */
import { postParam } from "@/nav/routes";
import { ChevronLeft, LayoutGrid, Play, Rows3 } from "lucide-react";
import { createContext, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { Post } from "@/lib/e621/types";
import { OfflineBanner, QuietButton, StateBlock } from "@/components/State";
import { type SearchSettings } from "@/lib/settings";
import { FeedView, type FeedViewProps } from "@/feed/FeedView";
import { getNav } from "@/nav/history";
import type { Route } from "@/nav/routes";
import { useScreen } from "@/shell/context";
import { getFeeds, type Feed, type FeedSpec, type Registry } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { openSignIn } from "./actions";
import { openPaused } from "@/player/intent";
import { isLocked, scrollY } from "@/nav/scroll";
import { toast } from "@/shell/toast";
import { couldNotRefresh } from "@/lib/feed/format";
import { PostMenuSheet } from "@/shell/lazy";
import { idFrom, type PostId } from "@/lib/ib/ids";

export const ALL_RATINGS = { s: true, q: true, e: true };

/** Tie a feed to this screen: the player over it finds it, and it's kept while on screen. */
export function useShownFeed(feed: Feed | null): void {
  const { entry, visible } = useScreen();
  const reg = getFeeds();
  if (feed) reg.bind(entry.key, feed);
  useEffect(() => (feed && visible ? reg.retain(feed) : undefined), [reg, feed, visible]);
}

/** The live feed for this screen, or null while a saved sign-in is still being checked. */
export function useFeed(spec: FeedSpec | null, ratingsOverride: SearchSettings["ratings"] | null): Feed | null {
  const session = useStore(getSession().store, (s) => s);
  const savedRatings = useStore(getPrefs().store, (p) => p.search.ratings);
  const reg = getFeeds();
  const generation = useStore(reg.generation, (g) => g);
  const ratings = ratingsOverride ?? savedRatings;
  const feed = useMemo(
    () => (session.ready && spec ? reg.get(spec, { ratings, creds: session.creds, user: session.user }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `generation` re-asks after the registry dropped feeds
    [reg, spec, ratings, session.ready, session.creds, session.user, generation],
  );
  useShownFeed(feed);
  return feed;
}

/** Smooth-scroll to the top (instant with reduced motion). */
export function scrollUp(): Promise<void> {
  if (isLocked() || window.scrollY <= 0) return Promise.resolve();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  const started = performance.now();
  return new Promise((then) => {
    const wait = () => {
      if (window.scrollY <= 1 || performance.now() - started > 900) then();
      else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  });
}

/** What Following says while its list is read again. */
export const REFRESHING = "Refreshing\u2026";

/**
 * Following's refresh, on each site: the list on show stays until the new one is in, and for good if it can't be read (a toast says
 * why). `offer` says the new-posts pill should stand again after such a failure (it was up when this began).
 */
export function useRefresh(feed: Feed | null) {
  const [at, setAt] = useState<{ feed: Feed; busy: boolean; offer: boolean } | null>(null);
  const on = useRef(false);
  const mine = at && at.feed === feed ? at : null;
  const refresh = async (offered: boolean, up: boolean, build?: (reg: Registry) => Feed, swapped?: () => void) => {
    if (!feed || on.current) return;
    on.current = true;
    setAt({ feed, busy: true, offer: offered });
    if (up) await scrollUp();
    const r = await getFeeds().renew(feed, { build, swapped });
    on.current = false;
    setAt({ feed, busy: false, offer: offered && !r.ok });
    if (r.error) toast.error(couldNotRefresh(r.error));
  };
  return { busy: !!mine?.busy, offer: !!mine?.offer, refresh };
}

/** A pushed screen's header row: back, an optional middle (Results' search), the tools capsule. */
export function Toolbar({ children, middle }: { children?: ReactNode; middle?: ReactNode }) {
  return (
    <div className="head-row">
      <button type="button" className="toolbar-circle" aria-label="Back" onClick={() => void getNav().back()}>
        <ChevronLeft aria-hidden />
      </button>
      <div className="grow">{middle}</div>
      {children && <div className="tools">{children}</div>}
    </div>
  );
}

/** The screen's grid switch, so a tile tap can turn the grid back into the feed at that post. */
export const GridSet = createContext<((grid: boolean) => void) | null>(null);

/** Grid or feed, this visit: what each entry shows, and the last pick on each kind of screen. */
const grids = new Map<string, boolean>();
/** A screen's grid switch. A filter change or a new search makes a new screen: it starts as the last one of its kind was. */
export function useGrid(): [boolean, (grid: boolean) => void] {
  const { key, route } = useScreen().entry;
  const kind = "tab" in route.screen ? route.screen.tab : route.screen.kind;
  const [grid, setGrid] = useState(() => grids.get(key) ?? grids.get(kind) ?? false);
  return [
    grid,
    (g) => {
      grids.set(key, g).set(kind, g);
      setGrid(g);
    },
  ];
}

export function GridToggle({ grid, setGrid }: { grid: boolean; setGrid: (g: boolean) => void }) {
  return (
    <button
      type="button"
      className="toolbar-circle"
      aria-label={grid ? "Show as feed" : "Show as grid"}
      onClick={() => setGrid(!grid)}
      data-testid="grid-toggle"
    >
      {grid ? <Rows3 aria-hidden /> : <LayoutGrid aria-hidden />}
    </button>
  );
}

/**
 * Play steps aside while you scroll down (200 ms fade and a 24 drop) and comes back when you scroll
 * up or rest for a second. Written straight to the button, so scrolling never re-renders it. The
 * comic page's Play steps aside the same way (src/screens/ComicPage.tsx).
 */
export function useStepAside() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let last = scrollY();
    let rest: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const y = scrollY();
      const el = ref.current;
      // out of sight is out of the tab order too
      const away = y > last && y > 8;
      if (el) {
        el.toggleAttribute("data-away", away);
        el.inert = away || el.hasAttribute("data-gated");
      }
      last = y;
      clearTimeout(rest);
      rest = setTimeout(() => {
        ref.current?.removeAttribute("data-away");
        if (ref.current) ref.current.inert = ref.current.hasAttribute("data-gated");
      }, 1000);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(rest);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return ref;
}

/** For You, Favorites (and Artists) signed out: Goo waves, gold Sign in, quiet Search instead. */
export function NeedsSignIn({ head, text }: { head: string; text: string }) {
  return (
    <StateBlock
      mood="wave"
      screen
      head={head}
      text={text}
      testId="needs-sign-in"
      actions={
        <>
          <button type="button" className="btn-gold" onClick={openSignIn}>
            Sign in
          </button>
          <QuietButton onClick={() => getNav().push({ screen: { kind: "search" }, play: null })}>Search instead</QuietButton>
        </>
      }
    />
  );
}

/** True while `gate` (the landing card) is on screen: Play waits until it has scrolled away. */
function useGated(gate: RefObject<HTMLElement | null> | undefined): boolean {
  const [on, setOn] = useState(!!gate);
  useEffect(() => {
    if (!gate) return;
    const el = gate.current;
    if (!el || typeof IntersectionObserver !== "function") {
      // nothing to watch: never keep Play hidden
      const t = setTimeout(() => setOn(false));
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [gate]);
  return on;
}

/** Once the scroll rests: the list notes where the reader is a frame after it moves. */
const onScrolled = (fn: () => void) => {
  let t: ReturnType<typeof setTimeout> | undefined;
  const on = () => {
    clearTimeout(t);
    t = setTimeout(fn, 100);
  };
  window.addEventListener("scroll", on, { passive: true });
  return () => {
    clearTimeout(t);
    window.removeEventListener("scroll", on);
  };
};

export function PlayFab({ feed, route, count = 0, gate }: { feed: Feed | null; route: Route; count?: number; gate?: RefObject<HTMLElement | null> }) {
  useStore(feed?.version ?? getFeeds().generation, (v) => v);
  const ref = useStepAside();
  const gated = useGated(gate);
  const first = feed?.queue.posts[0];
  const down = useSyncExternalStore(onScrolled, () => !!feed?.here, () => false);
  // inert is written here and by step-aside, never by React: a lifted gate must not clear the inert
  // that keeps a stepped-aside (invisible) Play out of reach
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.inert = gated || el.hasAttribute("data-away");
  }, [gated, first, ref]);
  if (!first) return null;
  return (
    <button
      ref={ref}
      type="button"
      className="play-fab"
      data-gated={gated || undefined}
      aria-label={count > 0 && !down ? `Play ${count} new posts` : "Play from here"}
      onClick={() => {
        openPaused(false);
        // from the card in the middle once scrolled (UX.md, Player)
        getNav().push({ screen: route.screen, play: postParam(feed.here?.mid ?? first.id) });
      }}
      data-testid="play-fab"
    >
      <Play aria-hidden />
      {count > 0 && (
        <span className="play-fab-count" aria-hidden data-testid="play-count">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

/** A post's ⋯ sheet; its code loads with the filter sheets' chunk, after the first load (src/feed/PostMenu.tsx). */
export function PostMenu(props: { feed: Feed | null; id: PostId; post?: Post; page?: boolean }) {
  return (
    <Suspense fallback={null}>
      <PostMenuSheet {...props} />
    </Suspense>
  );
}

export function FeedBody({
  feed,
  grid,
  route,
  empty,
  onTag,
  anchorKey,
  viewKey,
  recommended,
  ...following
}: {
  feed: Feed | null;
  grid: boolean;
  route: Route;
  empty: FeedViewProps["empty"];
  onTag: FeedViewProps["onTag"];
  /** where the reading place is kept; tab roots name the tab, since their entry changes per visit */
  anchorKey?: string;
  /** when a refresh can change the feed's key: what names the same list across it, so the view (and the reader's place) carries over */
  viewKey?: string;
  recommended?: boolean;
} & Pick<FeedViewProps, "rowsFor" | "siteOut" | "suggest" | "fresh" | "caughtNote" | "caughtTitle" | "onExpand" | "onView" | "follow" | "marks">) {
  const { entry } = useScreen();
  const setGrid = useContext(GridSet);
  if (!feed) return <div className="feed-list" data-testid="feed-waiting" />;
  return (
    <>
      <OfflineBanner />
      <FeedView
      key={viewKey ?? feed.key}
      feed={feed}
      grid={grid}
      anchorKey={anchorKey ?? `${entry.key}:${feed.key}`}
      recommended={recommended}
      {...following}
      entryKey={entry.key}
      empty={empty}
      onOpen={(p: Post) => {
        // A picture opens on its own (DESIGN.md "A post on its own"); the viewer hands a video tile to the player.
        getNav().push({ screen: route.screen, play: null, view: postParam(p.id) });
      }}
      onMenu={(p: Post, tile?: boolean) => getNav().openSheet(`${tile ? "tile" : "post"}:${p.id}`)}
      onList={setGrid ? () => setGrid(false) : undefined}
      onTag={onTag}
    />
    </>
  );
}

/** The post a ⋯ sheet is for: a card's (`post:<id>`) or a grid tile's (`tile:<id>`); an Inkbunny id is negative. */
export function postSheet(sheet: string | null): PostId | null {
  const m = sheet?.match(/^(?:post|tile):(-?\d+)$/);
  return m ? idFrom(Number(m[1])) : null;
}

