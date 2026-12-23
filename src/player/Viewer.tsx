"use client";

/**
 * The picture viewer (`?view=<postId>`, DESIGN.md "A post on its own"): one picture full screen, to
 * zoom and save, without the slideshow. The player's room and glass: ✕, the artist's row, and
 * Favorite, Post info, Share and Save. One tap shows or hides the buttons; a double tap zooms (it
 * does not favorite here; on a video it plays or pauses); pinch zooms 1 to 5 times, a drag moves a
 * zoomed picture, and a drag down on an unzoomed one closes. On a computer the wheel zooms and Post
 * info stands beside the picture.
 */
import { PicturePlace } from "./PicturePlace";
import { paramId, postParam } from "@/nav/routes";
import { ChevronLeft, ChevronRight, CircleAlert, Download, EyeOff, Heart, Info, Maximize, Minimize, Pause, Play, RefreshCw, Share, SkipBack, SkipForward, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/shell/toast";
import { turnMark } from "@/feed/motion";
import { postPageUrl, searchPosts } from "@/lib/e621/client";
import { mediaKind, type Post } from "@/lib/e621/types";
import { ago, artistLabel, artists, compact } from "@/lib/feed/format";
import { displayUrl } from "@/lib/slideshow/media";
import { blacklistedBy, parseBlacklist } from "@/lib/query/blacklist";
import { revealed } from "@/feed/revealed";
import { askPost, hasKnownPost, knownPost } from "@/feed/postCache";
import { blacklistOf, getPrefs } from "@/state/prefs";
import { did, didKeep, useInFront } from "@/state/pred";
import Avatar from "@/components/Avatar";
import { ImageIcon, Loader } from "@/components/Loader";
import { getNav, type Entry } from "@/nav/history";
import { revealY, setLockedY } from "@/nav/scroll";
import { getFavs, favedOf, heartLands, heartOf, heartPops, opensInstead } from "@/state/favs";
import { heartLabelCount } from "./heartLabel";
import { getGoo } from "@/state/goo";
import { useBound } from "@/state/useBound";
import { getFeeds } from "@/state/feeds";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { sharePost } from "@/screens/actions";
import { dropVideoHand, videoHanded } from "./intent";
import { SEEK_STEP_SEC, VideoBar, seekBy } from "./VideoBar";
import { fullUrl, savePost } from "./save";
import { act, actionLook } from "@/shell/toastLook";
import { ComicTimeSheet, PlayerInfoSheet, QualitySheet, QuickSettingsSheet } from "./sheets";
import { TimeLeft } from "./timeLeft";
import { ComicBar, PagesSheet, setPlace, useComic, useIbSubmission, usePagesOf, usePool } from "@/feed/comics";
import { aroundOf, END, releaseSpeed, settleMs, stepFrom, turnsOn } from "@/feed/comicPages";
import { isWarm, pageSrc, warm } from "@/feed/picWaitWarm";
import { FollowPill } from "@/feed/FollowPill";
import { Goo } from "@/components/Goo";
import { e6Number, ibPageUrl, idFrom, idNumber, siteOf, submissionOf } from "@/lib/ib/ids";
import { IbAskFailed, IbMissing, IbRatedOut, ibBlockedWords, useIbMember, type IbAskError } from "@/components/IbAskPanel";
import { cardId, pageInFeed, pageOfOwner } from "@/lib/slideshow/pages";
import { artistScreen, postScreen, siteName } from "@/nav/postLinks";
import { PostIdWords, SiteWord } from "@/components/PostFoot";

/** The disc's flash after a double tap, a click or Space: in 100 ms, held 300, out 300. */
const FLASH_MS = 700;
/** A second tap this soon is a double tap. */
const DOUBLE_TAP_MS = 250;
const MAX_ZOOM = 5;
/** A double tap zooms to this, at the tapped point (owner-picked "Zoom"). */
const TAP_ZOOM = 2.5;
const ZOOM_MS = 280;
/** A drag down this far (unzoomed) closes the viewer. */
const CLOSE_PX = 120;
/** Swipes starting this close to the left edge belong to Back. */
const EDGE_PX = 24;
/** A comic's page turns in this long (DESIGN.md "A comic"), and past this much of a sideways drag. */
const TURN_MS = 320;
const TURN_PX = 60;
/** A shorter drag still turns when flung: at least this fast (px per ms), and this far. */
const FLING = 0.45;
const FLING_PX = 20;
/** The dark between two pages as they pass. */
const GAP = 16;
/** A turn's curve: it carries on from the finger's speed and comes to rest. */
const TURN_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** While the reader plays, the buttons step aside after this long (as in the player). */
const HIDE_CONTROLS_MS = 2500;

/** Kept from page to page of a comic: whether the buttons show, and which way the last page turned (the pages ahead load first). */
let chromeShown = true;
let lastTurn: 1 | -1 | 0 = 0;
/** (outside the component: a turn is never made while rendering) */
const noteTurn = (d: 1 | -1 | 0) => void (lastTurn = d);

interface View {
  s: number;
  x: number;
  y: number;
}
const FIT: View = { s: 1, x: 0, y: 0 };

/** A video that waits this long for data shows the spinner in its disc (the designer's number). */
const VIDEO_WAIT_MS = 400;

/** The post: from the screen's feed when it is there, else asked of e621 (a reload, a link). */
function useViewedPost(base: Entry, id: string): { post: Post | null; missing: boolean; rated: boolean; ibAsk: { sub: number; error: IbAskError; auto: boolean; retry: () => void; retryNow: () => void } | null } {
  const reg = getFeeds();
  useStore(reg.generation, (g) => g);
  const feed = useBound(base.key);
  useStore(feed?.version ?? reg.generation, (v) => v);
  const viewedId = paramId(id);
  // an Inkbunny page past the first isn't a feed post: it is looked for in its submission's pages
  const inFeed = pageInFeed(feed?.queue.posts ?? [], viewedId);
  const creds = useStore(getSession().store, (s) => s.creds);
  const user = creds?.username;
  // the post's page already asked for it (src/feed/postCache.ts): no second ask, no loader
  const cached = hasKnownPost(user, id) ? { id, post: knownPost(user, id) ?? null } : null;
  const [fetched, setFetched] = useState<{ id: string; post: Post | null } | null>(null);
  const got = cached ?? (fetched?.id === id ? fetched : null);
  // an Inkbunny post isn't e621's to look up (its own lookup comes with its chunk, S1c)
  const onE621 = viewedId !== null && siteOf(viewedId) === "e6";
  // one on no feed on screen (a link, a reload) is asked of Inkbunny by its submission (its own door)
  const isIb = viewedId !== null && siteOf(viewedId) === "ib";
  // with the description (Post info shows it), as the post page asks: one call between them
  const ibSub = useIbSubmission(isIb && !inFeed ? submissionOf(viewedId) : null, { describe: true });
  const ibPost = isIb && ibSub.post ? pageOfOwner(ibSub.post, viewedId) : ibSub.post;
  useEffect(() => {
    if (inFeed || got || !onE621) return;
    let live = true;
    askPost(user, id, () => searchPosts(`id:${id}`, 1, 1, creds))
      .then((p) => live && setFetched({ id, post: p }))
      .catch(() => live && setFetched({ id, post: null }));
    return () => {
      live = false;
    };
  }, [id, inFeed, got, creds, user, onE621]);
  // the account's own Inkbunny rating settings hide it: there, but not shown (its words, not "isn't on Inkbunny")
  const rated = !inFeed && isIb && ibPost?.ib?.blocked === "hidden";
  const post = inFeed ?? got?.post ?? (rated ? null : ibPost) ?? null;
  // a failed ask (a 502, a slow-down) is not a missing post: it has its words and a retry (UX §12)
  const failed = isIb && !inFeed && ibSub.error !== null;
  const missing = !inFeed && !failed && !rated && (isIb ? ibPost === null : got !== null ? got.post === null : !onE621);
  const ibAsk = failed && viewedId !== null ? { sub: submissionOf(viewedId), error: ibSub.error!, auto: ibSub.auto, retry: ibSub.retry, retryNow: ibSub.retryNow } : null;
  return { post, missing, rated, ibAsk };
}

/** The viewer, or the comic reader when the route names one (it shares the viewer's place in the shell). */
export function Viewer({ base, top }: { base: Entry; top: Entry }) {
  return top.route.read ? <Reader key="read" base={base} top={top} /> : <PictureViewer key="view" base={base} top={top} />;
}

/** One page at a time: a comic's next page is a fresh picture (its zoom, its file, its loader). */
function PictureViewer({ base, top }: { base: Entry; top: Entry }) {
  // what a comic keeps from page to page ends with the viewer: the next one opens with its buttons
  useEffect(
    () => () => {
      chromeShown = true;
      noteTurn(0);
    },
    [],
  );
  // the room opens (a fade and a rise) on the first page only: a turned-to page is already in it
  const [first] = useState(top.route.view);
  const [turned, setTurned] = useState(false);
  if (!turned && top.route.view !== first) setTurned(true);
  return <ViewerPage key={top.route.view ?? ""} base={base} top={top} turned={turned} />;
}

/** What the reader keeps from page to page: whether its timer turns the pages, and the end. */
interface Reading {
  pool: number;
  paused: boolean;
  setPaused: (p: boolean) => void;
  ended: boolean;
  setEnded: (e: boolean) => void;
}

/**
 * The comic reader (`?read=<pool>-<postId>`, DESIGN.md "Comics, part two"): the player on one
 * comic, a page at a time. The viewer's picture (pinch, sideways turns, a drag down to close) under
 * the player's chrome: the count in pages, the capsule (the Pages sheet), the artist with Follow,
 * Favorite, Post info, Quick settings and Share, Previous, Play and Next, and the bar. It starts
 * paused; playing, it turns a page each "Comic page time". After the last page, the end.
 */
function Reader({ base, top }: { base: Entry; top: Entry }) {
  const read = top.route.read!;
  // owner: "Start paused"
  const [paused, setPaused] = useState(true);
  const [ended, setEnded] = useState(false);
  useEffect(
    () => () => {
      chromeShown = true;
      noteTurn(0);
    },
    [],
  );
  const [first] = useState(read.page);
  const [turned, setTurned] = useState(false);
  if (!turned && read.page !== first) setTurned(true);
  const reading: Reading = { pool: read.pool, paused, setPaused, ended, setEnded };
  return <ViewerPage key={read.page} base={base} top={top} turned={turned} reading={reading} />;
}

function ViewerPage({ base, top, turned, reading }: { base: Entry; top: Entry; turned: boolean; reading?: Reading }) {
  const nav = getNav();
  const readId = reading ? idFrom(top.route.read!.page) : null;
  const id = reading ? (readId !== null ? postParam(readId) : String(top.route.read!.page)) : (top.route.view ?? "");
  const sheet = top.sheet;
  const { post, missing, rated, ibAsk } = useViewedPost(base, id);
  const ibMember = useIbMember();
  const [now] = useState(() => Date.now());
  const [controls, setControlsState] = useState(chromeShown);
  const setControls = (f: (c: boolean) => boolean) =>
    setControlsState((c) => {
      chromeShown = f(c);
      return chromeShown;
    });
  const [zoomed, setZoomed] = useState(false);
  // a page turned to was fetched and decoded beside this one: it is in at once, with no waiting place and no fade
  const [warmed0] = useState(() => !!post && mediaKind(post) !== "video" && isWarm(displayUrl(post, "sample")));
  const [loaded, setLoaded] = useState(warmed0);
  /** the picture would not come: the well stays, still, and the spinner goes */
  const [picFailed, setPicFailed] = useState(false);
  /** the picture was there when the viewer opened (the feed showed this file, or it was turned to): no waiting place at all */
  const [cached, setCached] = useState(warmed0);
  const arrived = useRef(warmed0);
  /** the full file, once the picture is zoomed past fit and it has loaded */
  const [sharp, setSharp] = useState(false);

  // Pred mode (src/state/pred.ts): the reader's own turns say nothing, as in Play
  useInFront(reading && !reading.paused ? "auto" : "viewer", post);
  useEffect(() => {
    if (zoomed) did("zoom", post);
  }, [zoomed]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => void nav.back();

  // ---- a comic (src/feed/comics.tsx): its pages, and the ones either side of this one --------
  const comic = useComic(post, reading?.pool ?? null);
  // where you stopped in this comic: the last page open here or in the viewer
  useEffect(() => {
    if (comic && post) setPlace(comic.pool.id, idNumber(post.id));
  }, [comic?.pool.id, post?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // a reader link to a post the comic doesn't list (edited, or the pool changed since): its first page
  const named = usePool(reading?.pool ?? null);
  const stray = !!named && named.post_ids.length > 0 && !named.post_ids.includes(Number(id));
  useEffect(() => {
    if (stray && named) nav.replace({ ...top.route, read: { pool: named.id, page: named.post_ids[0] } });
  }, [stray]); // eslint-disable-line react-hooks/exhaustive-deps
  const { list, waiting } = usePagesOf(comic);
  const ids = comic?.pool.post_ids;
  const at = ids && post ? ids.findIndex((n) => idFrom(n) === post.id) : -1;
  const blacklist = useStore(getPrefs().store, blacklistOf);
  const username = useStore(getSession().store, (s) => s.user?.name);
  const rules = parseBlacklist(blacklist);
  /** A page a turn can land on: not one e621 didn't send, hides from you, or your blacklist hides (unless shown once). */
  const turnable = (i: number) => {
    // until the pages are known, a turn could land on one your blacklist hides: wait for them
    if (!list) return false;
    const p = list[i];
    if (p === null) return false;
    if (p === undefined) return true; // its ask failed: the page itself says what it is
    return displayUrl(p, "sample") !== null && (revealed.has(p.id) || blacklistedBy(rules, p, { username }) === null);
  };
  /** A turn lands on page i, passes it, or waits for it (its hundred is still on its way). */
  const land = (i: number) => (waiting(i) ? ("wait" as const) : turnable(i));
  /** The page a turn goes to (+1 on, -1 back), past the ones it can't land on; END at either end, WAIT while the next isn't known. */
  const nearAt = (d: 1 | -1) => (ids ? stepFrom(ids.length, at, d, land) : END);
  const near = (d: 1 | -1) => {
    const i = nearAt(d);
    return i < 0 ? null : ids![i];
  };
  // The pages around this one are fetched and decoded before they're turned to (only ones a turn can
  // land on): two each way, and a third ahead the way the pages are turning. Held, so a turned-to
  // page is on screen in its first frame.
  const around = ids && list ? aroundOf(ids.length, at, lastTurn, land).map((i) => list[i]) : [];
  // (this page first, when it is one to show: held too, so a turn back to it is as quick)
  const warmed = [at >= 0 && list?.[at] && turnable(at) ? post : null, ...around].map((p) => (p ? (pageSrc(p) ?? "") : "")).join(" ");
  useEffect(() => {
    warmed.split(" ").forEach((src, k) => warm(src, k < 3));
  }, [warmed]);
  const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Go to a page in this viewer's place (Back still closes the viewer). */
  const goTo = (pid: number) => {
    const to = idFrom(pid);
    if (to === null) return;
    nav.replace(reading ? { ...top.route, read: { pool: reading.pool, page: pid } } : { ...top.route, view: postParam(to) });
  };
  const turning = useRef(false);
  const turnTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(turnTimer.current), []);
  // ---- the pages side by side: a track that carries this page and the ones either side ------------
  const track = useRef<HTMLDivElement>(null);
  const trackX = useRef(0);
  /** Move the track (this page and its neighbours) to x, at once or over `ms`. */
  const moveTrack = (x: number, ms = 0) => {
    trackX.current = x;
    const el = track.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ${TURN_EASE}` : "none";
    el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
  };
  /** One page's width and the dark between: how far a turn carries the track. */
  const span = () => (stage.current?.clientWidth ?? 0) + GAP;
  /** A drag that doesn't turn: the track goes back where it was. */
  const unturn = () => {
    if (trackX.current === 0) return;
    moveTrack(0, reducedMotion() ? 0 : settleMs(trackX.current, span(), 0, TURN_MS));
  };
  /**
   * Turn one page on (+1) or back (-1): the track carries this page off and the next one in, in one
   * motion from wherever the finger let go (`v`, its speed in px per ms; 0 for a key or a button), and
   * the page is the new one's once it has landed. The next page is on screen already, decoded: it
   * doesn't wait or fade in again.
   */
  const turn = (d: 1 | -1, v = 0) => {
    if (reading?.ended) {
      // Previous (←), or a drag to the right on the end, goes back to the last page; the end goes no further
      if (d === -1) reading.setEnded(false);
      unturn();
      return void paint(FIT, true);
    }
    const i = nearAt(d);
    // past the last page: the end (a comic does not loop, whatever Loop says)
    if (i === END && d === 1 && reading && list && !turning.current) {
      reading.setPaused(true);
      reading.setEnded(true);
      moveTrack(0);
      return void paint(FIT, true);
    }
    if (i < 0 || turning.current) {
      if (!turning.current) unturn();
      return void paint(FIT, true);
    }
    const pid = ids![i];
    noteTurn(d);
    const w = span();
    if (reducedMotion() || w <= GAP) return goTo(pid);
    turning.current = true;
    paint(FIT);
    const ms = settleMs(-d * w - trackX.current, w, v, TURN_MS);
    moveTrack(-d * w, ms);
    const landTurn = () => {
      // a Back on its way (✕, Esc, an edge swipe during the settle): the entry is still this one until it
      // lands, and a replace now would run onto the screen under it, opening the viewer again there
      if (getNav().leaving()) return void (turnTimer.current = setTimeout(landTurn, 50));
      // still this viewer's entry (not closed, no sheet opened over it meanwhile): turn
      if (getNav().current().key === top.key) return goTo(pid);
      turning.current = false;
      moveTrack(0);
    };
    turnTimer.current = setTimeout(landTurn, ms);
  };
  /** The pages either side, drawn beside this one (none while zoomed: nothing turns then). */
  const besideOf = (d: 1 | -1): Post | null => {
    if (!comic || zoomed || !list) return null;
    const i = nearAt(d);
    return i < 0 ? null : (list[i] ?? null);
  };

  // A video plays here since 2026-11-30 (DESIGN.md "A video: the viewer, the bar, the slideshow"):
  // the disc plays and pauses, the bar under the buttons seeks. The reader plays a comic's video page
  // by its own timer, and says so when a page can't be shown.
  const video = post !== null && mediaKind(post) === "video";
  const hidden =
    post !== null && (displayUrl(post, "sample") === null || (!revealed.has(post.id) && blacklistedBy(parseBlacklist(blacklist), post, { username }) !== null));
  // What the viewer can't show goes to the post's own page, which says why (a review, 2026-11-27:
  // these sat on a loader): a post e621 hides from you, one on your blacklist you haven't chosen to see.
  const away = !reading && post !== null && hidden;
  useEffect(() => {
    if (!away || !post) return;
    nav.replace({ screen: postScreen(post.id), play: null });
  }, [away]); // eslint-disable-line react-hooks/exhaustive-deps
  /** a video in the viewer (not the reader): the disc and the bar */
  const vid = video && !reading && !hidden;

  // Closing lands the feed on this post, as the player's close does.
  useLayoutEffect(
    () => () => {
      const now = getNav().current().route;
      if (now.view || now.play || now.read) return;
      const pid = paramId(id);
      // an Inkbunny page lands on its submission's card
      const y = pid === null ? null : revealY(base.key, cardId(pid));
      if (y !== null) setLockedY(y);
    },
    [base.key, id],
  );

  // ---- the picture's place ---------------------------------------------------
  const stage = useRef<HTMLDivElement>(null);
  const pic = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  // a picture already there when it is drawn (a feed showed this file: cached) has none of the waiting; decided once, at mount
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    img.current = el;
    if (el?.complete && el.naturalWidth > 0 && !arrived.current) {
      arrived.current = true;
      setLoaded(true);
      setCached(true);
    }
  }, []);
  const view = useRef<View>(FIT);
  /** the picture's (or the video's) box at fit, for keeping a zoomed picture over the screen */
  const fitBox = () => {
    const st = stage.current?.getBoundingClientRect();
    const nw = img.current?.naturalWidth || clip.current?.videoWidth || 0;
    const nh = img.current?.naturalHeight || clip.current?.videoHeight || 0;
    if (!st || !nw || !nh) return { w: st?.width ?? 0, h: st?.height ?? 0, W: st?.width ?? 0, H: st?.height ?? 0 };
    const k = Math.min(st.width / nw, st.height / nh);
    return { w: nw * k, h: nh * k, W: st.width, H: st.height };
  };
  const clamp = (v: View): View => {
    const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
    const { w, h, W, H } = fitBox();
    const mx = Math.max(0, (w * s - W) / 2);
    const my = Math.max(0, (h * s - H) / 2);
    return { s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  const paint = (v: View, animate = false, drop = 0) => {
    view.current = v;
    const el = pic.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${ZOOM_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : "none";
    el.style.transform = `translate(${v.x}px, ${v.y + drop}px) scale(${v.s})`;
    // the room fades as the picture is dragged down, so the feed it came from shows through
    stage.current?.parentElement?.style.setProperty("--drop", String(Math.min(1, Math.abs(drop) / (CLOSE_PX * 2.5))));
    const z = v.s > 1.01;
    setZoomed(z);
    if (z) setSharp(true);
  };
  /** Zoom to `s` keeping the screen point (cx, cy), from the stage's centre, where it is. */
  const zoomAt = (s: number, cx: number, cy: number, animate: boolean) => {
    // the wheel, the keys and a double tap all wait for the real picture (a video has none to wait for)
    if (!video && !loaded) return;
    // a page on its way off isn't zoomed: the one coming in would leave the track (it holds no pages beside while zoomed)
    if (turning.current) return;
    const v = view.current;
    const k = Math.min(MAX_ZOOM, Math.max(1, s)) / v.s;
    paint(clamp({ s: v.s * k, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }), animate);
  };
  const fromCentre = (clientX: number, clientY: number) => {
    const r = stage.current!.getBoundingClientRect();
    return [clientX - r.left - r.width / 2, clientY - r.top - r.height / 2] as const;
  };
  // ---- the reader's timer (DESIGN.md "Comics, part two", Its time) -------------------------------
  const playback = useStore(getPrefs().store, (p) => p.playback);
  const [burst, setBurst] = useState(0);
  const [videoSec, setVideoSec] = useState<number | null>(null);
  const pageMs = useMemo(() => {
    const ms = (playback.comicPageSec ?? 20) * 1000;
    // a video page plays to its end, by the player's video rules
    if (!post || !video) return ms;
    const len = videoSec ?? post.files.meta.duration ?? 0;
    const cap = playback.videoMaxSec > 0 ? playback.videoMaxSec : Infinity;
    return Math.max(ms, Math.min(len, cap) * 1000);
  }, [playback.comicPageSec, playback.videoMaxSec, post, video, videoSec]);
  // it waits while a sheet is open, while the page is zoomed, and at the end
  const running = !!reading && loaded && !reading.paused && !reading.ended && sheet === null && !zoomed && !hidden;
  // The time this page has played, as the bar counts it: a new page time (or a video's length, known
  // once it loads) moves the end, not where it is. A page's round starts again when its time is up, on
  // "Read again", or when the end is left (a review, 2026-11-28: the end came straight back).
  const spent = useRef(0);
  const [round, setRound] = useState(0);
  const restart = () => {
    spent.current = 0;
    setRound((r) => r + 1);
  };
  const onPageDone = useEffectEvent(() => {
    restart();
    turn(1);
  });
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    let done = false;
    const t = setTimeout(() => {
      done = true;
      onPageDone();
    }, Math.max(0, pageMs - spent.current));
    return () => {
      clearTimeout(t);
      // the page's time ran out: its round starts again from nothing
      if (!done) spent.current += Date.now() - started;
    };
  }, [running, pageMs, round]);
  // a video page plays only while the page's time runs (paused, under a sheet, zoomed or at the end, it waits)
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = clip.current;
    if (!v || !reading) return;
    if (running) void v.play().catch(() => {});
    else v.pause();
  }, [running, loaded]); // eslint-disable-line react-hooks/exhaustive-deps -- `reading` is this page's for its life
  const bar = useRef<HTMLDivElement>(null);

  // ---- a video in the viewer (DESIGN.md "A video: the viewer, the bar, the slideshow") -------------
  // It carries on from the moment its card had reached, with sound as the card's mute says (a link or
  // a reload: as Settings' "Mute videos" says).
  const [handed] = useState(() => {
    const pid = paramId(id);
    return pid === null ? null : videoHanded(pid);
  });
  useEffect(() => {
    const pid = paramId(id);
    if (pid !== null) dropVideoHand(pid);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- this page's post
  const [muted, setMuted] = useState(() => handed?.muted ?? getPrefs().store.get().playback.videoMuted);
  const [playing, setPlaying] = useState(false);
  /** no data for 400 ms: the disc holds the spinner */
  const [waitLong, setWaitLong] = useState(false);
  const [failed, setFailed] = useState(false);
  /** a fresh <video> for each try after a failure */
  const [tries, setTries] = useState(0);
  /** the bar is under a finger: everything else leaves */
  const [scrub, setScrub] = useState(false);
  const scrubbing = useRef(false);
  const waitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waitTimer.current), []);
  const waitStart = () => {
    clearTimeout(waitTimer.current);
    waitTimer.current = setTimeout(() => setWaitLong(true), VIDEO_WAIT_MS);
  };
  const waitEnd = () => {
    clearTimeout(waitTimer.current);
    setWaitLong(false);
  };
  /** Try again had focus: the fresh bar's Play takes it (the bar starts afresh with each try). */
  const refocusPlay = useRef(false);
  const retry = () => {
    refocusPlay.current = !!document.activeElement?.matches("[data-testid=video-play]");
    setFailed(false);
    setPlaying(false);
    setTries((t) => t + 1);
  };
  useEffect(() => {
    if (!refocusPlay.current) return;
    refocusPlay.current = false;
    box.current?.querySelector<HTMLElement>("[data-testid=video-play]")?.focus();
  }, [tries]);
  const togglePlay = () => {
    if (failed) return retry();
    const v = clip.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };
  /** Played or paused by anything but the Play button (a double tap, a click, Space): the disc flashes
   * what it now does, for 0.7 s. */
  const [flash, setFlash] = useState<{ play: boolean; n: number } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  const showFlash = (on: boolean) => {
    // (the spinner holds the middle while it waits)
    if (waitLong) return;
    setFlash((f) => ({ play: on, n: (f?.n ?? 0) + 1 }));
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };
  const togglePlayFlash = () => {
    const v = clip.current;
    if (failed || !v) return togglePlay();
    // Play flashes once it really plays (a refused play() stays paused, and says nothing)
    if (v.paused)
      void v
        .play()
        .then(() => showFlash(true))
        .catch(() => {});
    else {
      v.pause();
      showFlash(false);
    }
  };
  /** After a double tap, a click or Space: the buttons, and their timer by what the video now does. */
  const pokeVideo = () => {
    setControls(() => true);
    const v = clip.current;
    stepAside(!!v && !v.paused);
  };
  /** Mute is the app's one setting (Settings › Slideshow, "Mute videos"). */
  const mute = () => {
    const m = !muted;
    setMuted(m);
    getPrefs().setPlayback({ ...getPrefs().store.get().playback, videoMuted: m });
  };
  const videoFailed = () => {
    waitEnd();
    setFailed(true);
    // (its <video> goes, with no pause event)
    setPlaying(false);
    if (!post) return;
    const url = siteOf(post.id) === "ib" ? ibPageUrl(submissionOf(post.id)) : postPageUrl(e6Number(post.id));
    // the failed Save's toast, with other words (straight from the tap on Open, so no browser blocks the tab)
    toast("Couldn't play this video", {
      description: `Open it on ${siteName(siteOf(post.id))} instead`,
      icon: <CircleAlert data-tone="danger" />,
      ...actionLook(),
      action: act("Open", () => void window.open(url, "_blank", "noopener")),
    });
  };
  const onScrub = (on: boolean) => {
    scrubbing.current = on;
    setScrub(on);
    if (on) clearTimeout(hideTimer.current);
  };

  // while it plays, the buttons step aside after 2.5 s, as in the player; a tap brings them back
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovering = useRef(false);
  /** Keyboard focus on one of the buttons (or the bar) keeps them in sight (a click's focus doesn't). */
  const focusInside = () => {
    const a = document.activeElement;
    return !!a && !!box.current?.querySelector(".player-chrome")?.contains(a) && a.matches(":focus-visible");
  };
  /** The buttons come back (a move, a key, a tap) and, while it plays, step aside again after 2.5 s. */
  const stepAside = (playing: boolean) => {
    clearTimeout(hideTimer.current);
    if (playing)
      hideTimer.current = setTimeout(() => {
        // `hovering` can outlive the pointer (a leave missed while the bar re-rendered under it): ask the page, and forget a stale one
        if (hovering.current && !box.current?.querySelector(".player-bottom:hover")) hovering.current = false;
        if (!hovering.current && !scrubbing.current && !focusInside()) setControls(() => false);
      }, HIDE_CONTROLS_MS);
  };
  // the pointer over the bottom row keeps it (a mouse's or a pen's: a finger's tap would hold it for ever)
  const hover = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch") hovering.current = true;
  };
  const unhover = () => {
    hovering.current = false;
  };
  const poke = () => {
    if (!reading && !vid) return;
    setControls(() => true);
    stepAside(reading ? !reading.paused : playing);
  };
  const play = (on: boolean) => {
    if (!reading) return;
    reading.setPaused(!on);
    setControls(() => true);
    stepAside(on);
  };
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  /** "Read again": page 1 (the first there is to read), paused. */
  const again = () => {
    if (!reading || !ids) return;
    reading.setPaused(true);
    reading.setEnded(false);
    restart();
    const i = ids.findIndex((_, k) => turnable(k));
    if (i >= 0 && (!post || idFrom(ids[i]) !== post.id)) goTo(ids[i]);
  };
  const shareIt = () => post && void sharePost(post);
  // full screen, as the player has it (on a computer: its button, and F)
  const [fullscreen, setFullscreen] = useState(false);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => toast.error("Fullscreen isn't allowed here"));
  };
  useEffect(() => {
    if (!reading) return;
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    onChange();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [!!reading]); // eslint-disable-line react-hooks/exhaustive-deps
  // a drag to the right on the end goes back to the last page, as a turn back does
  const endFrom = useRef<number | null>(null);
  const endDown = (e: React.PointerEvent) => {
    endFrom.current = e.target === e.currentTarget || !(e.target as Element).closest("button") ? e.clientX : null;
  };
  const endUp = (e: React.PointerEvent) => {
    if (endFrom.current !== null && e.clientX - endFrom.current > TURN_PX) turn(-1);
    endFrom.current = null;
  };

  // ---- hands -------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: "one"; x: number; y: number; v: View; moved: boolean; axis: "down" | "pan" | "turn" | "none" | null; t: number; seen: { x: number; t: number }[] }
    | { kind: "pinch"; d: number; mx: number; my: number; v: View }
    | null
  >(null);
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tapTimer.current), []);
  const two = () => {
    const [a, b] = [...pointers.current.values()];
    const [mx, my] = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx, my };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    // a page on its way off answers nothing until the next one is in
    if (turning.current) return;
    if (e.pointerType === "touch" && e.clientX < EDGE_PX && pointers.current.size === 0) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    // pinch and double tap wait for the real picture (a video has none to wait for)
    if (pointers.current.size === 2) {
      // a second finger on a page being dragged sideways: the turn is let go, and the pinch begins
      if (gesture.current?.kind === "one" && gesture.current.axis === "turn") unturn();
      gesture.current = video || loaded ? { kind: "pinch", ...two(), v: view.current } : null;
    } else if (pointers.current.size === 1)
      gesture.current = { kind: "one", x: e.clientX, y: e.clientY, v: view.current, moved: false, axis: null, t: e.timeStamp, seen: [{ x: e.clientX, t: e.timeStamp }] };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // a page turned under the finger (the reader's timer, a key): the finger is let go, or it would pull the track back
    if (turning.current) gesture.current = null;
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const { d, mx, my } = two();
      const s = Math.min(MAX_ZOOM, Math.max(1, (g.v.s * d) / g.d));
      const k = s / g.v.s;
      paint(clamp({ s, x: mx - (g.mx - g.v.x) * k, y: my - (g.my - g.v.y) * k }));
      return;
    }
    if (g.kind !== "one") return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    // the last of the finger's way, for how fast it was going when it let go
    g.seen.push({ x: e.clientX, t: e.timeStamp });
    while (g.seen.length > 1 && e.timeStamp - g.seen[0].t > 100) g.seen.shift();
    if (!g.moved && Math.hypot(dx, dy) < 8) return;
    g.moved = true;
    // a mouse never drags the viewer shut: Esc and ✕ do that on a computer
    // a comic's page turns with a sideways drag; a mouse turns it too
    g.axis ??=
      g.v.s > 1.01
        ? "pan"
        : comic && Math.abs(dx) > Math.abs(dy)
          ? "turn"
          : e.pointerType !== "mouse" && dy > 0 && Math.abs(dy) > Math.abs(dx)
            ? "down"
            : "none";
    if (g.axis === "pan") paint(clamp({ s: g.v.s, x: g.v.x + dx, y: g.v.y + dy }));
    else if (g.axis === "down") paint(FIT, false, Math.max(0, dy));
    // the page and the one coming in move with the finger; no page that way: it holds back, a third of the finger's travel
    else if (g.axis === "turn") moveTrack(nearAt(dx < 0 ? 1 : -1) < 0 ? dx / 3 : dx);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    // (as on a move: a page turned under the finger isn't turned back, or on again, by its letting go)
    if (turning.current) gesture.current = null;
    const g = gesture.current;
    // a second finger that landed before the picture was in gave the gesture up: the last finger up puts the picture back
    if (!g && pointers.current.size === 0) paint(FIT, true);
    if (g?.kind === "pinch") {
      // the finger left on the glass carries on as a pan from here
      const [rest] = [...pointers.current.values()];
      gesture.current = rest ? { kind: "one", x: rest.x, y: rest.y, v: view.current, moved: true, axis: "pan", t: 0, seen: [] } : null;
      if (view.current.s < 1.01) paint(FIT, true);
      return;
    }
    gesture.current = null;
    if (!g || g.kind !== "one") return;
    const dy = e.clientY - g.y;
    if (g.axis === "down") {
      if (dy > CLOSE_PX) close();
      else paint(FIT, true);
      return;
    }
    if (g.axis === "turn") {
      const dx = e.clientX - g.x;
      // how fast the finger was going as it let go: a flick turns short of the distance
      const v = releaseSpeed(g.seen, { x: e.clientX, t: e.timeStamp });
      if (turnsOn(dx, v, TURN_PX, FLING_PX, FLING)) turn(dx < 0 ? 1 : -1, v);
      else unturn();
      return;
    }
    if (g.moved) return;
    // A tap shows or hides the buttons; a double tap zooms to 2.5 at the point, or back to fit.
    const t = e.timeStamp;
    if (t - lastTap.current < DOUBLE_TAP_MS) {
      clearTimeout(tapTimer.current);
      lastTap.current = 0;
      if (reading) {
        // as in the player: a double tap favorites (never un-favorites), and opens nothing in Reading only
        if (post && opensInstead(post)) return;
        if (post && heartPops(post)) setBurst((b) => b + 1);
        if (post && !favedOf(getFavs().store.get(), post)) {
          if (heartLands(post)) getGoo().addFav(heartOf(post).id);
          getFavs().toggle(post);
        }
        return;
      }
      // a video plays or pauses (owner: "Play / pause"); it zooms by pinch only
      if (vid) return togglePlayFlash();
      if (view.current.s > 1.01) paint(FIT, true);
      else if (loaded) zoomAt(TAP_ZOOM, ...fromCentre(e.clientX, e.clientY), true);
      return;
    }
    lastTap.current = t;
    const mouse = e.pointerType === "mouse";
    tapTimer.current = setTimeout(() => {
      // on a computer a click on the video plays or pauses it
      if (vid && mouse) {
        togglePlayFlash();
        return pokeVideo();
      }
      const shown = !controls;
      setControls(() => shown);
      // shown again while it plays: they step aside again in 2.5 s
      if (reading) stepAside(shown && !reading.paused);
      else if (vid) stepAside(shown && playing);
    }, DOUBLE_TAP_MS);
  };
  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (turning.current) gesture.current = null;
    if (gesture.current?.kind === "one" && gesture.current.axis === "down") paint(FIT, true);
    if (gesture.current?.kind === "one" && gesture.current.axis === "turn") unturn();
    gesture.current = null;
  };
  // the wheel zooms at the pointer (a computer); a native listener, so it can stop the page's scroll
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(view.current.s * Math.exp(-e.deltaY * 0.0025), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // ---- buttons ------------------------------------------------------------------
  const favs = getFavs();
  const faved = useStore(favs.store, (s) => (post ? favedOf(s, post) : false));
  const favLabel = useStore(favs.store, (s) => (post ? heartLabelCount(s, post) : 0));
  const toggleFav = () => {
    if (!post) return;
    if (!favedOf(favs.store.get(), post) && heartLands(post)) {
      getGoo().addFav(heartOf(post).id);
      turnMark(document.querySelector(".viewer .player-who .mark"));
    }
    favs.toggle(post);
  };
  const by = post ? (artists(post)[0] ?? null) : null;
  /** Save (src/player/save.ts): the share sheet on a phone, a download on a computer. */
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!post || saving) return;
    setSaving(true);
    const r = await savePost(post, by).finally(() => setSaving(false));
    // DESIGN.md, the viewer's Save: two-line toasts; the failed one offers "Open" (6 s, with the ring)
    if (r === "shared" || r === "downloaded") didKeep("save", post);
    if (r === "again") toast(video ? "The video is ready" : "The picture is ready", { description: "Tap Save again", icon: <Download /> });
    else if (r === "failed") {
      const url = fullUrl(post);
      toast("Couldn't save it here", {
        description: video ? "Open the full video instead" : "Open the full picture instead",
        icon: <CircleAlert data-tone="danger" />,
        // straight from the tap on Open, so no browser blocks the tab
        ...(url && { ...actionLook(), action: act("Open", () => void window.open(url, "_blank", "noopener")) }),
      });
    }
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (sheet && e.key !== "Escape") return;
    if (vid) {
      // (Space on a focused button is that button's own; on the track it plays and pauses)
      if (e.key === " " && !(e.target as Element | null)?.closest?.("button")) {
        e.preventDefault();
        togglePlayFlash();
        return pokeVideo();
      }
      if (e.key === "m" || e.key === "M") {
        mute();
        return poke();
      }
      if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        seekBy(clip.current, e.key === "ArrowLeft" ? -SEEK_STEP_SEC : SEEK_STEP_SEC);
        return poke();
      }
    }
    if (reading) {
      // the player's keys (UX §8), with ← → turning the page
      if (e.key === " ") {
        e.preventDefault();
        return play(reading.paused);
      }
      if (e.key === "s" || e.key === "S") return nav.openSheet("player-settings");
      if (e.key === "f" || e.key === "F") return toggleFullscreen();
    }
    switch (e.key) {
      case "Escape":
        if (!sheet) close();
        break;
      case "l":
      case "L":
        toggleFav();
        break;
      case "i":
      case "I":
        if (post) nav.openSheet("player-info");
        break;
      case "+":
      case "=":
        zoomAt(view.current.s * 1.5, 0, 0, true);
        break;
      case "-":
        zoomAt(view.current.s / 1.5, 0, 0, true);
        break;
      case "0":
        paint(FIT, true);
        break;
      // a comic's pages (on a computer, beside the two glass buttons)
      case "ArrowRight":
        if (comic && view.current.s <= 1.01) turn(1);
        if (reading) poke();
        break;
      case "ArrowLeft":
        if (comic && view.current.s <= 1.01) turn(-1);
        if (reading) poke();
        break;
    }
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Focus the viewer when it opens, as the player does, so keys and screen readers land here.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);

  const src = post ? displayUrl(post, "sample") : null;
  // the full file (an Inkbunny post's `ib.full`, not its screen file): only a zoomed picture loads it
  const full = post ? fullUrl(post) : null;
  // paused, the reader keeps its buttons, as the player does; so does a paused video, and one being dragged
  const showControls = (controls || !!reading?.paused || (vid && scrub)) && !zoomed;
  const poster = post?.files.sample.jpg ?? post?.files.preview.jpg ?? undefined;

  const ended = !!reading?.ended;
  // the end's way back: to the slide the reader was opened from, or to the comic's page
  const backTo = top.route.play ? "Back to the slideshow" : comic ? `Back to ${comic.name}` : "Back";

  return (
    <div
      ref={box}
      className={reading ? "player viewer reader" : "player viewer"}
      role="dialog"
      aria-modal="true"
      aria-label={reading ? "Comic" : video ? "Video" : "Picture"}
      tabIndex={-1}
      data-controls={showControls || undefined}
      data-info={sheet === "player-info" || undefined}
      data-testid={reading ? "reader" : "viewer"}
      data-post-id={post?.id}
      data-zoomed={zoomed || undefined}
      data-comic={comic ? "" : undefined}
      data-turned={turned || undefined}
      data-pages={list ? "" : undefined}
      data-ended={ended || undefined}
      data-paused={reading ? reading.paused || undefined : undefined}
      data-video={vid || undefined}
      data-scrub={scrub || undefined}
      // a mouse or a pen: a tap's compatibility mouse events would bring the buttons back after a double tap
      onPointerMove={reading || vid ? (e) => e.pointerType !== "touch" && poke() : undefined}
    >
      <div
        ref={stage}
        className="player-stage viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        data-testid="viewer-stage"
      >
        <div ref={track} className="viewer-track">
          {post && src && !hidden && (
            <div ref={pic} className="viewer-pic" data-testid="viewer-pic">
              {/* the picture's waiting place (DESIGN.md "The viewer's waiting picture"): its own shape, in Well wearing the band; the
                  small file fills it, blurred, once it has come; the real picture fades in over it (it sits first, so it is under) */}
              {!video && !vid && !cached && <PicturePlace post={post} real={src} failed={picFailed} done={loaded} after={reducedMotion() ? 0 : 240} />}
              {/* eslint-disable @next/next/no-img-element -- e621's CDN, shown as is */}
              {vid && failed ? (
                poster && <img src={poster} alt="" draggable={false} className="video-failed" data-testid="video-failed" />
              ) : vid ? (
                <video
                  key={tries}
                  ref={clip}
                  src={src}
                  poster={poster}
                  playsInline
                  loop
                  autoPlay
                  muted={muted}
                  onLoadStart={waitStart}
                  onLoadedMetadata={(e) => {
                    // from the card's moment (the first try only: a retry starts where it can)
                    const v = e.currentTarget;
                    if (handed && handed.time > 0 && tries === 0) v.currentTime = Number.isFinite(v.duration) ? Math.min(handed.time, v.duration) : handed.time;
                  }}
                  onLoadedData={() => {
                    setLoaded(true);
                    waitEnd();
                  }}
                  onWaiting={waitStart}
                  onCanPlay={waitEnd}
                  onSeeked={waitEnd}
                  onPlaying={() => {
                    waitEnd();
                    setPlaying(true);
                  }}
                  // the buttons leave 2.5 s after it starts playing (`play`, not `playing`: a loop's
                  // seek back to the start fires `playing` again, and would keep them up for ever)
                  // (shown or hidden, they stay as they are: a double tap leaves them alone)
                  onPlay={() => {
                    if (!scrubbing.current) stepAside(true);
                  }}
                  onPause={() => {
                    setPlaying(false);
                    waitEnd();
                    // paused, they don't leave by themselves
                    clearTimeout(hideTimer.current);
                  }}
                  onError={videoFailed}
                  data-testid="viewer-video"
                />
              ) : video ? (
                <video
                  ref={clip}
                  src={src}
                  playsInline
                  loop
                  muted={playback.videoMuted}
                  onLoadedMetadata={(e) => setVideoSec(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)}
                  onLoadedData={() => setLoaded(true)}
                />
              ) : (
                <img
                  ref={imgRef}
                  src={src}
                  alt=""
                  draggable={false}
                  style={loaded ? undefined : { opacity: 0 }}
                  onLoad={(e) => {
                    if (arrived.current) return;
                    arrived.current = true;
                    const el = e.currentTarget;
                    const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
                    // once decoded it comes in over the small file in 240 ms; reduced motion: at once
                    void el.decode().catch(() => {}).then(() => {
                      if (!still) el.setAttribute("data-pic-in", "");
                      setLoaded(true);
                    });
                  }}
                  onError={() => setPicFailed(true)}
                />
              )}
              {!video && sharp && full && full !== src && <img src={full} alt="" draggable={false} className="viewer-sharp" onLoad={(e) => e.currentTarget.setAttribute("data-in", "")} />}
              {/* eslint-enable @next/next/no-img-element */}
            </div>
          )}
          {/* the pages either side, after this one so it stays the stage's first picture */}
          {([-1, 1] as const).map((d) => {
            const p = besideOf(d);
            return p && <Beside key={String(p.id)} post={p} side={d} />;
          })}
        </div>
      </div>
      {post && video && !loaded && !picFailed && !hidden && !ended && !vid && (
        <div className="player-center">
          <Loader step={{ phase: "media" }} size="md" bare delayMs={600} label="Loading video" icons={[ImageIcon]} />
        </div>
      )}
      {vid && !failed && (waitLong || flash) && (
        // the disc is a sign, never a button: a tap on it is a tap on the video
        <div className="player-center">
          {waitLong ? (
            <div className="video-disc" role="status" aria-label="Loading" data-wait="" data-testid="video-disc">
              <span className="video-spin" aria-hidden />
            </div>
          ) : (
            flash && (
              <div key={flash.n} className="video-disc" aria-hidden data-flash={flash.play ? "play" : "pause"} data-testid="video-disc">
                {flash.play ? <Play className="solid" data-play="" /> : <Pause className="solid" />}
              </div>
            )
          )}
        </div>
      )}
      {reading && post && hidden && !ended && (
        <div className="player-center">
          <p className="player-note" data-testid="reader-hidden">
            <EyeOff aria-hidden />
            {displayUrl(post, "sample") !== null
              ? "This page is on your blacklist"
              : siteOf(post.id) === "ib"
                ? ibBlockedWords(post.ib?.blocked, "page", ibMember)
                : `${siteName(siteOf(post.id))} doesn't show this page here`}
          </p>
        </div>
      )}
      {!post && (
        <div className="player-center">
          {ibAsk ? (
            <IbAskFailed sub={ibAsk.sub} error={ibAsk.error} auto={ibAsk.auto} onRetry={ibAsk.retry} onNow={ibAsk.retryNow} />
          ) : rated && paramId(id) !== null ? (
            <IbRatedOut sub={submissionOf(paramId(id)!)} />
          ) : missing && paramId(id) !== null && siteOf(paramId(id)!) === "ib" ? (
            <IbMissing sub={submissionOf(paramId(id)!)} />
          ) : missing ? (
            <p className="player-note">No post #{id} on e621</p>
          ) : (
            <Loader step={null} label="Finding the post" detail={`#${id}`} />
          )}
        </div>
      )}
      {burst > 0 && <Heart key={burst} className="heart-burst player-burst" aria-hidden />}
      {ended && comic && (
        <div className="comic-end" data-testid="comic-end" onPointerDown={endDown} onPointerUp={endUp}>
          <Goo mood="wave" size={112} />
          <b>The end</b>
          <small>
            {comic.name} · {comic.total} {comic.total === 1 ? "page" : "pages"}
          </small>
          <div className="comic-end-acts">
            <button type="button" className="glass-btn" onClick={again} data-testid="comic-again">
              <RefreshCw aria-hidden />
              Read again
            </button>
            <button type="button" className="glass-btn" onClick={close} data-testid="comic-end-back">
              {backTo}
            </button>
          </div>
        </div>
      )}

      <div
        className="player-chrome"
        aria-hidden={!(showControls || ended) || undefined}
        data-testid="controls"
        data-visible={showControls || ended}
        // a Tab into them brings them back, and they stay while it is there
        onFocus={(e) => {
          if (vid && e.target.matches(":focus-visible")) poke();
        }}
      >
        <div className="player-top">
          <button type="button" className="art-circle" aria-label="Close" onClick={close} data-testid="viewer-close">
            <X aria-hidden />
          </button>
          {comic && (
            <span className="count-pill" data-testid="viewer-count">
              {comic.page} / {comic.total}
            </span>
          )}
          {reading && (
            <button type="button" className="art-circle player-desktop" aria-label="Toggle fullscreen" onClick={toggleFullscreen} data-testid="reader-fullscreen">
              {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
            </button>
          )}
        </div>
        {comic && !reading && (
          <>
            <button type="button" className="art-circle viewer-turn" data-side="l" aria-label="Previous page" disabled={near(-1) === null} onClick={() => turn(-1)} data-testid="viewer-prev">
              <ChevronLeft aria-hidden />
            </button>
            <button type="button" className="art-circle viewer-turn" data-side="r" aria-label="Next page" disabled={near(1) === null} onClick={() => turn(1)} data-testid="viewer-next">
              <ChevronRight aria-hidden />
            </button>
          </>
        )}
        {post && reading && !ended && (
          <div className="player-bottom" onPointerEnter={hover} onPointerLeave={unhover}>
            <div className="player-lead">
              {comic && <ComicBar comic={comic} up />}
              <div className="player-who">
                <Avatar seed={by ?? `post:${post.id}`} photo={post.ib?.icon} className="post-avatar" />
                <span className="player-idn">
                  <span className="post-name">{by && post ? artistLabel(post, by) : "unknown artist"}</span>
                  <span className="post-time">
                    <SiteWord post={post} />
                    {ago(post.created_at, now)} · <PostIdWords post={post} pageWords={false} />
                  </span>
                </span>
                {/* no Follow pill on an Inkbunny post (UX §15) */}
                {by && siteOf(post.id) === "e6" && <FollowPill key={by} name={by} art />}
              </div>
            </div>
            <div className="player-rail">
              <button
                type="button"
                className="art-circle"
                aria-label={`Favorite, ${compact(favLabel)}`}
                aria-pressed={faved}
                data-on={faved || undefined}
                onClick={toggleFav}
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
                data-testid="info-button"
              >
                <Info aria-hidden />
              </button>
              <button type="button" className="art-circle" aria-label="Slideshow settings" onClick={() => nav.openSheet("player-settings")} data-testid="quick-settings-button">
                <SlidersHorizontal aria-hidden />
              </button>
              <button type="button" className="art-circle" aria-label="Share" onClick={shareIt} data-testid="share-button">
                <Share aria-hidden />
              </button>
            </div>
            <div className="player-transport">
              <button type="button" className="art-circle" aria-label="Previous" onClick={() => turn(-1)} disabled={near(-1) === null} data-testid="reader-prev">
                <SkipBack aria-hidden className="solid" />
              </button>
              <button type="button" className="player-play" aria-label={reading.paused ? "Play" : "Pause"} onClick={() => play(reading.paused)} data-testid="pause-button">
                {reading.paused ? <Play aria-hidden /> : <Pause aria-hidden />}
              </button>
              <button type="button" className="art-circle" aria-label="Next" onClick={() => turn(1)} disabled={!list} data-testid="reader-next">
                <SkipForward aria-hidden className="solid" />
              </button>
            </div>
            <div className="player-bar">
              <div className="player-progress">
                {loaded && !hidden && (
                  <div
                    key={round}
                    ref={bar}
                    className="progress-bar"
                    data-testid="progress"
                    style={{ animationDuration: `${pageMs}ms`, animationPlayState: running ? "running" : "paused" }}
                  />
                )}
              </div>
              <TimeLeft bar={bar} />
            </div>
          </div>
        )}
        {post && !reading && (
          <div className="player-bottom" onPointerEnter={hover} onPointerLeave={unhover}>
            {comic && <ComicBar comic={comic} />}
            <button
              type="button"
              className="player-who viewer-who"
              onClick={() => by && nav.push({ screen: artistScreen(siteOf(post.id), by), play: null })}
              disabled={!by}
              data-testid="viewer-artist"
            >
              <Avatar seed={by ?? `post:${post.id}`} photo={post.ib?.icon} className="post-avatar" />
              <span className="player-idn">
                <span className="post-name">
                  <span className="viewer-name">{by && post ? artistLabel(post, by) : "unknown artist"}</span>
                  {by && <ChevronRight aria-hidden className="viewer-chev" />}
                </span>
                <span className="post-time">
                  <SiteWord post={post} />
                  {ago(post.created_at, now)} · <PostIdWords post={post} pageWords={false} />
                </span>
              </span>
            </button>
            <div className="player-rail">
              <button
                type="button"
                className="art-circle"
                aria-label={`Favorite, ${compact(favLabel)}`}
                aria-pressed={faved}
                data-on={faved || undefined}
                onClick={toggleFav}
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
                data-testid="info-button"
              >
                <Info aria-hidden />
              </button>
              <button type="button" className="art-circle" aria-label="Share" onClick={() => void sharePost(post)} data-testid="share-button">
                <Share aria-hidden />
              </button>
              <button
                type="button"
                className="art-circle"
                aria-label={video ? "Save video" : "Save"}
                aria-busy={saving || undefined}
                onClick={() => void save()}
                data-testid="save-button"
              >
                <Download aria-hidden />
              </button>
            </div>
            {vid && (
              <VideoBar
                key={tries}
                find={() => clip.current}
                muted={muted}
                onMute={mute}
                onScrub={onScrub}
                length={post.files.meta.duration}
                play={{ playing, failed, onToggle: togglePlay }}
              />
            )}
          </div>
        )}
      </div>

      {sheet === "player-info" && post && <PlayerInfoSheet post={post} base={base} />}
      {reading && (sheet === "player-settings" || sheet === "player-quality" || sheet === "player-comic-time") && (
        <QuickSettingsSheet base={base} playback={playback} picking={sheet === "player-quality"} pickingComic={sheet === "player-comic-time"} />
      )}
      {reading && sheet === "player-quality" && <QualitySheet base={base} playback={playback} />}
      {reading && sheet === "player-comic-time" && <ComicTimeSheet playback={playback} />}
      {sheet === "comic-pages" && post && comic && (
        <PagesSheet
          comic={comic}
          post={post}
          onPage={(pid) =>
            void nav.back().then(() => {
              reading?.setEnded(false);
              if (idFrom(pid) !== post.id) goTo(pid);
            })
          }
        />
      )}
    </div>
  );
}

/**
 * A page beside the one on screen (the one before or after it in a comic), drawn where a turn brings it
 * in: the finger carries it with the page, so it is seen coming. Its picture was asked for ahead (`warm`);
 * until it is in, its waiting place stands there, the small file blurred, as the page's own would.
 */
function Beside({ post, side }: { post: Post; side: 1 | -1 }) {
  const src = pageSrc(post);
  const [loaded, setLoaded] = useState(() => isWarm(src));
  const [cached] = useState(loaded);
  if (!src) return null;
  return (
    <div
      className="viewer-pic viewer-beside"
      data-testid="viewer-beside"
      data-side={side < 0 ? "prev" : "next"}
      data-post-id={post.id}
      aria-hidden
      style={{ transform: `translate3d(calc(${side * 100}% + ${side * GAP}px), 0, 0)` }}
    >
      {!cached && <PicturePlace post={post} real={src} done={loaded} after={0} beside />}
      {/* eslint-disable-next-line @next/next/no-img-element -- e621's CDN, shown as is */}
      <img
        src={src}
        alt=""
        draggable={false}
        style={loaded ? undefined : { opacity: 0 }}
        ref={(el) => {
          if (el?.complete && el.naturalWidth > 0 && !loaded) setLoaded(true);
        }}
        onLoad={(e) => void e.currentTarget.decode().catch(() => {}).then(() => setLoaded(true))}
      />
    </div>
  );
}
