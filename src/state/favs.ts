/**
 * Favorites without fan-out (ENGINEERING.md §2). Cards and the player read
 * `faved = overlay.get(id) ?? post.stats.is_favorited`, so one toggle shows everywhere the post
 * does, and queues are never patched. Ops run one at a time per post; when one runs it sends
 * whatever the latest intent is, so quick double taps settle on the last one.
 *
 * Two sites (UX §9): an e621 post's heart is e621's; an Inkbunny post's is Inkbunny's (the website's
 * form, in the Inkbunny chunk), keyed by its submission so every page of it lights together; an Inkbunny
 * post with an e621 twin has e621's heart, and a second one for Inkbunny (`own`).
 */
import { addFavorite, E621Error, removeFavorite, type Credentials } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { e6Number, ibKey, ibPageUrl, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import { getIbFlags } from "./ibFlags";
import { getSession } from "./session";
import { createStore, type Store } from "./store";

export interface FavState {
  overlay: ReadonlyMap<PostId, boolean>;
  /** counts toggles that reached a site, so the Favorites feed knows it's stale */
  changed: number;
}

export interface FavsApi {
  store: Store<FavState>;
  /** `own`: a matched post's Inkbunny heart, not its e621 twin's (UX §9) */
  toggle(post: Hearted, own?: boolean): void;
  /** Forget every toggle (of one site, or both): another account (or none) is signed in now. */
  reset(site?: "e6" | "ib"): void;
}

type Hearted = Pick<Post, "id" | "stats" | "ib">;

/**
 * What an Inkbunny heart came to (src/lib/ib/heart.ts): `ok`; `failed` (nothing changed, and a toast said why);
 * `sign-in` (the website session expired: the caller offers the sign-in); `stale` (the account changed meanwhile).
 */
export type IbHeartOutcome = "ok" | "failed" | "sign-in" | "stale";

/**
 * The post a heart acts on and reads (UX §9): the post itself, or, for an Inkbunny post that has an
 * e621 twin (`ib.e6Id`, found by file hash), the e621 post, with e621's own state and count. The
 * overlay is keyed by that e621 id, so the twin shows as favorited wherever it appears. An Inkbunny
 * post with no twin has Inkbunny's own heart (as does a twin's second pill, `own`): keyed by page 0 of
 * its submission, since favorites are per submission, with the post's own state and count.
 */
export function heartOf(post: Hearted, own = false): Pick<Post, "id" | "stats"> {
  if (siteOf(post.id) !== "ib") return post;
  const e = post.ib?.e6Id;
  const s = post.ib?.e6Stats;
  if (own || !e || !s || siteOf(e) !== "e6") return { id: ibKey(submissionOf(post.id), 0), stats: post.stats };
  // the flag is the account that read it (`reader`): for another account (or none) the post is not theirs to have favorited
  const mine = (s.reader ?? null) === e621User();
  return { id: e, stats: { ...post.stats, is_favorited: mine && s.faved, fav_count: s.favs - (!mine && s.faved ? 1 : 0) } };
}

/** The e621 account signed in now; none where there is no session to read (tests, the server). */
function e621User(): string | null {
  try {
    return getSession().store.get().creds?.username ?? null;
  } catch {
    return null;
  }
}

/** What the first load knows of the Inkbunny account: signed in, and whether hearts work (Reading only: they open Inkbunny). */
function ibNow(): { user: string | null; hearts: "ok" | "open" } {
  try {
    const f = getIbFlags().store.get();
    return { user: f.user, hearts: f.hearts };
  } catch {
    return { user: null, hearts: "ok" };
  }
}

/** The count a heart's label says: e621's, with your toggle, for a post whose heart is its e621 twin's or Inkbunny's own; the post's own otherwise (e621's label has never folded the overlay in). */
export const heartLabelCount = (s: FavState, post: Hearted): number => (heartOf(post) === post ? post.stats.fav_count : favCountOf(s, post));

export const favedOf = (s: FavState, post: Hearted, own = false): boolean => {
  const h = heartOf(post, own);
  return s.overlay.get(h.id) ?? h.stats.is_favorited;
};

/** The count with our own toggle folded in; can't double-count once the site's number includes it. */
export const favCountOf = (s: FavState, post: Hearted, own = false): number => {
  const h = heartOf(post, own);
  return h.stats.fav_count + (Number(favedOf(s, post, own)) - Number(h.stats.is_favorited));
};

/**
 * Reading only (UX §9): this heart is Inkbunny's, the account is signed in, and the website session that
 * would heart is gone, so the heart opens the post on Inkbunny instead. The card's pill is a link then.
 */
export function opensInstead(post: Hearted, own = false): boolean {
  if (siteOf(heartOf(post, own).id) !== "ib") return false;
  const n = ibNow();
  return n.user !== null && n.hearts === "open";
}

/** How the Inkbunny heart reaches Inkbunny and its sign-in (in the chunk and the toasts; faked in tests). */
export interface IbHeartDeps {
  state(): { user: string | null; hearts: "ok" | "open" };
  send(submission: number, add: boolean): Promise<IbHeartOutcome>;
  /** Signed out (again: the website session expired): say so with a Sign in; `retry` is the heart, done once that sign-in gets a website session. */
  signIn(again: boolean, retry: () => void): void;
  /** Reading only: the post on Inkbunny, in a tab, from the tap itself (the popup rule) */
  open(submission: number): void;
}

export function createFavs(
  creds: () => Credentials | null,
  onError: (message: string) => void,
  api = { add: addFavorite, remove: removeFavorite },
  /** a bridged Inkbunny post's heart with no e621 sign-in: say so, with the way in (the e621 heart's own words say "favorite") */
  needE621SignIn: () => void = () => onError("Sign in to favorite"),
  ib: IbHeartDeps = {
    state: ibNow,
    send: (sub, add) => ibCore().then((m) => m.ibHeart(sub, add)),
    signIn: () => onError("Sign in to Inkbunny to favorite"),
    open: (sub) => void window.open(ibPageUrl(sub), "_blank", "noopener,noreferrer"),
  },
): FavsApi {
  const store = createStore<FavState>({ overlay: new Map(), changed: 0 });
  /** what the site has, as far as we know */
  const server = new Map<PostId, boolean>();
  const chains = new Map<PostId, Promise<void>>();
  /** bumps on reset, so a request still in flight for the old account changes nothing */
  const epoch = { e6: 0, ib: 0 };

  const setOverlay = (id: PostId, v: boolean) =>
    store.set((s) => ({ ...s, overlay: new Map(s.overlay).set(id, v) }));
  /** The latest intent didn't land: back to what the site has (a newer tap queued after gets its own try). */
  const rollBack = (id: PostId, want: boolean) => {
    if (store.get().overlay.get(id) === want) setOverlay(id, server.get(id) ?? !want);
  };
  const landed = (id: PostId, want: boolean) => {
    server.set(id, want);
    store.set((s) => ({ ...s, changed: s.changed + 1 }));
  };

  const runIb = async (id: PostId, retry: () => void) => {
    const at = epoch.ib;
    const want = store.get().overlay.get(id);
    if (want === undefined || want === server.get(id)) return;
    const out = await ib.send(submissionOf(id), want);
    // the account changed: its overlay was wiped with it
    if (at !== epoch.ib) return;
    // the website session changed under this heart (another heart's answer, a re-sign-in): nothing was sent
    if (out === "stale") return rollBack(id, want);
    if (out === "ok") return landed(id, want);
    rollBack(id, want);
    // the website session expired: the sign-in gets another, and then the heart goes through
    if (out === "sign-in") ib.signIn(true, retry);
  };

  const run = async (id: PostId, retry: () => void) => {
    if (siteOf(id) === "ib") return runIb(id, retry);
    const at = epoch.e6;
    const want = store.get().overlay.get(id);
    const c = creds();
    if (want === undefined || want === server.get(id)) return;
    if (!c) {
      setOverlay(id, server.get(id) ?? false);
      onError("Sign in to favorite");
      return;
    }
    try {
      if (want) await api.add(e6Number(id), c);
      else await api.remove(e6Number(id), c);
      if (at !== epoch.e6) return;
    } catch (e) {
      if (at !== epoch.e6) return;
      // Already in that state on e621: that's what we wanted.
      const done = e instanceof E621Error && (want ? e.status === 422 : e.status === 404);
      if (!done) {
        rollBack(id, want);
        onError(`Favorite failed: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }
    landed(id, want);
  };

  const favs: FavsApi = {
    store,
    toggle(post, own = false) {
      const target = heartOf(post, own);
      const id = target.id;
      if (siteOf(id) === "ib") {
        const now = ib.state();
        // signed out of Inkbunny: nothing changes, and the toast offers the sign-in (which then does this heart)
        if (!now.user) return ib.signIn(false, () => favs.toggle(post, own));
        // Reading only: no website session to heart with; Inkbunny's own page does
        if (now.hearts === "open") return ib.open(submissionOf(id));
      } else if (target !== post && !creds()) {
        // a bridged post's heart is e621's: signed out of e621 it changes nothing and offers e621's sign-in
        return needE621SignIn();
      }
      if (!server.has(id)) server.set(id, target.stats.is_favorited);
      setOverlay(id, !favedOf(store.get(), post, own));
      const next = (chains.get(id) ?? Promise.resolve()).then(() => run(id, () => favs.toggle(post, own)));
      chains.set(id, next);
      void next.finally(() => {
        if (chains.get(id) === next) chains.delete(id);
      });
    },
    reset(site) {
      for (const s of site ? [site] : (["e6", "ib"] as const)) epoch[s]++;
      for (const m of [server, chains]) for (const k of [...m.keys()]) if (!site || siteOf(k) === site) m.delete(k);
      store.set((s) => {
        const keep = [...s.overlay].filter(([k]) => site && siteOf(k) !== site);
        return keep.length === s.overlay.size ? s : { ...s, overlay: new Map(keep) };
      });
    },
  };
  return favs;
}

/**
 * Whether a heart on this post lands, so its celebration (goo, the mark's turn, the pop) plays: an e621
 * post, or an Inkbunny post's e621 twin, with e621 signed in; an Inkbunny post's own heart, signed in with
 * a website session (not Reading only, where it opens Inkbunny instead).
 */
export function heartLands(post: Hearted, own = false): boolean {
  if (siteOf(heartOf(post, own).id) === "ib") {
    const n = ibNow();
    return n.user !== null && n.hearts === "ok";
  }
  return !!getSession().store.get().creds;
}

/** Whether a tap on this post's heart pops it: an e621 post's always (it is undone if the sign-in is missing), a twin's or an Inkbunny post's only when it lands. */
export const heartPops = (post: Hearted, own = false): boolean => (siteOf(post.id) === "e6" ? true : heartLands(post, own));

/** The pending heart: what a "Sign in" toast was shown for, done once that sign-in gets a website session. It lapses after a minute (a sheet closed without signing in). */
const PENDING_MS = 60_000;

let instance: FavsApi | null = null;
export function getFavs(): FavsApi {
  if (!instance) {
    const session = getSession().store;
    let pending: { retry: () => void; at: number } | null = null;
    const offer = (again: boolean, retry: () => void) =>
      // Inkbunny's sheet in Inkbunny's colours; both load when asked for: first load stays as it was
      void import("@/shell/toastLook").then(({ actionLook }) =>
        toast.error(again ? "Sign in to Inkbunny again to favorite" : "Sign in to Inkbunny to favorite", {
          ...actionLook(),
          action: {
            label: "Sign in",
            onClick: () => {
              pending = { retry, at: Date.now() };
              void import("@/screens/actions").then((m) => m.openIbSignIn());
            },
          },
        }),
      );
    const favs = createFavs(
      () => session.get().creds,
      (m) => toast.error(m),
      undefined,
      () =>
        // e621's own sheet, in e621's colours over an Inkbunny screen (UX §14); both load when asked for: first load stays as it was
        void import("@/shell/toastLook").then(({ actionLook }) =>
          toast.error("Sign in to e621 to favorite it there", {
            ...actionLook(),
            action: { label: "Sign in", onClick: () => void import("@/screens/actions").then((m) => m.openSignIn()) },
          }),
        ),
      {
        state: ibNow,
        send: (sub, add) => ibCore().then((m) => m.ibHeart(sub, add)),
        signIn: offer,
        open(sub) {
          // from the tap itself, so no browser blocks the tab; the cause line (once a visit) comes with the chunk
          window.open(ibPageUrl(sub), "_blank", "noopener,noreferrer");
          void ibCore().then((m) => m.readingOnlyTap());
        },
      },
    );
    let who = session.get().creds?.username ?? null;
    session.subscribe(() => {
      const now = session.get().creds?.username ?? null;
      if (now === who) return;
      who = now;
      favs.reset("e6");
    });
    // another Inkbunny account (or none): its favorites are not this one's (OR.2)
    const flags = getIbFlags();
    let ibWho = flags.store.get().user;
    flags.store.subscribe(() => {
      const now = flags.store.get().user;
      if (now === ibWho) return;
      const was = ibWho;
      ibWho = now;
      // (a sign-in that began from a heart's toast keeps its pending heart: `onSignIn` below decides)
      if (now === null || was !== null) pending = null;
      favs.reset("ib");
    });
    // a sign-in that got a website session does the heart that asked for it, under its own toast; one that
    // ended in Reading only drops it (UX §2, §9)
    flags.onSignIn((hearts) => {
      const p = pending;
      pending = null;
      if (p && hearts === "ok" && Date.now() - p.at < PENDING_MS) p.retry();
    });
    instance = favs;
  }
  return instance;
}
