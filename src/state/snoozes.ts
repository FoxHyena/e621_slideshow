/**
 * Snoozed artists (docs/path-a/UX.md "Snooze"): the follows and watches stay, and for 7 days the artist's posts are left out of
 * Following (e621's feed, Inkbunny's inbox, Both). Per device, never sent anywhere: `site:name` → when it ends. The queues
 * ask `hides(post)` as they fill, and the feed registry (`state/feeds.ts`) listens to the store to hide what is loaded already.
 */
import type { Post } from "@/lib/e621/types";
import type { Site } from "@/lib/ib/ids";
import { NO_SNOOZES, pruned, SNOOZE_MS, snoozedPost, snoozeKey, untilOf, type SnoozeMap } from "@/lib/snooze";
import { storage } from "@/lib/storage";
import { getFollows } from "./follows";
import { getSession } from "./session";
import { createStore, type Store } from "./store";

export interface SnoozesApi {
  store: Store<SnoozeMap>;
  /** When this artist's snooze ends, or null: not snoozed. */
  until(site: Site, name: string): number | null;
  /** Snooze for 7 days from now, or to `until` (an Undo of a wake puts the old end back). Returns the end. */
  snooze(site: Site, name: string, until?: number): number;
  /** End the snoozes that have run out now (the timer's work; a page coming back to the front asks too). */
  expire(): void;
  /** End a snooze now. */
  wake(site: Site, name: string): void;
  /** Whether Following leaves this post out. */
  hides(post: Post): boolean;
  /** Every snooze at once (for a reset of the app's data, which the app has none of today). */
  clear(): void;
}

/** The first posts kept for the next launch were read without a snoozed artist: after a wake they would paint the feed without them. */
function forgetFeedHead(): void {
  const s = getSession().store.get();
  if (s.user) storage.saveFeedHead(s.user.name, null, s.remember);
}

export function createSnoozes(now: () => number = () => Date.now(), save: (m: Record<string, number>) => unknown = storage.saveSnoozes, onWake: () => void = () => {}): SnoozesApi {
  const store = createStore<SnoozeMap>(storage.loadSnoozes(now()));
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** One timer, for the earliest end: when it fires the ended ones go from the store (and the screens that hide or show by it hear of it). */
  const arm = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const ends = Object.values(store.get());
    if (ends.length === 0) return;
    // (a timer holds 24 days at most; a snooze is 7)
    timer = setTimeout(expire, Math.max(0, Math.min(...ends) - now()) + 20);
  };
  /** Written with the ended ones dropped; a device that refuses the write keeps them for this visit only. */
  const put = (next: SnoozeMap) => {
    const m = pruned(next, now());
    save({ ...m });
    store.set(m);
    arm();
  };
  function expire() {
    timer = null;
    const cur = store.get();
    const next = pruned(cur, now());
    if (next !== cur) {
      save({ ...next });
      store.set(next);
      onWake();
    }
    arm();
  }
  arm();
  return {
    store,
    until: (site, name) => untilOf(store.get(), site, name, now()),
    snooze(site, name, until = now() + SNOOZE_MS) {
      // another tab's snoozes are read again, so this write doesn't take them out
      put({ ...storage.loadSnoozes(now()), ...store.get(), [snoozeKey(site, name)]: until });
      return until;
    },
    wake(site, name) {
      const key = snoozeKey(site, name);
      if (!(key in store.get())) return;
      const { [key]: _gone, ...rest } = { ...storage.loadSnoozes(now()), ...store.get() };
      void _gone;
      put(rest);
      onWake();
    },
    expire,
    hides: (post) => snoozedPost(store.get(), post, now()),
    clear: () => put(NO_SNOOZES),
  };
}

let instance: SnoozesApi | null = null;
export function getSnoozes(): SnoozesApi {
  if (instance) return instance;
  instance = createSnoozes(() => Date.now(), storage.saveSnoozes, forgetFeedHead);
  const api = instance;
  if (typeof document !== "undefined") {
    // a hidden tab's timer may sleep past the end: it is checked again as the page comes back
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && api.expire());
    // another tab's change (a snooze, a wake) is this tab's too
    window.addEventListener("storage", (e) => {
      if (e.key !== null && e.key !== "e6ss:v1:snoozes") return;
      api.store.set(storage.loadSnoozes(Date.now()));
    });
  }
  // Unfollowing (or a follow e621 no longer lists) ends the snooze: re-following shows their posts at once (owner, 2026-12-07)
  const follows = getFollows().store;
  let prev = follows.get();
  follows.subscribe(() => {
    const next = follows.get();
    const was = prev;
    prev = next;
    if (was.status !== "ready" || next.status !== "ready" || was.user !== next.user) return;
    for (const name of was.followed) if (!next.followed.has(name)) api.wake("e6", name);
  });
  return api;
}
/** Tests only. */
export function resetSnoozes(): void {
  instance = null;
}

/** What a queue asks as it fills (a function of its own, so the queues don't hold the store). */
export const hideSnoozed = (post: Post): boolean => getSnoozes().hides(post);

/**
 * Whether you watch an Inkbunny artist lives in the Inkbunny chunk (`state/ibWatches.ts`); the chunk tells this module when it loads,
 * so a post's ⋯ menu (not an Inkbunny file) can ask. Null while the chunk isn't there: an Inkbunny post can't be on screen then.
 */
export interface IbWatching {
  watching(name: string): boolean | null;
  ensure(): Promise<void>;
  /** The watch list changed */
  subscribe(listener: () => void): () => void;
}
let ibProbe: IbWatching | null = null;
export const registerIbWatching = (p: IbWatching): void => {
  ibProbe = p;
};
export const ibWatching = (): IbWatching | null => ibProbe;
