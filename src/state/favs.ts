/**
 * Favorites without fan-out (ENGINEERING.md §2). Cards and the player read
 * `faved = overlay.get(id) ?? post.stats.is_favorited`, so one toggle shows everywhere the post
 * does, and queues are never patched. Ops run one at a time per post; when one runs it sends
 * whatever the latest intent is, so quick double taps settle on the last one.
 */
import { addFavorite, E621Error, removeFavorite, type Credentials } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { e6Number, siteOf, type PostId } from "@/lib/ib/ids";
import { toast } from "@/shell/toast";
import { getIbFlags } from "./ibFlags";
import { getSession } from "./session";
import { createStore, type Store } from "./store";

export interface FavState {
  overlay: ReadonlyMap<PostId, boolean>;
  /** counts toggles that reached e621, so the Favorites feed knows it's stale */
  changed: number;
}

export interface FavsApi {
  store: Store<FavState>;
  toggle(post: Pick<Post, "id" | "stats" | "ib">): void;
  /** Forget every toggle: another account (or none) is signed in now. */
  reset(): void;
}

type Hearted = Pick<Post, "id" | "stats" | "ib">;

/**
 * The post a heart acts on and reads (S3a, UX §9): the post itself, or, for an Inkbunny post that has an
 * e621 twin (`ib.e6Id`, found by file hash), the e621 post, with e621's own state and count. The
 * overlay is keyed by that e621 id, so the twin shows as favorited wherever it appears. An Inkbunny
 * post with no twin is its own (its heart lands with S2c).
 */
export function heartOf(post: Hearted): Pick<Post, "id" | "stats"> {
  const e = post.ib?.e6Id;
  const s = post.ib?.e6Stats;
  if (!e || !s || siteOf(post.id) !== "ib" || siteOf(e) !== "e6") return post;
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

/** The count a heart's label says: e621's, with your toggle, for a post whose heart is its e621 twin's; the post's own otherwise (e621's label has never folded the overlay in). */
export const heartLabelCount = (s: FavState, post: Hearted): number => (heartOf(post) === post ? post.stats.fav_count : favCountOf(s, post));

export const favedOf = (s: FavState, post: Hearted): boolean => {
  const h = heartOf(post);
  return s.overlay.get(h.id) ?? h.stats.is_favorited;
};

/** The count with our own toggle folded in; can't double-count once e621's number includes it. */
export const favCountOf = (s: FavState, post: Hearted): number => {
  const h = heartOf(post);
  return h.stats.fav_count + (Number(favedOf(s, post)) - Number(h.stats.is_favorited));
};

export function createFavs(
  creds: () => Credentials | null,
  onError: (message: string) => void,
  api = { add: addFavorite, remove: removeFavorite },
  /** a bridged Inkbunny post's heart with no e621 sign-in: say so, with the way in (the e621 heart's own words say "favorite") */
  needE621SignIn: () => void = () => onError("Sign in to favorite"),
  /** an Inkbunny post's own heart (no e621 twin): it lands with S2c; until then, signed out it offers the sign-in */
  inkbunnyHeart: () => void = () => onError("Sign in to Inkbunny to favorite"),
): FavsApi {
  const store = createStore<FavState>({ overlay: new Map(), changed: 0 });
  /** what e621 has, as far as we know */
  const server = new Map<PostId, boolean>();
  const chains = new Map<PostId, Promise<void>>();
  /** bumps on reset, so a request still in flight for the old account changes nothing */
  let epoch = 0;

  const setOverlay = (id: PostId, v: boolean) =>
    store.set((s) => ({ ...s, overlay: new Map(s.overlay).set(id, v) }));

  const run = async (id: PostId) => {
    const at = epoch;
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
      if (at !== epoch) return;
    } catch (e) {
      if (at !== epoch) return;
      // Already in that state on e621: that's what we wanted.
      const done = e instanceof E621Error && (want ? e.status === 422 : e.status === 404);
      if (!done) {
        // A newer tap queued after this one gets its own try; only roll back the latest intent.
        if (store.get().overlay.get(id) === want) setOverlay(id, server.get(id) ?? !want);
        onError(`Favorite failed: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }
    server.set(id, want);
    store.set((s) => ({ ...s, changed: s.changed + 1 }));
  };

  return {
    store,
    toggle(post) {
      const target = heartOf(post);
      const id = target.id;
      // Inkbunny's own heart lands with S2c (UX §9); until then it says so and changes nothing
      if (siteOf(id) === "ib") return inkbunnyHeart();
      // a bridged post's heart is e621's: signed out of e621 it changes nothing and offers e621's sign-in
      if (target !== post && !creds()) return needE621SignIn();
      if (!server.has(id)) server.set(id, target.stats.is_favorited);
      setOverlay(id, !favedOf(store.get(), post));
      const next = (chains.get(id) ?? Promise.resolve()).then(() => run(id));
      chains.set(id, next);
      void next.finally(() => {
        if (chains.get(id) === next) chains.delete(id);
      });
    },
    reset() {
      epoch++;
      server.clear();
      chains.clear();
      store.set((s) => (s.overlay.size === 0 ? s : { ...s, overlay: new Map() }));
    },
  };
}

/**
 * Whether a heart on this post lands, so its celebration (goo, the mark's turn, the pop) plays: an e621
 * post, or an Inkbunny post's e621 twin, with e621 signed in. An Inkbunny post with no twin has its
 * heart wait for S2c (UX §9), so none plays.
 */
export const heartLands = (post: Hearted): boolean => siteOf(heartOf(post).id) === "e6" && !!getSession().store.get().creds;

/** Whether a tap on this post's heart pops it: an e621 post's always (it is undone if the sign-in is missing), a twin's only when it lands. */
export const heartPops = (post: Hearted): boolean => (siteOf(post.id) === "e6" ? true : heartLands(post));

let instance: FavsApi | null = null;
export function getFavs(): FavsApi {
  if (!instance) {
    const session = getSession().store;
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
      () =>
        // signed out: Inkbunny's sheet; signed in, the heart itself comes with S2c (the way there is Open on Inkbunny)
        getIbFlags().store.get().user
          ? toast.error("Favorite it on Inkbunny for now")
          : void import("@/shell/toastLook").then(({ actionLook }) =>
              toast.error("Sign in to Inkbunny to favorite", {
                ...actionLook(),
                action: { label: "Sign in", onClick: () => void import("@/screens/actions").then((m) => m.openIbSignIn()) },
              }),
            ),
    );
    let who = session.get().creds?.username ?? null;
    session.subscribe(() => {
      const now = session.get().creds?.username ?? null;
      if (now === who) return;
      who = now;
      favs.reset();
    });
    instance = favs;
  }
  return instance;
}
