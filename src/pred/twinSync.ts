/**
 * Finds the people with your taste and keeps what they favorited lately (docs/pred-mode/ENGINEERING.md "Twins"): e621 is asked who
 * favorited some of your older, lesser-known favorites, then for the newest favorites of those who share the most. In the background,
 * behind everything else, and picked up where it stopped. Names are never read; ids stay on this device.
 */
import { bigStorage } from "@/lib/bigStorage";
import { getFavorites, postFavoriters, type Credentials } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { e6Number } from "@/lib/ib/ids";
import { MIN_AGREE, pickSeeds, pickTwins, type Favoriter } from "@/lib/recommend/pred/twins";
import { isExcluded } from "@/lib/recommend/pred/young";
import { predKeys } from "@/lib/storage";
import { createStore, type Store } from "@/state/store";

const DAY = 86_400_000;
/** Who your twins are is asked again after this; what they favorited, after `LISTS_MS`: For You's window is days long. */
export const TWINS_MS = 7 * DAY;
export const LISTS_MS = DAY;
/** Your favorites read for seeds, 320 to a page. */
export const SEED_PAGES = 5;
/** A seed is a post this old: who favorited a newer one is still changing. */
export const SEED_AGE = 30 * DAY;
/** Twins' favorites of posts older than this are left out: For You looks no further back by itself. */
export const VOTE_AGE = 60 * DAY;
const PAGE = 320;

/** A post twins agree on: its number, how many of them have it, and the day it was posted. */
export type Vote = [id: number, twins: number, day: number];
export interface Twins {
  v: 1;
  /** the log's own, so twins of before a Clear or a sign-out never come back (log.ts) */
  epoch: string;
  /** when they were found, and when their lists were read */
  at: number;
  lists: number;
  twins: { id: number; sim: number }[];
  votes: Vote[];
}

export interface TwinApi {
  favorites(user: number, page: number): Promise<Post[]>;
  favoriters(post: number): Promise<Favoriter[]>;
}
export const twinApi = (creds: Credentials): TwinApi => ({
  favorites: (user, page) => getFavorites(user, page, PAGE, creds, "bg"),
  favoriters: (post) => postFavoriters(post, "bg"),
});

export const readTwins = (raw: unknown, epoch: string): Twins | null => {
  const t = raw as Twins | undefined;
  return t && t.v === 1 && t.epoch === epoch && Array.isArray(t.twins) && Array.isArray(t.votes) ? t : null;
};

/** Refused or gone, as a list its owner hides: that one is skipped. Anything else (offline, busy, a dead key) stops the round for later. */
const skippable = (e: unknown) => {
  const s = (e as { status?: number }).status;
  return s === 403 || s === 404 || s === 422;
};

export async function findTwins(api: TwinApi, me: number, now: number, going: () => boolean): Promise<Twins["twins"] | null> {
  const favs: Post[] = [];
  for (let page = 1; page <= SEED_PAGES; page++) {
    const got = await api.favorites(me, page);
    if (!going()) return null;
    favs.push(...got);
    if (got.length < PAGE) break;
  }
  const seeds = pickSeeds(favs.filter((p) => !isExcluded(p) && Date.parse(p.created_at) < now - SEED_AGE));
  const by: { favCount: number; by: Favoriter[] }[] = [];
  for (const s of seeds) {
    try {
      by.push({ favCount: s.stats.fav_count, by: await api.favoriters(e6Number(s.id)) });
    } catch (e) {
      if (!skippable(e)) throw e;
    }
    if (!going()) return null;
  }
  return pickTwins(by, me).map(({ id, sim }) => ({ id, sim: Math.round(sim * 1000) / 1000 }));
}

export async function readLists(api: TwinApi, twins: Twins["twins"], now: number, going: () => boolean): Promise<Vote[] | null> {
  const votes = new Map<number, Vote>();
  for (const t of twins) {
    let got: Post[] = [];
    try {
      got = await api.favorites(t.id, 1);
    } catch (e) {
      if (!skippable(e)) throw e;
    }
    if (!going()) return null;
    for (const p of new Map(got.map((p) => [p.id, p])).values()) {
      const day = Math.floor(Date.parse(p.created_at) / DAY);
      if (isExcluded(p) || !(day * DAY > now - VOTE_AGE)) continue;
      const id = e6Number(p.id);
      const v = votes.get(id) ?? [id, 0, day];
      v[1]++;
      votes.set(id, v);
    }
  }
  return [...votes.values()].filter((v) => v[1] >= MIN_AGREE).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
}

export interface TwinSync {
  readonly store: Store<Twins | null>;
  /** What was kept, read once before the first ranking. */
  load(): Promise<void>;
  /** Look again when it's due. One round at a time; a failed one is left for the next call. */
  run(): Promise<void>;
  stop(): void;
}

export function openTwins(name: string, me: number, epoch: () => string, api: TwinApi, now: () => number = Date.now): TwinSync {
  const [, NEWS, TWINS] = predKeys(name);
  const store = createStore<Twins | null>(null);
  let stopped = false;
  let round: Promise<void> | null = null;

  /** Only beside a live log of the same epoch, so a sign-out or a Clear while this was asking wins. */
  const keep = async (t: Twins): Promise<boolean> => {
    let live = false;
    await bigStorage.update([NEWS, TWINS], ([n]) => {
      live = (n as { epoch?: string } | undefined)?.epoch === t.epoch;
      return live ? { [TWINS]: t } : null;
    });
    if (stopped || !live || epoch() !== t.epoch) return false;
    store.set(t);
    return true;
  };

  const load = async () => {
    const t = readTwins(await bigStorage.get(TWINS), epoch());
    if (!stopped) store.set(t);
  };

  const go = async () => {
    const mine = epoch();
    const going = () => !stopped && epoch() === mine;
    if (store.get()?.epoch !== mine) await load();
    let t = store.get();
    if (!t || now() - t.at > TWINS_MS) {
      const twins = await findTwins(api, me, now(), going);
      if (!twins) return;
      // the old lists stay in use until the new ones are in
      t = { v: 1, epoch: mine, at: now(), lists: 0, twins, votes: t?.votes ?? [] };
      if (!(await keep(t))) return;
    }
    if (now() - t.lists > LISTS_MS) {
      const votes = await readLists(api, t.twins, now(), going);
      if (votes) await keep({ ...t, lists: now(), votes });
    }
  };

  return {
    store,
    load,
    run: () => (round ??= go().catch(() => {}).finally(() => (round = null))),
    stop() {
      stopped = true;
    },
  };
}
