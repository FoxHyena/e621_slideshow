/**
 * Snoozed artists (docs/path-a/UX.md "Snooze"): the follows and watches stay, and for 7 days the artist's posts are left out of
 * Following (e621's feed, Inkbunny's inbox, Both). Per device, never sent anywhere: `site:name` → when it ends. The queues
 * ask `hides(post)` as they fill, and the feed registry (`state/feeds.ts`) listens to the store to hide what is loaded already.
 */
import type { Post } from "@/lib/e621/types";
import type { Site } from "@/lib/ib/ids";
import { NO_SNOOZES, pruned, SNOOZE_MS, snoozedPost, snoozeKey, untilOf, type SnoozeMap } from "@/lib/snooze";
import { storage } from "@/lib/storage";
import { getSession } from "./session";
import { createStore, type Store } from "./store";

export interface SnoozesApi {
  store: Store<SnoozeMap>;
  /** When this artist's snooze ends, or null: not snoozed. */
  until(site: Site, name: string): number | null;
  /** Snooze for 7 days from now, or to `until` (an Undo of a wake puts the old end back). Returns the end. */
  snooze(site: Site, name: string, until?: number): number;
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

export function createSnoozes(now: () => number = Date.now, save: (m: Record<string, number>) => unknown = storage.saveSnoozes, onWake: () => void = () => {}): SnoozesApi {
  const store = createStore<SnoozeMap>(storage.loadSnoozes(now()));
  /** Written with the ended ones dropped; a device that refuses the write keeps them for this visit only. */
  const put = (next: SnoozeMap) => {
    const m = pruned(next, now());
    save({ ...m });
    store.set(m);
  };
  return {
    store,
    until: (site, name) => untilOf(store.get(), site, name, now()),
    snooze(site, name, until = now() + SNOOZE_MS) {
      put({ ...store.get(), [snoozeKey(site, name)]: until });
      return until;
    },
    wake(site, name) {
      const { [snoozeKey(site, name)]: _gone, ...rest } = store.get();
      void _gone;
      put(rest);
      onWake();
    },
    hides: (post) => snoozedPost(store.get(), post, now()),
    clear: () => put(NO_SNOOZES),
  };
}

let instance: SnoozesApi | null = null;
export function getSnoozes(): SnoozesApi {
  return (instance ??= createSnoozes(Date.now, storage.saveSnoozes, forgetFeedHead));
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
