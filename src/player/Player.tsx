"use client";

/**
 * The player over a feed screen (`?play=<postId>`, UX §5 "Player"). It plays the screen's own
 * queue (the feed registry's, by history entry), so paging here grows the feed too. All five
 * stages, the timer, preloading and stall skip are today's, moved from the legacy App.
 */
import { paramId, postParam } from "@/nav/routes";
import { Heart, Info, Maximize, Minimize, Pause, Play, Share, SkipBack, SkipForward, SlidersHorizontal, X } from "lucide-react";
import { turnMark } from "@/feed/motion";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "@/shell/toast";
import { mediaKind, type Post } from "@/lib/e621/types";
import { decodeResults } from "@/lib/feed/filters";
import { ago, artistLabel, artists, compact } from "@/lib/feed/format";
import { FollowPill } from "@/feed/FollowPill";
import { DEFAULT_PLAYBACK, type PlaybackSettings } from "@/lib/settings";
import { displayUrl, Preloader, savesData } from "@/lib/slideshow/media";
import Avatar from "@/components/Avatar";
import { Loader, VideoIcon } from "@/components/Loader";
import { PicturePlace } from "./PicturePlace";
import Stage from "@/components/Stage";
import { getNav, type Entry } from "@/nav/history";
import { revealY, setLockedY } from "@/nav/scroll";
import { getFavs, favedOf, heartLands, heartOf, heartPops, opensInstead } from "@/state/favs";
import { did, useInFront } from "@/state/pred";
import { heartLabelCount } from "./heartLabel";
import { getGoo } from "@/state/goo";
import { useBound } from "@/state/useBound";
import { getFeeds } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { copyText, sharePost } from "@/screens/actions";
import { NotSignedIn } from "@/components/NotSignedIn";
import { takePaused } from "./intent";
import { ComicTimeSheet, PlayerInfoSheet, QualitySheet, QuickSettingsSheet, usePlaybackSetter } from "./sheets";
import { SEEK_STEP_SEC, VideoBar, seekBy } from "./VideoBar";
import { ComicBar, useComic } from "@/feed/comics";
// the reader shows a page's screen file: a finger on the capsule starts it coming (the show may be on the full file)
import { warmPage } from "@/feed/picWaitWarm";
import { shareUrlFor } from "./share";
import { TimeLeft } from "./timeLeft";
import { visitPlayback } from "./visit";
import { idNumber, siteOf, type PostId } from "@/lib/ib/ids";
import { capOnce, cardId, moveTarget, ownerIndex, reseat, slidesOf } from "@/lib/slideshow/pages";
import { playsEveryPage } from "@/lib/slideshow/scope";
import { ibStateWords, useNow } from "@/components/StatePanels";
import { postLabel } from "@/nav/postLinks";
import { sitePostUrl } from "@/nav/siteLinks";
import { PostIdWords, SiteWord } from "@/components/PostFoot";

export { Viewer } from "./Viewer";

const HIDE_CONTROLS_MS = 2500;
/** A second tap this soon is a double tap (toggles nothing, favorites). */
const DOUBLE_TAP_MS = 250;
const SWIPE_MIN_PX = 50;
/** Swipes starting this close to the left edge belong to Back. */
const EDGE_PX = 24;
const STALL_MS = 30_000;
const PREVIOUS_KEPT = 2;
const TRAIL_MAX = 8;
const UPCOMING_SHOWN = 12;
/** Pages to look through for a reloaded `?play=` id before giving up on it. */
const FIND_PAGES = 5;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Link screens already told "videos start muted", so a reopen doesn't say it again. */
const mutedNoted = new Set<string>();

/** A link's playback applies for this visit (videos start muted: autoplay needs it), with any change
 * made for this visit in Quick settings on top. */
export function usePlayback(base: Entry): PlaybackSettings {
  const saved = useStore(getPrefs().store, (p) => p.playback);
  const screen = base.route.screen;
  useEffect(() => {
    if (screen.kind !== "results" || mutedNoted.has(base.key)) return;
    const link = decodeResults(screen.params).link;
    if (link?.kind !== "share" || link.playback.videoMuted) return;
    mutedNoted.add(base.key);
    toast("Videos start muted: unmute in settings");
  }, [base.key, screen]);
  const visit = useStore(visitPlayback, (v) => v[base.key]);
  return useMemo(() => {
    if (screen.kind !== "results") return saved;
    const link = decodeResults(screen.params).link;
    if (link?.kind !== "share") return saved;
    return { ...DEFAULT_PLAYBACK, ...link.playback, preloadCount: saved.preloadCount, comicPageSec: saved.comicPageSec, videoMuted: true, ...visit };
  }, [saved, screen, visit]);
}

export function Player({ base, top }: { base: Entry; top: Entry }) {
  const nav = getNav();
  const reg = getFeeds();
  useStore(reg.generation, (g) => g);
  useStore(getSession().store, (s) => s.ready);
  // (the screen under the show may bind its feed after this renders)
  const feed = useBound(base.key);
  const version = useStore(feed?.version ?? reg.generation, (v) => v);
  const queue = feed?.queue ?? null;
  const posts = queue?.posts ?? [];
  const playback = usePlayback(base);
  // an Inkbunny set plays in full only when Play was started from Your favorites and the setting is on; everywhere else its first page
  // latched when the player opens (it is keyed on its entry): the setting changing under a show doesn't re-cut its slides
  const [everyPage] = useState(() => playsEveryPage(base, playback));
  // The slides: an Inkbunny submission is its pages when `everyPage` (DESIGN.md "Inkbunny sets in Play"); else its first page. e621's are its posts.
  // The queue's posts array can grow in place, so the memo goes by its length and the feed's version.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `posts` is read through its length and `version`
  const slides = useMemo(() => slidesOf(posts, everyPage), [posts, posts.length, version, everyPage]);
  /** the comic reader, opened from a slide's capsule, stands over the show and holds it */
  const reading = !!top.route.read;
  // (its sheets are its own)
  const sheet = reading ? null : top.sheet;

  const wanted = top.route.play ?? "first";
  const wantedId = paramId(wanted);
  // a reload on a page the show no longer plays on its own (Off, another feed) lands on its post's first page
  const found = wanted === "first" ? (slides.length ? 0 : -1) : slides.findIndex((p) => p.id === wantedId || (!everyPage && wantedId !== null && cardId(p.id) === cardId(wantedId)));
  const index = Math.max(0, found);
  const current: Post | undefined = found >= 0 ? slides[index] : undefined;
  /** where this slide's post sits in the queue (the counter, and what `ensure` takes): the same as `index` for e621 */
  const postAt = current ? Math.max(0, ownerIndex(posts, current)) : 0;
  /** the cap ended the show: the slide on screen was the last (UX §12) */
  const [capped, setCapped] = useState(false);
  /** set the moment the cap is found, so two moves that meet it together (the timer and a tap) say it once */
  const cappedNow = useRef(capOnce()).current;

  // opened under the reader (a reload of its link): paused, as closing the reader leaves it
  const [paused, setPaused] = useState(() => takePaused() || reading);
  // the hour's limit counts down on the end card, and the show goes on when it lifts
  const capNow = useNow(capped ? 15_000 : 0);
  const capAt = capped ? (queue?.resumeAt ?? null) : null;
  const lift = useEffectEvent(() => {
    queue?.retry?.();
    cappedNow.reset();
    setCapped(false);
    setPaused(false);
    void queue?.ensure(queue.posts.length - 1);
  });
  // only while the page is showing: a hidden tab doesn't unpause itself, and goes on as it comes back if the time has passed
  const pageShown = useSyncExternalStore(
    (fn) => {
      document.addEventListener("visibilitychange", fn);
      return () => document.removeEventListener("visibilitychange", fn);
    },
    () => !document.hidden,
    () => true,
  );
  useEffect(() => {
    if (!capAt || !pageShown) return;
    const t = setTimeout(lift, Math.max(0, capAt - Date.now()));
    return () => clearTimeout(t);
  }, [capAt, pageShown]);
  // a link visit on a browser with no account says so for the show's first 4 s
  const fromLink = base.route.screen.kind === "results" && decodeResults(base.route.screen.params).link !== null;
  const nobody = useStore(getSession().store, (s) => s.ready && s.user === null && s.creds === null);
  const [nobodyUp, setNobodyUp] = useState(true);
  const nobodyShown = fromLink && nobody;
  useEffect(() => {
    if (!nobodyShown) return;
    const t = setTimeout(() => setNobodyUp(false), 4000);
    return () => clearTimeout(t);
  }, [nobodyShown]);
  const [trail, setTrail] = useState<Post[]>([]);
  /** the post the last move left, and where it went: the stage fades or slides that one out */
  const [left, setLeft] = useState<{ post: Post; to: PostId; back: boolean } | null>(null);
  const [ready, setReady] = useState<{ id: PostId; durationSec?: number } | null>(null);
  const [controls, setControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [burst, setBurst] = useState(0);
  const [now] = useState(() => Date.now());

  /** Show this post: its id goes in the URL (replacing the entry), so a reload comes back to it. */
  const show = (i: number, list: Post[] = slides) => {
    const p = list[i];
    if (!p) return;
    setCapped(false);
    cappedNow.reset();
    if (current) setLeft({ post: current, to: p.id, back: i < index });
    if (current && trail[0]?.id === p.id) setTrail(trail.slice(1));
    else if (current) setTrail([current, ...trail.filter((t) => t.id !== current.id)].slice(0, TRAIL_MAX));
    setReady(null);
    nav.replace({ screen: top.route.screen, play: postParam(p.id) });
  };

  // `first` (a link) or an id from a reload: settle on a real post id, loading pages to find it.
  const looked = useRef(0);
  /** the last post we were on, and where: if it leaves the queue (blacklisted, failed), move on from there */
  const placed = useRef<{ id: string; post: number } | null>(null);
  useEffect(() => {
    if (!queue || reading) return;
    if (wanted === "first") {
      if (slides.length) nav.replace({ screen: top.route.screen, play: postParam(slides[0].id) });
      else if (!queue.exhausted && !queue.error) void queue.ensure(0);
      return;
    }
    if (found >= 0) {
      // the URL names the slide on screen: a page this show doesn't play on its own is its post's first page
      const shown = postParam(slides[index].id);
      if (shown !== wanted) return void nav.replace({ screen: top.route.screen, play: shown });
      placed.current = { id: wanted, post: postAt };
      return;
    }
    if (placed.current?.id === wanted) {
      // We were showing it and it's gone: the post that took its place, no searching.
      if (slides.length) nav.replace({ screen: top.route.screen, play: postParam(slides[reseat(posts, slides, placed.current.post)].id) });
      else if (!queue.loading && !queue.exhausted && !queue.error) void queue.ensure(0);
      return;
    }
    if (!queue.exhausted && !queue.error && looked.current < FIND_PAGES) {
      if (queue.loading) return;
      looked.current++;
      void queue.ensure(posts.length - 1);
      return;
    }
    if (slides.length) {
      toast.error("Couldn't restore your place");
      nav.replace({ screen: top.route.screen, play: postParam(slides[0].id) });
    }
  });

  /**
   * Move on: `page` is the next slide (the timer, a swipe, →), `post` the next post's first page (Next,
   * Shift+→); for e621 they are the same step. At the end the feed is asked for more, then stops at the cap
   * (UX §12), loops, or says it is the end.
   */
  /** Play and Pause; at the cap the show is over and stays paused */
  const togglePause = () => {
    if (!capped && !paused) did("pause", current);
    if (!capped) setPaused((p) => !p);
  };
  const next = async (by: "page" | "post" = "page") => {
    // the cap has ended the show: Play does not run the end again, nor say it twice
    if (!queue || capped || cappedNow.seen()) return;
    const here = moveTarget(slides, index, 1, by);
    if (here !== null) return show(here);
    await queue.ensure(postAt);
    // asked again after the wait: the queue has grown (and, for Inkbunny, grown in pages)
    const live = slidesOf(queue.posts, everyPage);
    const target = moveTarget(live, index, 1, by);
    if (target !== null) return show(target, live);
    if (queue.exhausted && queue.posts.length > 0) {
      // The cap (600 submissions an hour, across feeds) ends the show on its own words: the last slide
      // finished, and no loop (it would only replay what was seen). It lifts by itself (the effect below).
      // TODO(S4): in a Both feed the show plays on with e621's posts (UX §12); until then Inkbunny alone has it.
      if (queue.cause === "cap") {
        if (!cappedNow.hit()) return;
        setPaused(true);
        setCapped(true);
        toast(`${ibStateWords("cap").head}. ${ibStateWords("cap", queue.resumeAt).text}`);
      } else if (playback.loop) show(0, live);
      else {
        setPaused(true);
        toast("End of results");
      }
    }
  };
  /** Next, asked for by you (not the timer) */
  const skip = (by: "page" | "post") => {
    did("skip", current);
    void next(by);
  };
  /** Back: `page` one slide, `post` this post's first page when further in, else the previous post's. */
  const prev = (by: "page" | "post" = "page") => {
    const t = moveTarget(slides, index, -1, by);
    if (t === null) return;
    show(t);
    // (told once it is the one in front)
    setTimeout(() => did("back", slides[t]), 0);
  };

  // Pred mode: Play turns by itself, so only what you do here counts (src/state/pred.ts)
  useInFront("play", current, postAt);

  // Keep the buffer topped up as we move.
  useEffect(() => {
    if (!current) return;
    // the slide on screen is where the reader is: a late match leaves it and those before it (P3)
    queue?.reached?.(postAt);
    void queue?.ensure(postAt);
  }, [queue, postAt, current]);

  // ---- preloading -----------------------------------------------------------
  const [preloader] = useState(() => new Preloader());
  useEffect(() => {
    if (!queue) return;
    const entries: { url: string; video: boolean }[] = [];
    let videos = 0;
    const ahead = savesData() ? Math.min(1, playback.preloadCount) : playback.preloadCount;
    for (const p of slides.slice(index + 1, index + 1 + ahead)) {
      const url = displayUrl(p, playback.quality);
      if (!url) continue;
      if (mediaKind(p) === "video") {
        if (videos++ === 0) entries.push({ url, video: true });
        else if (p.files.sample.jpg) entries.push({ url: p.files.sample.jpg, video: false });
      } else entries.push({ url, video: false });
    }
    for (const p of slides.slice(Math.max(0, index - PREVIOUS_KEPT), index)) {
      const url = mediaKind(p) === "video" ? p.files.sample.jpg : displayUrl(p, playback.quality);
      if (url) entries.push({ url, video: false });
    }
    preloader.sync(entries);
  }, [queue, slides, posts.length, index, playback.preloadCount, playback.quality, preloader]);
  useEffect(() => () => preloader.clear(), [preloader]);

  // ---- slide timer ----------------------------------------------------------
  const isReady = !!current && ready?.id === current.id;
  const durationMs = useMemo(() => {
    const base = playback.intervalSec * 1000;
    if (!current || mediaKind(current) !== "video") return base;
    const len = ready?.durationSec ?? current.files.meta.duration ?? 0;
    const cap = playback.videoMaxSec > 0 ? playback.videoMaxSec : Infinity;
    return Math.max(base, Math.min(len, cap) * 1000);
  }, [current, ready, playback.intervalSec, playback.videoMaxSec]);

  // Opening a sheet pauses; closing it resumes.
  const running = isReady && !paused && sheet === null && !reading && !capped;
  // Paused on a video: its bar, to drag (the timer is stopped while paused, so a scrub never moves the slide's end)
  const scrubbable = paused && !reading && isReady && !!current && mediaKind(current) === "video";
  const { set: setPlayback } = usePlaybackSetter(base);
  /** The showing slide's <video> (Stage's, src/components/Media.tsx). */
  const slideVideo = () => (current ? (document.querySelector<HTMLVideoElement>(`.player-stage video[data-post-id="${current.id}"]`) ?? null) : null);
  const timer = useRef<{ key: string; remaining: number }>({ key: "", remaining: 0 });
  const timerKey = `${current?.id}:${durationMs}`;
  const onTimerDone = useEffectEvent(() => void next());
  useEffect(() => {
    if (!running) return;
    if (timer.current.key !== timerKey) timer.current = { key: timerKey, remaining: durationMs };
    const started = Date.now();
    const t = setTimeout(onTimerDone, timer.current.remaining);
    return () => {
      clearTimeout(t);
      timer.current.remaining = Math.max(0, timer.current.remaining - (Date.now() - started));
    };
  }, [running, timerKey, durationMs]);

  // A post that never loads must not freeze the show.
  const onStall = useEffectEvent((post: Post) => {
    toast.error(`Post ${postLabel(post)} didn't load, skipped`);
    void next();
  });
  const stallWatch = !!current && !isReady && !paused && sheet === null && !reading;
  useEffect(() => {
    if (!stallWatch || !current) return;
    const stalled = current;
    const t = setTimeout(() => onStall(stalled), STALL_MS);
    return () => clearTimeout(t);
  }, [stallWatch, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- closing lands the feed on the last post shown --------------------------
  const shownId = useRef<PostId | null>(null);
  useLayoutEffect(() => {
    // an Inkbunny page lands the feed on its submission's card
    shownId.current = current ? cardId(current.id) : null;
  });
  useLayoutEffect(
    () => () => {
      // Runs before the shell unlocks the page (removals clean up first), so it lands here.
      // Still on a player entry: not a close (Strict Mode's test unmount in development).
      if (getNav().current().route.play !== null) return;
      const id = shownId.current;
      const y = id === null ? null : revealY(base.key, id);
      if (y !== null) setLockedY(y);
    },
    [base.key],
  );
  const close = () => void nav.back();

  // ---- controls -------------------------------------------------------------
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovering = useRef(false);
  const poke = () => {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!hovering.current) setControls(false);
    }, HIDE_CONTROLS_MS);
  };
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  // Controls stay while paused.
  const showControls = controls || paused || !current;

  // ---- favorites ------------------------------------------------------------
  const favs = getFavs();
  const faved = useStore(favs.store, (s) => (current ? favedOf(s, current) : false));
  const favLabel = useStore(favs.store, (s) => (current ? heartLabelCount(s, current) : 0));
  /** Every favourite adds goo to the tab bar (DESIGN.md "Tab bar goo"); un-favouriting leaves it. */
  const favorite = (p: Post) => {
    if (!favedOf(favs.store.get(), p) && heartLands(p)) {
      getGoo().addFav(heartOf(p).id);
      // the artist's mark turns, as on a card (DESIGN.md "Player chrome")
      turnMark(document.querySelector(".player-who .mark"));
    }
    favs.toggle(p);
  };
  const toggleFav = () => current && favorite(current);

  // ---- taps and swipes --------------------------------------------------------
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const drag = useRef<{ x: number; y: number; id: number; axis: "x" | "y" | null } | null>(null);
  const swipeable = !(playback.style === "classic" && playback.fit === "original");
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = null;
    // (a control, or a sheet open over the picture; the player is a dialog itself, so not that one)
    // (the video bar's track too: a drag on it seeks and never changes the slide)
    const hit = (e.target as Element).closest("button, a, input, [role=dialog], [role=slider]");
    if (hit && hit !== e.currentTarget) return;
    if (e.pointerType === "touch" && e.clientX < EDGE_PX) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (e.pointerType === "touch" && swipeable && Math.max(Math.abs(dx), Math.abs(dy)) >= SWIPE_MIN_PX) {
      // a swipe turns the page (UX §6); Next and Previous skip the post
      if (Math.abs(dx) > 1.5 * Math.abs(dy)) {
        if (dx < 0) skip("page");
        else prev();
      } else if (dy > 0 && Math.abs(dy) > 1.5 * Math.abs(dx)) close();
      return;
    }
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
    // A tap toggles the controls; a double tap favorites (never un-favorites) and never seeks.
    const t = performance.now();
    if (t - lastTap.current < DOUBLE_TAP_MS) {
      clearTimeout(tapTimer.current);
      lastTap.current = 0;
      // a heart that opens Inkbunny instead (Reading only) is for the heart button, not a double tap
      if (current && opensInstead(current)) return;
      // a heart that can't land (signed out of Inkbunny) gets no burst
      if (current && heartPops(current)) setBurst((b) => b + 1);
      if (current && !favedOf(favs.store.get(), current)) favorite(current);
      return;
    }
    lastTap.current = t;
    tapTimer.current = setTimeout(() => {
      if (e.pointerType === "mouse") poke();
      else if (showControls && !paused) setControls(false);
      else poke();
    }, DOUBLE_TAP_MS);
  };

  // ---- fullscreen -----------------------------------------------------------
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => toast.error("Fullscreen isn't allowed here"));
  };
  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const share = () => {
    const url = shareUrlFor(base);
    if (url) void copyText(url.href, url.withSignIn ? "Share link copied, with your sign-in" : "Share link copied");
    else if (current) void sharePost(current);
  };

  // ---- keys (desktop, UX §8) ------------------------------------------------
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTyping(e.target) || sheet || reading) return;
    // paused on a video, Shift with an arrow moves it 5 s (the arrows alone still change the slide)
    if (scrubbable && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      seekBy(slideVideo(), e.key === "ArrowLeft" ? -SEEK_STEP_SEC : SEEK_STEP_SEC);
      return poke();
    }
    switch (e.key) {
      // ←/→ turn the page; Shift with either skips the post (UX §6)
      case "ArrowRight":
        skip(e.shiftKey ? "post" : "page");
        break;
      case "ArrowLeft":
        prev(e.shiftKey ? "post" : "page");
        break;
      case " ":
        togglePause();
        break;
      case "f":
      case "F":
        toggleFullscreen();
        break;
      case "i":
      case "I":
        nav.openSheet("player-info");
        break;
      case "l":
      case "L":
        toggleFav();
        break;
      case "c":
      case "C":
        share();
        break;
      case "o":
      case "O":
        if (current) window.open(sitePostUrl(current.id), "_blank", "noopener");
        break;
      case "g":
      case "G":
      case "t":
      case "T":
        close();
        break;
      case "s":
      case "S":
        nav.openSheet("player-settings");
        break;
      case "Escape":
        close();
        break;
      default:
        return;
    }
    e.preventDefault();
    poke();
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Focus the player when it opens, so keys and screen readers land here.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);

  const bar = useRef<HTMLDivElement>(null);
  const by = current ? artists(current)[0] : undefined;
  // a slide that is a comic's page carries the comic's capsule (owner: "It should keep playing the feed")
  const comic = useComic(current ?? null);
  const read = () => {
    if (!current || !comic) return;
    // the show holds where it is, and stays paused when the reader closes
    setPaused(true);
    nav.push({ screen: top.route.screen, play: postParam(current.id), read: { pool: comic.pool.id, page: idNumber(current.id) } });
  };
  // posts, not pages: a 40-page submission counts once (the cap counts the same way)
  const count = `${postAt + 1} / ${posts.length}${queue && !queue.exhausted ? "+" : ""}`;

  return (
    <div
      ref={box}
      className="player"
      role="dialog"
      aria-modal="true"
      aria-label="Player"
      tabIndex={-1}
      data-controls={showControls || undefined}
      onMouseMove={poke}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      data-testid="player"
      inert={reading || undefined}
      data-post-id={current?.id}
      data-info={sheet === "player-info" || undefined}
    >
      {current && (
        <div className="player-stage">
          <Stage
            post={current}
            trail={trail}
            leaving={left?.to === current.id ? left.post : null}
            back={left?.to === current.id && left.back}
            upcoming={slides.slice(index + 1, index + 1 + UPCOMING_SHOWN)}
            playback={playback}
            currentReady={isReady}
            durationMs={durationMs}
            running={running}
            onReady={(id, durationSec) => setReady({ id, durationSec })}
            onError={(id) => queue?.remove(id)}
          />
        </div>
      )}
      {current && mediaKind(current) !== "video" && playback.style === "classic" && (
        // a picture slide waits as the viewer does: its small file, blurred, then the picture (no spinner); Classic shows a
        // picture centred and whole, so the viewer's box is its framing (the other styles draw it in their own: components/stages)
        <div className="player-place">
          <PicturePlace
            key={String(current.id)}
            post={current}
            real={displayUrl(current, playback.quality)}
            done={isReady}
            late
            // the slide's own fade (the Stage's Transition) is the time the place comes in over the last slide, and the time the picture needs to be opaque
            fadeIn={playback.transition === "fade" ? 400 : 0}
            after={playback.transition === "fade" ? 400 : 0}
          />
        </div>
      )}
      {current && !isReady && mediaKind(current) === "video" && (
        <div className="player-center" data-testid="slide-loading">
          <Loader
            step={{ phase: "media" }}
            size="md"
            bare
            delayMs={600}
            label="Loading video"
            icons={[VideoIcon]}
          />
        </div>
      )}
      {!current && (
        <div className="player-center">
          {queue?.error ? (
            // an Inkbunny feed's words already name Inkbunny (client.ts MESSAGES)
            <p className="player-note">{queue.site === "ib" ? queue.error : `e621: ${queue.error}`}</p>
          ) : queue?.exhausted && posts.length === 0 ? (
            <p className="player-note">Nothing to play here.</p>
          ) : (
            <Loader step={null} label={`Searching ${queue?.site === "ib" ? "Inkbunny" : "e621"}`} detail={queue?.query || "all posts"} testId="search-loading" />
          )}
        </div>
      )}
      {capped && (
        <div className="player-center">
          <p className="player-note" role="status" data-testid="player-cap">
            {ibStateWords("cap").head}. {ibStateWords("cap", queue?.resumeAt, capNow).text}
          </p>
        </div>
      )}
      {burst > 0 && <Heart key={burst} className="heart-burst player-burst" aria-hidden />}

      {nobodyShown && nobodyUp && (
        <div className="player-nobody">
          <NotSignedIn glass />
        </div>
      )}
      <div className="player-chrome" aria-hidden={!showControls || undefined} data-testid="controls" data-visible={showControls}>
        <div className="player-top">
          <button type="button" className="art-circle" aria-label="Close" onClick={close} data-testid="player-close">
            <X aria-hidden />
          </button>
          <span className="count-pill" data-testid="counter">
            {count}
          </span>
          <button type="button" className="art-circle player-desktop" aria-label="Toggle fullscreen" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
          </button>
        </div>
        <div
          className="player-bottom"
          onMouseEnter={() => (hovering.current = true)}
          onMouseLeave={() => (hovering.current = false)}
        >
          {/* the artist and the comic's capsule: one cell on a computer (globals.css), two rows on a phone */}
          <div className="player-lead">
            {current && comic && <ComicBar comic={comic} onRead={read} onWarm={() => warmPage(current)} everyPage={everyPage} />}
            {current && (
              <div className="player-who">
                <Avatar seed={by ?? `post:${current.id}`} photo={current.ib?.icon} className="post-avatar" />
                <span className="player-idn">
                  <span className="post-name">{by ? artistLabel(current, by) : "unknown artist"}</span>
                  <span className="post-time">
                    <SiteWord post={current} />
                    {ago(current.created_at, now)} · <PostIdWords post={current} pageWords={false} />
                  </span>
                </span>
                {/* no Follow pill on an Inkbunny post (UX §15) */}
                {by && siteOf(current.id) === "e6" && <FollowPill key={by} name={by} art />}
              </div>
            )}
          </div>
          <div className="player-rail">
            <button
              type="button"
              className="art-circle"
              aria-label={`Favorite, ${compact(favLabel)}`}
              aria-pressed={faved}
              data-on={faved || undefined}
              onClick={toggleFav}
              disabled={!current}
              data-testid="favorite-button"
            >
              <Heart aria-hidden />
            </button>
            <button
              type="button"
              className="art-circle"
              aria-label="Post info"
              aria-expanded={sheet === "player-info"}
              onClick={() => (sheet === "player-info" ? void nav.back() : nav.openSheet("player-info"))}
              disabled={!current}
              data-testid="info-button"
            >
              <Info aria-hidden />
            </button>
            <button type="button" className="art-circle" aria-label="Slideshow settings" onClick={() => nav.openSheet("player-settings")} data-testid="quick-settings-button">
              <SlidersHorizontal aria-hidden />
            </button>
            <button type="button" className="art-circle" aria-label="Share" onClick={share} data-testid="share-button">
              <Share aria-hidden />
            </button>
          </div>
          <div className="player-transport">
            <button type="button" className="art-circle" aria-label="Previous" onClick={() => prev("post")} disabled={moveTarget(slides, index, -1, "post") === null}>
              <SkipBack aria-hidden className="solid" />
            </button>
            <button
              type="button"
              className="player-play"
              aria-label={paused ? "Play" : "Pause"}
              onClick={togglePause}
              data-testid="pause-button"
            >
              {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            </button>
            <button type="button" className="art-circle" aria-label="Next" onClick={() => skip("post")} data-testid="next-button">
              <SkipForward aria-hidden className="solid" />
            </button>
          </div>
          {/* paused on a video, the video bar stands in the progress bar's place (DESIGN.md "A video") */}
          <div className="player-bar" data-video={scrubbable || undefined}>
            {scrubbable && current && (
              <VideoBar
                key={String(current.id)}
                find={slideVideo}
                muted={playback.videoMuted}
                onMute={() => setPlayback({ videoMuted: !playback.videoMuted })}
                length={current.files.meta.duration}
              />
            )}
            <div className="player-progress">
              {current && isReady && (
                <div
                  key={timerKey}
                  ref={bar}
                  className="progress-bar"
                  data-testid="progress"
                  style={{ animationDuration: `${durationMs}ms`, animationPlayState: running ? "running" : "paused" }}
                />
              )}
            </div>
            <TimeLeft bar={bar} />
          </div>
        </div>
      </div>

      {(sheet === "player-settings" || sheet === "player-quality" || sheet === "player-comic-time") && (
        <QuickSettingsSheet base={base} playback={playback} picking={sheet === "player-quality"} pickingComic={sheet === "player-comic-time"} />
      )}
      {sheet === "player-quality" && <QualitySheet base={base} playback={playback} />}
      {sheet === "player-comic-time" && <ComicTimeSheet playback={playback} />}
      {sheet === "player-info" && current && <PlayerInfoSheet post={current} base={base} />}
    </div>
  );
}
