"use client";

/**
 * The one persistent client shell (ENGINEERING.md §1). It renders the tab roots and the
 * pushed screens of the current history stack, each inside <Activity> so a hidden screen
 * keeps its state, and owns the tab bar, focus, scroll offsets and push/back motion.
 */
import { Activity, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { boot } from "@/nav/boot";
import type { EdgeHost } from "@/nav/edgeSwipe";
import { installViewportFix } from "@/nav/viewport";
import { focusScreen, restoreFocus, trackOpeners } from "@/nav/focus";
import { baseIndex, getNav, isOverlay, type Entry, type NavState } from "@/nav/history";
import { lockScroll, offsetOf, restoreOffset, saveOffset, unlockScroll } from "@/nav/scroll";
import { runTransition, type NavDirection } from "@/nav/transition";
import { activeTab, isBothResults, isIbResults, parentOf, screenKey, tabRoot, TABS, type Tab } from "@/nav/routes";
import { FollowingScreen } from "@/screens/Following";
import { migrate } from "@/state/migrate";
import { getSession } from "@/state/session";
import { switchFace, THEME_COLOR, themeFor } from "@/nav/theme";
import { ibLinkOut } from "@/nav/postLinks";
import { IB_WORKER } from "@/lib/ib/worker";
import { useSwitch } from "@/state/site";
import { e6ParamsOfBoth } from "@/lib/query/mixed";
import { onToastWanted, toast } from "./toast";
import { watchPresses } from "./opener";
import { ScreenContext } from "./context";
import { TabBar, useRail } from "./TabBar";
import { BackToTop } from "./BackToTop";
import { ArtistScreen, ArtistsScreen, BothResultsScreen, IbArtistScreen, IbComicScreen, IbPopularScreen, IbResultsScreen, IbAnnounce, IbSignInSheet, useIbAnnounceWanted, FavoritesScreen, FeaturesScreen, ForYouScreen, IbUnavailableScreen, NotFoundScreen, Player, PostScreen, afterFirstPictures, prefetchScreens, ResultsScreen, SearchScreen, SettingsAll, SettingsHome, SettingsPage, SignInSheet, TuneScreen, Viewer } from "./lazy";
import { IB_ANNOUNCE_SHEET, IB_SIGN_IN_SHEET, SIGN_IN_SHEET } from "@/nav/routes";
import { SITE_NAME } from "@/lib/site";

/** The tab whose root this entry shows; the pre-boot `/` counts as Following. */
const rootOf = (e: Entry): Tab | null => tabRoot(e.route.screen) ?? (e.route.screen.kind === "root" ? "following" : null);


/** The entry whose screen is on show (under any player or sheet). */
const baseOf = (s: NavState): Entry => s.stack[baseIndex(s.stack, s.index)];
/** Scroll offsets belong to a screen, not an entry: `replace` (a tab, a new filter) keeps the key. */
const offsetKey = (e: Entry) => `${e.key}:${screenKey(e.route.screen)}`;
const sameScreen = (a: Entry, b: Entry) => a.key === b.key && screenKey(a.route.screen) === screenKey(b.route.screen);

function direction(prev: NavState, next: NavState): NavDirection {
  const a = baseOf(prev);
  const b = baseOf(next);
  // Opening or closing the player or a sheet: the overlay animates itself.
  if (sameScreen(a, b)) return "none";
  if (rootOf(a) && rootOf(b)) return "tab";
  switch (next.cause) {
    case "push":
      return "push";
    case "back":
      return "back";
    case "tab":
      // a tab tap's whole move, told once: down to its own root is a Back, to another tab a cross-fade
      return activeTab(a.route.screen, a.from) === activeTab(b.route.screen, b.from) ? "back" : "tab";
    case "replace":
      return activeTab(a.route.screen, a.from) !== activeTab(b.route.screen, b.from) ? "tab" : "none";
    default:
      return "none";
  }
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export default function Shell() {
  const [nav] = useState(() => {
    migrate();
    return getNav();
  });
  const [shown, setShown] = useState(() => nav.store.get());

  const screens = useRef(new Map<string, HTMLElement>());
  const screenOf = (e: Entry) => screens.current.get(rootOf(e) ?? e.key) ?? null;

  // Boot runs in a layout effect, not in render: it writes history, and Next's patched
  // pushState updates the router, which React forbids while another component renders.
  const quiet = useRef(false);
  // When the edge swipe went back (src/nav/edgeSwipe.ts): the finger did the motion, so none here.
  const swiped = useRef(0);
  // Mirror the nav store into render state, inside a View Transition for push and back.
  useLayoutEffect(() => {
    const stopOpeners = trackOpeners(nav);
    let prev = nav.store.get();
    let booting = true;
    // The screen the boot landed on. `/` and `/features` give the tab a longer title for search
    // (their metadata); the shell moves without page loads, so it would stay on every screen after.
    // It goes back to the app's name at the first move to another screen, never during the boot.
    let landed: Entry | null = null;
    const unsub = nav.store.subscribe(() => {
      // a tab tap stepping back through pushed screens: shown once, where it lands (cause "tab")
      if (nav.batching()) return;
      const next = nav.store.get();
      if (landed && !sameScreen(landed, baseOf(next))) {
        if (document.title !== SITE_NAME) document.title = SITE_NAME;
        landed = null;
      }
      // 0: no swipe yet (not "a swipe at the page's first moment", which took the motion off every move in its first 1.5 s)
      const gesture = swiped.current > 0 && performance.now() - swiped.current < 1500;
      swiped.current = 0;
      const dir = booting || gesture ? "none" : direction(prev, next);
      const left = baseOf(prev);
      const box = screenOf(left);
      // A screen already hidden by an earlier, uncommitted move reads 0: keep its last offset.
      if (!sameScreen(left, baseOf(next)) && box && box.getClientRects().length > 0) saveOffset(offsetKey(left));
      prev = next;
      // Commit the latest state, not `next`: a transition's callback runs later, and a quicker
      // move (a second Forward) may already have landed.
      runTransition(dir, () => setShown(nav.store.get()));
    });
    const before = nav.store.get();
    boot(nav);
    getSession()
      .verify()
      .catch((e: Error) => toast.error(`e621 sign-in failed: ${e.message}`, { id: "sign-in-failed" }));
    booting = false;
    landed = baseOf(nav.store.get());
    if (nav.store.get() !== before) quiet.current = true;
    return () => {
      unsub();
      stopOpeners();
    };
  }, [nav]);

  // A saved key that couldn't be checked (offline, e621 busy) is checked again when the network
  // or the tab comes back; a no-op once e621 has answered.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const session = getSession();
      session.verify().catch((e: Error) => {
        // only a refused key is news: a second network failure stays quiet
        if (!session.store.get().creds) toast.error(`e621 sign-in failed: ${e.message}`, { id: "sign-in-failed" });
      });
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);

  // The installed app's back swipe: the screen (or the player) follows the finger over the one under it.
  // Its own chunk, fetched only in the installed app (a browser has its own swipe).
  const settleEdge = useRef(() => {});
  useEffect(() => {
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone) return;
    const host: EdgeHost = {
      begin() {
        const s = nav.store.get();
        const top = s.stack[s.index];
        // a sheet has no sideways motion of its own: it closes once the finger has come far enough
        if (top.sheet !== null) return { kind: "trigger" };
        if (top.depth === 0 && !parentOf(top.route, top.from)) return null;
        if (isOverlay(top)) {
          const player = () => {
            const players = document.querySelectorAll<HTMLElement>(".shell > .player");
            return players[players.length - 1] ?? null;
          };
          const el = player();
          // (the viewer draws a fresh element for each page: one turned to under the finger is followed)
          return el ? { kind: "drag", top: el, under: null, underY: 0, follow: player } : { kind: "trigger" };
        }
        const el = screenOf(top);
        if (!el) return { kind: "trigger" };
        if (s.index === 0 || top.depth === 0) return { kind: "drag", top: el, under: null, underY: 0 };
        const below = s.stack[baseIndex(s.stack, s.index - 1)];
        // (a hidden <Activity> has let go of its ref: found by its name instead)
        const under = document.querySelector<HTMLElement>(`section.screen[data-id="${CSS.escape(rootOf(below) ?? below.key)}"]`);
        // in the page but hidden (<Activity>): shown under the finger at the offset it was left at
        return under && under !== el && under.getClientRects().length === 0
          ? { kind: "drag", top: el, under, underY: offsetOf(offsetKey(below)) }
          : { kind: "drag", top: el, under: null, underY: 0 };
      },
      back() {
        swiped.current = performance.now();
        void nav.back({ gesture: true });
      },
    };
    let off: (() => void) | null = null;
    let gone = false;
    void import("@/nav/edgeSwipe").then(
      (m) => {
        if (gone) return;
        settleEdge.current = m.settleEdge;
        off = m.installEdgeSwipe(host);
      },
      () => {}, // offline after a deploy: no swipe this time, the Back button still works
    );
    return () => {
      gone = true;
      off?.();
    };
  }, [nav]);
  useEffect(() => installViewportFix(), []);
  // what each press came from, for a popover to hang from (DESIGN.md "On a computer")
  useEffect(() => watchPresses(), []);
  useEffect(() => prefetchScreens(), []);
  // Sonner and the Toaster, out of the first load (src/shell/toast.ts): once the first pictures are in, or at
  // the first toast if that is sooner. Fetched here rather than with lazy(): a chunk that can't come
  // (offline, a deploy since) leaves toasts waiting, and the next toast tries again, instead of
  // throwing into the Shell.
  const [Toasts, setToasts] = useState<ComponentType | null>(null);
  useEffect(() => {
    let loading = false;
    const go = () => {
      if (loading) return;
      loading = true;
      import("./Toasts").then(
        (m) => setToasts(() => m.default),
        () => void (loading = false),
      );
    };
    const stop = onToastWanted(go);
    const later = afterFirstPictures(go);
    return () => (stop(), later());
  }, []);
  // The service worker, the update toast and the install offer: once the page is idle, in their own
  // chunk (the browser's install offer is held from the first moment by an inline script).
  useEffect(() => {
    const go = () => void import("./pwa").then((m) => m.startPwa());
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(go, { timeout: 4000 });
      return () => cancelIdleCallback(id);
    }
    const t = setTimeout(go, 1500);
    return () => clearTimeout(t);
  }, []);

  // Desktop: Esc goes back (UX §8).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isTyping(e.target)) return;
      // An open dialog handles Esc itself (closed ones stay in the DOM, inert or hidden).
      const open = [...document.querySelectorAll<HTMLElement>("[role=dialog][aria-modal=true]")].some(
        (d) => !d.closest("[inert],[aria-hidden=true],[hidden]") && d.getClientRects().length > 0,
      );
      if (open) return;
      void nav.back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav]);

  const top = shown.stack[shown.index];
  const cur = baseOf(shown);
  // An overlay with nothing under it (a reload) shows its own screen too.
  const overlay = isOverlay(top) ? top : null;
  // The "Inkbunny is here" host (gate on, device not told yet). A history entry that names its sheet when nothing can show it
  // (the gate is off now, or it was answered) is stepped back over, not left holding the page still under nothing.
  const announce = useIbAnnounceWanted();
  const orphan = overlay?.sheet === IB_ANNOUNCE_SHEET && !(IbAnnounce && announce);
  useEffect(() => {
    if (orphan) void nav.back();
  }, [orphan, nav]);
  const curRoot = rootOf(cur);
  const lit = curRoot ?? activeTab(cur.route.screen, cur.from);
  const sw = useSwitch();
  const site = useSite(overlay ?? cur, sw);

  // Tab roots mount on first visit and then stay (adjusting state while rendering). Not for the
  // pre-boot `/`: a share link moves on to its Results, and Following would fetch for nothing.
  const visit = cur.route.screen.kind === "root" ? null : curRoot;
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set(visit ? [visit] : []));
  if (visit && !visited.has(visit)) setVisited(new Set(visited).add(visit));
  // Each tab root's latest entry: a hidden root keeps its own, so its feed stays bound to it.
  const [roots, setRoots] = useState<Partial<Record<Tab, Entry>>>(() => (curRoot ? { [curRoot]: cur } : {}));
  if (curRoot && roots[curRoot] !== cur) setRoots({ ...roots, [curRoot]: cur });

  // Pushed screens below and at the current entry; popped ones unmount. Overlays aren't screens.
  const pushed = shown.stack
    .slice(0, shown.index + 1)
    .filter((e, i) => !rootOf(e) && baseIndex(shown.stack, i) === i);

  // Focus and scroll after the new screen is on screen.
  const last = useRef(shown);
  useLayoutEffect(() => {
    const prev = last.current;
    last.current = shown;
    if (prev === shown) return;
    // a swipe's screens back to how they were, in this same frame as the screen it landed on
    settleEdge.current();
    const from = baseOf(prev);
    const to = baseOf(shown);
    const left = prev.stack[prev.index];
    // Boot's own rewrite of a pasted URL: leave focus where the page load put it.
    const wasQuiet = quiet.current;
    quiet.current = false;
    if (sameScreen(from, to)) {
      // An overlay closed (a sheet over the player included): focus goes back to what opened it.
      const now = shown.stack[shown.index];
      if (isOverlay(left) && left.key !== now.key && (shown.cause === "back" || shown.cause === "pop")) {
        const box = isOverlay(now) ? document.querySelector<HTMLElement>("[data-testid=reader],[data-testid=player]:not([inert]),[data-testid=viewer]") : screenOf(to);
        restoreFocus(left.key, box);
      }
      return;
    }
    if (wasQuiet) return;
    const el = screenOf(to);
    restoreOffset(offsetKey(to));
    if (shown.cause === "push") focusScreen(el);
    else if (shown.cause === "back" || shown.cause === "pop") restoreFocus(from.key, el);
    else if (shown.cause === "tab") {
      // down to the tab's own root: back to what opened the screen; to another tab, focus stays on the tab
      if (activeTab(from.route.screen, from.from) === activeTab(to.route.screen, to.from)) restoreFocus(from.key, el);
      else if (document.activeElement === document.body) focusScreen(el);
    }
  }, [shown]);

  // One stable ref callback; each screen names itself in data-id.
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el?.dataset.id) return;
    const id = el.dataset.id;
    const map = screens.current;
    map.set(id, el);
    return () => {
      if (map.get(id) === el) map.delete(id);
    };
  }, []);

  const onTab = async (t: Tab) => {
    if ((await nav.goTab(t)) === "top") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // The player and sheets hold the page still underneath them.
  const held = overlay !== null && !orphan;
  useLayoutEffect(() => {
    if (!held) return;
    lockScroll();
    return unlockScroll;
  }, [held]);

  const rail = useRail();
  // the second tab is Popular on stInkBunny (S5), For You on eLicks21 and Both
  const stInkBunny = sw.choice === "ib";
  const barHidden = overlay?.route.play != null || !!overlay?.route.view || !!overlay?.route.read;
  const ctx = (e: Entry, visible: boolean) => ({
    entry: e,
    visible,
    sheet: visible ? (overlay?.sheet ?? null) : null,
    play: visible ? (overlay?.route.play ?? null) : null,
  });

  return (
    <div className="shell" data-site={site} data-immersive={barHidden || undefined}>
      {!barHidden && <div className="bottom-scrim" aria-hidden />}
      <TabBar
        current={lit}
        hidden={barHidden}
        face={switchFace(cur.route.screen, sw.choice)}
        onTab={(t) => void onTab(t)}
        onSearch={() => {
          // already on Search ("/" again): its field, not a second Search
          const c = nav.current();
          if (c.route.screen.kind === "search" && !isOverlay(c)) {
            document.querySelector<HTMLElement>(`section[data-id="${c.key}"] [role=search] :is(input, textarea)`)?.focus();
            return;
          }
          nav.push({ screen: { kind: "search" }, play: null }, { from: lit });
        }}
      />
      {TABS.filter((t) => visited.has(t)).map((t) => (
        <Activity key={t} mode={curRoot === t ? "visible" : "hidden"}>
          <section ref={ref} data-id={t} className="screen" data-screen={t}>
            {(t === "for-you" || t === "following" || t === "artists") && roots[t] ? (
              <ScreenContext value={ctx(curRoot === t ? cur : roots[t]!, curRoot === t)}>
                <Suspense fallback={null}>{t === "following" ? <FollowingScreen /> : t === "artists" ? <ArtistsScreen /> : stInkBunny ? <IbPopularScreen /> : <ForYouScreen />}</Suspense>
              </ScreenContext>
            ) : rail && roots[t] ? (
              // on a computer Settings is one page, its sheets (keyboard shortcuts, choices) over it
              <ScreenContext value={ctx(curRoot === t ? cur : roots[t]!, curRoot === t)}>
                <Suspense fallback={null}>
                  <SettingsAll />
                </Suspense>
              </ScreenContext>
            ) : (
              <Suspense fallback={null}>
                <SettingsHome onSection={(s) => nav.push({ screen: { kind: "settings", section: s }, play: null }, { from: "settings" })} />
              </Suspense>
            )}
          </section>
        </Activity>
      ))}
      {pushed.map((e) => (
        <Activity key={`${e.key}:${screenKey(e.route.screen)}`} mode={e === cur ? "visible" : "hidden"}>
          <section ref={ref} data-id={e.key} className="screen" data-screen={e.route.screen.kind}>
            <ScreenContext value={ctx(e, e === cur)}>
              <Suspense fallback={null}>
                <PushedScreen e={e} />
              </Suspense>
            </ScreenContext>
          </section>
        </Activity>
      ))}
      {overlay?.sheet === SIGN_IN_SHEET && (
        <Suspense fallback={null}>
          <SignInSheet />
        </Suspense>
      )}
      {overlay?.sheet === IB_SIGN_IN_SHEET && IB_WORKER !== null && (
        <Suspense fallback={null}>
          <IbSignInSheet />
        </Suspense>
      )}
      {IbAnnounce && announce && (
        <Suspense fallback={null}>
          <IbAnnounce />
        </Suspense>
      )}
      {overlay?.route.play != null && (
        <Suspense fallback={null}>
          <Player key={cur.key} base={cur} top={overlay} />
        </Suspense>
      )}
      {(overlay?.route.read || (overlay?.route.view && overlay.route.play == null)) && (
        <Suspense fallback={null}>
          {/* one viewer for a comic's every page: a turn doesn't open it again (Viewer keys each page) */}
          <Viewer key={cur.key} base={cur} top={overlay} />
        </Suspense>
      )}
      {!barHidden && <BackToTop />}
      {Toasts && <Toasts />}
    </div>
  );
}

/**
 * Which site's colours the screen wears (docs/inkbunny/UX.md §14): the top entry's address, the switch
 * and who is signed in, decided in the render that swaps the screen, so the colours change with
 * the content and a reload shows the same ones.
 */
function useSite(top: Entry, { saved, mode }: ReturnType<typeof useSwitch>): "e6" | "ib" {
  const site = themeFor(top.route, { site: saved, mode });
  useLayoutEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[site]);
    // on <html> too, for Inkbunny only: the window behind the sidebar is Ground on a computer, and html
    // sits outside .shell. e621's html stays as it always was (the attribute there changed the fixed
    // player's width by the scrollbar gutter in Chrome, S1d e2e); :root's tokens are e621's anyway.
    if (site === "ib") document.documentElement.dataset.site = "ib";
    else delete document.documentElement.dataset.site;
  }, [site]);
  useLayoutEffect(() => () => void delete document.documentElement.dataset.site, []);
  return site;
}

function PushedScreen({ e }: { e: Entry }) {
  const nav = getNav();
  const { shown: ibOn } = useSwitch();
  const screen = e.route.screen;
  // a build without Inkbunny: its three links say so, with the way out to Inkbunny itself (UX §13)
  const out = IB_WORKER ? undefined : ibLinkOut(screen);
  if (out !== undefined) return <IbUnavailableScreen href={out} onBack={() => void nav.back()} />;
  switch (screen.kind) {
    case "notFound":
      return <NotFoundScreen path={screen.path} onHome={() => void nav.goTab("following")} />;
    case "search":
      return <SearchScreen />;
    case "results":
      if (isIbResults(screen.params)) return <IbResultsScreen params={screen.params} />;
      // Search on Both (S6); with Inkbunny turned off a link to it opens e621's half
      if (isBothResults(screen.params)) {
        if (ibOn) return <BothResultsScreen params={screen.params} />;
        const e6 = e6ParamsOfBoth(screen.params);
        // no e621 word at all: Search, not e621's whole feed
        return new URLSearchParams(e6).get("tags") ? <ResultsScreen params={e6} /> : <SearchScreen />;
      }
      return <ResultsScreen params={screen.params} />;
    case "favorites":
      return <FavoritesScreen params={screen.params} />;
    case "artist":
      return <ArtistScreen name={screen.name} params={screen.params ?? ""} />;
    case "post":
    case "comic":
      // one lazy slot for both: each costs the first load its name
      return <PostScreen id={screen.id} comic={screen.kind === "comic"} />;
    case "tune":
      return <TuneScreen />;
    case "features":
      return <FeaturesScreen />;
    case "ibArtist":
      return <IbArtistScreen name={screen.name} params={screen.params ?? ""} />;
    case "ibComic":
      return <IbComicScreen sub={screen.sub} />;
    case "ibPost":
      // S1h: the post page, in the post page's own lazy slot
      return <PostScreen ib={{ sub: screen.sub, page: screen.page }} />;
    case "settings":
      // (the Settings root is a tab)
      if (screen.section) return <SettingsPage section={screen.section} />;
      return null;
    default:
      // tabs and the pre-boot root are never pushed
      return null;
  }
}
