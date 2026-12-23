/**
 * Pred mode's log for one account: what it keeps, in memory and (with Remember) on the device
 * (docs/pred-mode/ENGINEERING.md "Storage"). Nothing here sends anything anywhere.
 */
import type { Post } from "@/lib/e621/types";
import { bigStorage } from "@/lib/bigStorage";
import { e6Number } from "@/lib/ib/ids";
import { features } from "@/lib/recommend/learn";
import { withoutFav, type Look } from "@/lib/recommend/pred/looks";
import { addNews, emptyKept, emptyNews, hasNews, joinNews, readKept, readNews, type Kept, type News } from "@/lib/recommend/pred/memory";
import { isExcluded } from "@/lib/recommend/pred/young";
import { predKeys, storage } from "@/lib/storage";
import { createStore, type Store } from "@/state/store";

/** At most one write in this long; hiding the page writes at once (watch.ts). */
export const FLUSH_MS = 5000;
/** Looks waiting beside the main record before they are folded into it. */
export const FOLD_AT = 300;
/** Looks held for a device that won't take them. */
const PENDING_MAX = 1000;

const newEpoch = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
/** A name as e621 reads it: it takes a space for an underscore, and any case. */
const plain = (name: string | undefined) => name?.trim().replaceAll(" ", "_").toLowerCase();
/** Whether the sign-in saved on this device is this account's. */
const signedInHere = (name: string) => plain(storage.loadCredentials()?.username) === plain(name);

export interface PredLog {
  /** everything kept, this tab's newest included */
  readonly store: Store<Kept>;
  /** false: it lives in this tab only (no Remember, or a browser that won't store it) */
  readonly durable: boolean;
  look(l: Look, post: Post): void;
  /** Not interested; `off` takes it back */
  no(post: Post, off?: boolean): void;
  /** saved or shared */
  yes(post: Post): void;
  /** the favorite was taken back: its looks don't say it any more */
  unfav(id: number): void;
  /** every "Not interested" taken back */
  forgetNos(): void;
  /** Forget everything. False when the device didn't take it. */
  clear(): Promise<boolean>;
  flush(): Promise<void>;
  /** The looks held back since the last time are in `store` (they go in together: it's work, and a scroll is on). */
  settle(): void;
  /** Whether another tab cleared it or signed out since: then this one starts from there. */
  check(): Promise<void>;
  /** The switch went off, or the account left: what's pending is written, and nothing after. */
  stop(): Promise<void>;
}

/** What is kept on this device while Pred mode isn't running, for Settings to count and clear. */
export async function peekLog(): Promise<PredLog | null> {
  const owner = storage.loadPredOwner();
  if (!owner) return null;
  const log = await openLog(owner, true, Date.now, true);
  return log.durable ? log : null;
}

/** `peek`: whoever is signed in; it's only there to be read and cleared. */
export async function openLog(name: string, remember: boolean, now: () => number = Date.now, peek = false): Promise<PredLog> {
  const [KEPT, NEWS, TWINS, TASTE] = predKeys(name);
  let kept = emptyKept(newEpoch());
  let durable = false;
  const allowed = () => (peek ? storage.loadPredOwner() === name : signedInHere(name));
  if (remember && allowed()) {
    await storage.purgePred(name);
    await storage.finishPredPurge();
    durable = await bigStorage.update([KEPT, NEWS], ([k, n]) => {
      // signed out while this waited its turn
      if (!allowed()) return null;
      const old = readKept(k);
      const news = readNews(n);
      kept = old.epoch ? (news ? addNews(old, news, now()) : old) : kept;
      storage.savePredOwner(name);
      return { [KEPT]: kept, [NEWS]: emptyNews(kept.epoch) };
    });
    if (!allowed()) durable = false;
  }
  const store = createStore<Kept>(kept);
  let pending = emptyNews(kept.epoch);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> = Promise.resolve();

  /** not in `store` yet */
  let held = emptyNews(kept.epoch);
  const settle = () => {
    if (!hasNews(held)) return;
    const news = held;
    held = emptyNews(news.epoch);
    store.set((k) => addNews(k, news, now()));
  };

  const add = (n: Partial<News>) => {
    if (stopped) return;
    const news = { ...emptyNews(store.get().epoch), ...n };
    held = joinNews(held, news);
    // what was said on purpose is answered at once
    if (Object.keys(news.no).length || news.yes) settle();
    if (durable) pending = joinNews(pending, news);
    timer ??= setTimeout(() => void flush(), FLUSH_MS);
  };
  const startOver = (epoch: string) => {
    pending = emptyNews(epoch);
    held = emptyNews(epoch);
    store.set(emptyKept(epoch));
  };
  const signedOut = () => {
    durable = false;
    stopped = true;
    startOver(newEpoch());
  };

  const write = async () => {
    if (!durable || !hasNews(pending)) return;
    const mine = pending;
    pending = emptyNews(mine.epoch);
    let waiting = 0;
    let other: string | null = null;
    let gone = false;
    const ok = await bigStorage.update([NEWS], ([n]) => {
      const there = readNews(n);
      gone = !there;
      other = there && there.epoch !== mine.epoch ? there.epoch : null;
      if (!there || other !== null) return null;
      const all = joinNews(there, mine);
      waiting = all.looks.length;
      return { [NEWS]: all };
    });
    if (!ok) {
      const all = joinNews(mine, pending);
      pending = { ...all, looks: all.looks.slice(-PENDING_MAX) };
    } else if (gone) {
      // signed out, in this tab or another: nothing of it may come back
      signedOut();
    } else if (other !== null) {
      // cleared in another tab: start from there
      startOver(other);
    } else if (waiting > FOLD_AT) {
      await bigStorage.update([KEPT, NEWS], ([k, n]) => {
        const news = readNews(n);
        const old = readKept(k);
        return news && news.epoch === old.epoch ? { [KEPT]: addNews(old, news, now()), [NEWS]: emptyNews(old.epoch) } : null;
      });
    }
  };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    settle();
    return (writing = writing.then(write));
  };

  return {
    store,
    get durable() {
      return durable;
    },
    look(l, post) {
      if (!isExcluded(post)) add({ looks: [l], feats: { [l.id]: features(post) } });
    },
    no(post, off) {
      if (!isExcluded(post)) add({ no: { [e6Number(post.id)]: off ? null : { at: now(), feats: features(post) } } });
    },
    yes(post) {
      if (!isExcluded(post)) add({ yes: { [e6Number(post.id)]: { at: now(), feats: features(post) } } });
    },
    unfav(id) {
      settle();
      // told again without it: the later telling is the one kept
      const looks = store.get().looks.filter((l) => l.id === id && l.did?.includes("fav")).map((l): Look => ({ ...l, did: withoutFav(l.did!) }));
      if (looks.length) add({ looks });
    },
    forgetNos() {
      add({ no: Object.fromEntries(Object.keys(store.get().no).map((id) => [id, null])) });
    },
    async clear() {
      const epoch = newEpoch();
      clearTimeout(timer);
      timer = undefined;
      startOver(epoch);
      if (!durable) return true;
      // the ranking kept for a reload says why its posts are there
      if (storage.loadRanked(name)?.pred) storage.saveRanked(name, null);
      await writing;
      return bigStorage.update([NEWS], ([n]) => (readNews(n) ? { [KEPT]: emptyKept(epoch), [NEWS]: emptyNews(epoch), [TWINS]: undefined, [TASTE]: undefined } : null));
    },
    flush,
    settle,
    async check() {
      if (!durable || stopped) return;
      await writing;
      const got = await bigStorage.getChecked(NEWS);
      if (!got.ok || !durable || stopped) return;
      const there = readNews(got.value);
      if (!there) signedOut();
      else if (there.epoch !== store.get().epoch) startOver(there.epoch);
    },
    async stop() {
      await flush();
      stopped = true;
    },
  };
}
