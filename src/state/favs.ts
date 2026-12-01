/**
 * Favorites without fan-out (ENGINEERING.md §2). Cards and the player read
 * `faved = overlay.get(id) ?? post.stats.is_favorited`, so one toggle shows everywhere the post
 * does, and queues are never patched. Ops run one at a time per post; when one runs it sends
 * whatever the latest intent is, so quick double taps settle on the last one.
 *
 * Two sites (UX §9): an e621 post's heart is e621's; an Inkbunny post's is Inkbunny's (the website's
 * form, in the Inkbunny chunk), keyed by its submission so every page of it lights together. One heart per
 * post, its own site's, even when the post is also on e621 (owner, 2026-11-30: "in Inkbunny mode it should
 * be just Inkbunny"; a mixed feed's heart favoriting both is S4's).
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
  /** counts toggles that reached e621, so e621's Favorites feed knows it's stale */
  changed: number;
  /** the same for Inkbunny: its Favorites reads `changedIb`, Both's reads the two */
  changedIb: number;
}

export interface FavsApi {
  store: Store<FavState>;
  toggle(post: Hearted): void;
  /** Forget every toggle (of one site, or both): another account (or none) is signed in now. */
  reset(site?: "e6" | "ib"): void;
}

type Hearted = Pick<Post, "id" | "stats" | "ib" | "both">;

/**
 * What an Inkbunny heart came to (src/lib/ib/heart.ts): `ok`; `failed` (nothing changed, and a toast said why);
 * `sign-in` (the website session expired: the caller offers the sign-in); `stale` (the account changed meanwhile).
 */
export type IbHeartOutcome = "ok" | "failed" | "sign-in" | "stale";

/**
 * The post a heart acts on and reads (UX §9): an e621 post itself; an Inkbunny post's submission, keyed by
 * its page 0 (favorites are per submission), with the post's own state and count. A post also on e621
 * (`ib.e6Id`) keeps Inkbunny's heart: its e621 twin's state (`ib.e6Stats`) is kept for S4's mixed feed.
 */
export function heartOf(post: Hearted): Pick<Post, "id" | "stats"> {
  if (siteOf(post.id) !== "ib") return post;
  return { id: ibKey(submissionOf(post.id), 0), stats: post.stats };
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

/** The count a heart's label says: Inkbunny's, with your toggle, for an Inkbunny post; the post's own otherwise (e621's label has never folded the overlay in). */
export const heartLabelCount = (s: FavState, post: Hearted): number => (heartOf(post) === post ? post.stats.fav_count : favCountOf(s, post));

/** This post's own site's state, with your toggle. */
const ownFaved = (s: FavState, post: Hearted): boolean => {
  const h = heartOf(post);
  return s.overlay.get(h.id) ?? h.stats.is_favorited;
};

/** Lit when the post's own site has it, or (a post in Both that is on both sites, `both`) the other does: one heart for both (S4b). */
export const favedOf = (s: FavState, post: Hearted): boolean => ownFaved(s, post) || (!!post.both && (s.overlay.get(post.both.id) ?? post.both.faved));

/** The count with our own toggle folded in; can't double-count once the site's number includes it. */
export const favCountOf = (s: FavState, post: Hearted): number => {
  const h = heartOf(post);
  return h.stats.fav_count + (Number(ownFaved(s, post)) - Number(h.stats.is_favorited));
};

/**
 * Reading only (UX §9): this heart is Inkbunny's, the account is signed in, and the website session that
 * would heart is gone, so the heart opens the post on Inkbunny instead. The card's pill is a link then.
 */
export function opensInstead(post: Hearted): boolean {
  if (siteOf(post.id) !== "ib") return false;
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
  ib: IbHeartDeps = {
    state: ibNow,
    send: (sub, add) => ibCore().then((m) => m.ibHeart(sub, add)),
    signIn: () => onError("Sign in to Inkbunny to favorite"),
    open: (sub) => void window.open(ibPageUrl(sub), "_blank", "noopener,noreferrer"),
  },
): FavsApi {
  const store = createStore<FavState>({ overlay: new Map(), changed: 0, changedIb: 0 });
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
    store.set((s) => (siteOf(id) === "ib" ? { ...s, changedIb: s.changedIb + 1 } : { ...s, changed: s.changed + 1 }));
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

  /**
   * One site's half of a heart: set that site's post to `want` (nothing if it already is). The post's own site goes first;
   * the other site of a post in Both is a second, independent send, so a partial success is each site saying what it did.
   */
  const side = (target: Pick<Post, "id" | "stats">, want: boolean, post: Hearted, primary: boolean): void => {
    const id = target.id;
    // the other site already has it: nothing to send, nothing to say
    if (!primary && (store.get().overlay.get(id) ?? target.stats.is_favorited) === want) return;
    if (siteOf(id) === "ib") {
      const now = ib.state();
      if (!now.user || now.hearts === "open") {
        // the other site of a post in Both can't be sent: e621's half still goes, and one line says so (no tab, no sign-in toast mid-heart)
        if (!primary) return onError("Not favorited on Inkbunny: sign in again to favorite there");
        // signed out of Inkbunny: nothing changes, and the toast offers the sign-in (which then does this heart)
        if (!now.user) return ib.signIn(false, () => side(target, want, post, true));
        // Reading only: no website session to heart with; Inkbunny's own page does
        return ib.open(submissionOf(id));
      }
    }
    if (!server.has(id)) server.set(id, target.stats.is_favorited);
    if ((store.get().overlay.get(id) ?? target.stats.is_favorited) === want) return;
    setOverlay(id, want);
    const retry = () => side(target, want, post, primary);
    const next = (chains.get(id) ?? Promise.resolve()).then(() => run(id, retry));
    chains.set(id, next);
    void next.finally(() => {
      if (chains.get(id) === next) chains.delete(id);
    });
  };

  const favs: FavsApi = {
    store,
    toggle(post) {
      const want = !favedOf(store.get(), post);
      side(heartOf(post), want, post, true);
      // a post in Both that is on both sites: the same state on the other (a site that already has it is not asked again)
      if (post.both) side({ id: post.both.id, stats: { ...post.stats, is_favorited: post.both.faved } }, want, post, false);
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
 * post with e621 signed in; an Inkbunny post signed in with a website session (not Reading only, where it
 * opens Inkbunny instead).
 */
export function heartLands(post: Hearted): boolean {
  if (siteOf(post.id) === "ib") {
    const n = ibNow();
    return n.user !== null && n.hearts === "ok";
  }
  return !!getSession().store.get().creds;
}

/** Whether a tap on this post's heart pops it: an e621 post's always (it is undone if the sign-in is missing), an Inkbunny post's only when it lands. */
export const heartPops = (post: Hearted): boolean => (siteOf(post.id) === "e6" ? true : heartLands(post));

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
      (m) => {
        // a long line is two (DESIGN "Toast": the message, then a footnote in Link Blue), so a phone doesn't cut the way back (S4 round 1)
        const half = m.startsWith("Not favorited on Inkbunny: ") ? m.indexOf(": ") : -1;
        if (half < 0) return toast.error(m);
        toast.error(m.slice(0, half), { description: m.charAt(half + 2).toUpperCase() + m.slice(half + 3) });
      },
      undefined,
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
