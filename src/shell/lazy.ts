"use client";

/**
 * Screens that aren't on show at first load come in their own chunks, so a cold load of
 * /following stays inside the JS budget (ENGINEERING.md §5). They're fetched once the first feed
 * pictures are in and the browser is idle, so a tap rarely waits and they never race the first pictures.
 */
import { lazy, useSyncExternalStore, type ComponentType } from "react";
import { getIbFlags } from "@/state/ibFlags";

const feedScreens = () => import("@/screens/FeedScreens");
const searchScreen = () => import("@/screens/SearchScreen");
const forYou = () => import("@/screens/ForYou");
const tune = () => import("@/screens/Tune");
const player = () => import("@/player/Player");
const settingsHome = () => import("@/screens/SettingsHome");
const artists = () => import("@/screens/ArtistsScreen");
const artistPage = () => import("@/screens/ArtistPage");
const settingsPages = () => import("@/screens/SettingsPages");
const signIn = () => import("@/screens/SignIn");
const filterSheets = () => import("@/feed/FilterSheets");
/** The targets over a held tag (src/components/TagTargets.tsx). */
export const tagTargetsChunk = () => import("@/components/TagTargets");
/** The Follow burst and the favourite drip (src/feed/motionFx.ts). */
export const motionFx = () => import("@/feed/motionFx");
/** The error, slow-down and offline states (src/components/StatePanels.tsx). */
const statePanels = () => import("@/components/StatePanels");
/** Goo as drawn for the empty and error states (src/components/LazyGoo.tsx): here so it is in by the time the connection drops. */
const gooArt = () => import("@/components/Goo");
/** Not found, and the section labels. */
const shellScreens = () => import("@/shell/screens");
/**
 * The Inkbunny core (docs/inkbunny/ENGINEERING.md §3): the one door to `src/lib/ib`. Fetched only when
 * Inkbunny is on or something Inkbunny is opened, never for everyone else (OR.1).
 */
export const ibCore = () => import("@/lib/ib");

/**
 * Following's inbox and the small pieces that show with it come in a chunk of their own (`@/lib/ib/inbox`), so a cold load of a
 * signed-in Inkbunny user needn't carry the artist, search, comic and sign-in screens; the idle prefetch brings the core after.
 */
const ibInbox = () => import("@/lib/ib/inbox");

type IbCore = typeof import("@/lib/ib");
type IbInbox = typeof import("@/lib/ib/inbox");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any props: each screen keeps its own
type ScreensOf<M> = { [K in keyof M]: M[K] extends ComponentType<any> ? K : never }[keyof M];
/** One of the core's screens, lazily (the same few bytes for each, not a copy of the call per screen). */
const ibPart = <K extends ScreensOf<IbCore>>(name: K) => lazy(() => ibCore().then((m) => ({ default: m[name] as IbCore[K] })));
/** One of the inbox chunk's. */
const ibInboxPart = <K extends ScreensOf<IbInbox>>(name: K) => lazy(() => ibInbox().then((m) => ({ default: m[name] as IbInbox[K] })));

/** The Inkbunny screens ride in the core's chunk (src/screens/ib, re-exported by `@/lib/ib`). */
export const IbArtistScreen = ibPart("IbArtistScreen");
/** Following's Inkbunny inbox (S2b, UX §7). */
export const IbFollowingScreen = ibInboxPart("IbFollowingScreen");
/** The artists you watch on Inkbunny, in Artists › Following (S2c, UX §7). */
export const IbWatchRows = ibPart("IbWatchRows");
/** Favorites on Inkbunny's chip (S2c, UX §8). */
export const IbFavoritesScreen = ibPart("IbFavoritesScreen");
/** Favorites on Both's chip (S4a, UX §8, §10). */
export const BothFavoritesScreen = ibPart("BothFavoritesScreen");
/** Following on Both's chip (S4b, UX §7, §10). */
export const BothFollowingScreen = ibPart("BothFollowingScreen");
/** Following's "Sign in to Inkbunny" rows (UX §16): small, and only while Inkbunny is on. */
export const IbNag = ibInboxPart("IbNag");
export const SignInE621Row = ibInboxPart("SignInE621Row");
/** A heart pill's Reading only form: a link out to the post on Inkbunny (UX §9). */
export const IbOpenPill = ibInboxPart("IbOpenPill");
/** An Inkbunny artist's own avatar over the Bends mark (UX §0.3). */
export const IbPhotoMark = ibInboxPart("IbPhotoMark");
/** `/popular`, stInkBunny's second tab: Inkbunny's most favorited (UX §5). */
export const IbPopularScreen = ibPart("IbPopularScreen");
export const IbResultsScreen = ibPart("IbResultsScreen");
/** Search on Both: its results, and the field (S6, UX §5, §18). */
export const BothResultsScreen = ibPart("BothResultsScreen");
export const BothSearchForm = ibPart("BothSearchForm");
export const IbSearchPane = ibPart("IbSearchPane");
/** An Inkbunny artist's e621 side: "Also on e621 as x", or the question (S3a). */
export const IbArtistBridge = ibPart("IbArtistBridge");
/** A multi-page submission as a comic (S1g). */
export const IbComicScreen = ibPart("IbComicScreen");
/** Inkbunny's sign-in sheet (S2a, UX §2). */
export const IbSignInSheet = ibPart("IbSignInSheet");

/**
 * The one-time "Inkbunny is here" sheet (docs/inkbunny/UX.md "The announcement"), behind the release gate: only a build made with
 * `NEXT_PUBLIC_IB_ANNOUNCE=1` has it. The bundler reads the variable as a build-time constant, so with the gate off this is
 * `null` and the import below is dropped with its chunk: nothing of it is in anyone's first load, and nothing in the browser can
 * switch it on. The variable is spelled out here so it is inlined (docs/inkbunny/DECISIONS.md, 2026-12-01).
 */
const ANNOUNCE_GATE = process.env.NEXT_PUBLIC_IB_ANNOUNCE === "1";
/** A chunk that can't come (offline, a deploy since) is no sheet, never an error in the shell. */
export const IbAnnounce = ANNOUNCE_GATE ? lazy(() => import("@/screens/IbAnnounce").catch(() => ({ default: () => null }))) : null;
/**
 * Whether the shell mounts the sheet's host: only with the gate on, and only on a device that has not seen it (the key is
 * `ANNOUNCED_KEY` in src/state/announceIb.ts, read here inline so that file stays out of the first load). Read once, on the
 * client (the server renders "no", and so does the first client render, so they agree); a device that cannot read storage
 * never gets it. Read once so the host stays mounted while it shows, after the sheet has marked the device.
 */
let wantedOnce: boolean | undefined;
const readWanted = () =>
  (wantedOnce ??= (() => {
    if (!ANNOUNCE_GATE) return false;
    try {
      return localStorage.getItem("e6ss:v1:ib-announced") === null;
    } catch {
      return false;
    }
  })());
const noSubscription = () => () => {};
export const useIbAnnounceWanted = (): boolean => useSyncExternalStore(noSubscription, readWanted, () => false);

export const ResultsScreen = lazy(() => feedScreens().then((m) => ({ default: m.ResultsScreen })));
export const FavoritesScreen = lazy(() => feedScreens().then((m) => ({ default: m.FavoritesScreen })));
export const ArtistScreen = lazy(() => artistPage().then((m) => ({ default: m.ArtistScreen })));
/** The post page (and a comic's page) ride in the artist page's chunk: a chunk of its own costs the first load its file list. */
export const PostScreen = lazy(() => artistPage().then((m) => ({ default: m.PostOrComic })));
export const SearchScreen = lazy(() => searchScreen().then((m) => ({ default: m.SearchScreen })));
export const ForYouScreen = lazy(() => forYou().then((m) => ({ default: m.ForYouScreen })));
export const TuneScreen = lazy(() => tune().then((m) => ({ default: m.TuneScreen })));
export const ArtistsScreen = lazy(() => artists().then((m) => ({ default: m.ArtistsScreen })));
/** The Following feed's "Artists you might like" rides in the Artists chunk, and so does what gets it ready. */
export const FeedSuggestions = lazy(() => artists().then((m) => ({ default: m.FeedSuggestions })));
export const watchFeedSuggestions = (onReady: () => void): Promise<() => void> => artists().then((m) => m.watchFeedSuggestions(onReady));
export const SettingsPage = lazy(() => settingsPages().then((m) => ({ default: m.SettingsPage })));
/** The features page rides in Settings' chunk (src/screens/Features.tsx). */
export const FeaturesScreen = lazy(() => settingsPages().then((m) => ({ default: m.FeaturesScreen })));
export const SettingsAll = lazy(() => settingsPages().then((m) => ({ default: m.SettingsAll })));
export const SignInSheet = lazy(() => signIn().then((m) => ({ default: m.SignInSheet })));
export const SettingsHome = lazy(() => settingsHome().then((m) => ({ default: m.SettingsHome })));
export const NotFoundScreen = lazy(() => shellScreens().then((m) => ({ default: m.NotFoundScreen })));
export const IbUnavailableScreen = lazy(() => shellScreens().then((m) => ({ default: m.IbUnavailableScreen })));
export const Player = lazy(() => player().then((m) => ({ default: m.Player })));
/** A post's ⋯ sheet rides in the filter sheets' chunk (src/feed/PostMenu.tsx). */
export const PostMenuSheet = lazy(() => filterSheets().then((m) => ({ default: m.PostMenu })));
/** A card's comic well rides with the post page (src/feed/comics.tsx). */
export const ComicWell = lazy(() => artistPage().then((m) => ({ default: m.ComicWell })));
/** The picture viewer rides in the player's chunk: one more lazy chunk costs the cold load its name list. It is the comic reader too. */
export const Viewer = lazy(() => player().then((m) => ({ default: m.Viewer })));

/** Pictures that answer (load or fail) before the launch's first ones count as in. */
const FIRST_PICTURES = 2;
/** A screen without pictures (Settings, an empty feed, a grid) waits this long instead. */
export const FIRST_PICTURES_MS = 5000;
let picturesIn = 0;
const onPictures = new Set<() => void>();
/** A feed picture answered (PostCard). The first two let the waiting code downloads go. */
export function pictureSettled(): void {
  if (++picturesIn === FIRST_PICTURES) for (const f of [...onPictures]) f();
}

/**
 * Run `go` once the first feed pictures are in (or FIRST_PICTURES_MS on, with none), at the next idle
 * moment: code the screen on show doesn't need waits for its pictures, rather than sharing the network
 * with them on a 1.5 s timer (iOS Safari has no requestIdleCallback). Returns the cancel.
 */
export function afterFirstPictures(go: () => void, ceiling = FIRST_PICTURES_MS): () => void {
  let idle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ready = false;
  const now = () => {
    if (ready) return;
    ready = true;
    onPictures.delete(now);
    clearTimeout(timer);
    if (typeof requestIdleCallback === "function") idle = requestIdleCallback(go, { timeout: 2000 });
    else timer = setTimeout(go, 100);
  };
  if (picturesIn >= FIRST_PICTURES) now();
  else {
    onPictures.add(now);
    timer = setTimeout(now, ceiling);
  }
  return () => {
    ready = true;
    onPictures.delete(now);
    clearTimeout(timer);
    if (idle !== null) cancelIdleCallback(idle);
  };
}

/** Fetch every screen's code once the first pictures are in and the page is idle. */
export function prefetchScreens(): () => void {
  return afterFirstPictures(() => {
    const ib = getIbFlags().store.get().on ? [ibCore] : [];
    for (const load of [feedScreens, searchScreen, forYou, tune, player, settingsHome, artists, artistPage, settingsPages, signIn, filterSheets, tagTargetsChunk, motionFx, statePanels, gooArt, shellScreens, ...ib]) void load().catch(() => {});
  });
}
