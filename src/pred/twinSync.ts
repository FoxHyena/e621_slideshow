/**
 * Finds the people with your taste and keeps what they favorited lately (docs/pred-mode/ENGINEERING.md "Twins"): e621 is asked who
 * favorited some of your older, lesser-known favorites, then for the newest favorites of those who share the most. In the background,
 * behind everything else, and picked up where it stopped. Names are never read; ids stay on this device.
 */
import { bigStorage } from "@/lib/bigStorage";
import { getFavorites, postFavoriters, type Credentials } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { e6Number } from "@/lib/ib/ids";
import { MIN_AGREE, pickSeeds, pickTwins, twinTrust, type Favoriter } from "@/lib/recommend/pred/twins";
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
/** The first wait after a failed round. */
export const RETRY_MS = 15 * 60_000;

/** A post twins agree on: its number, how many of them have it, and the day it was posted. */
export type Vote = [id: number, twins: number, day: number];
export interface Twins {
  v: 2;
  /** the log's own, so twins of before a Clear or a sign-out never come back (log.ts) */
  epoch: string;
  /** when they were found, and when their lists were read */
  at: number;
  lists: number;
  twins: { id: number; sim: number }[];
  votes: Vote[];
  /** the favorites they were found by, never among `votes`: that they have those says nothing new (twins.ts `twinTrust`) */
  seeds: number[];
  /** a round that isn't done */
  part?: Part;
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
  return t && t.v === 2 && t.epoch === epoch && Array.isArray(t.twins) && Array.isArray(t.votes) ? t : null;
};

/** What they agree on, and how far that goes: judged on posts from before the last week, as the lab did (LAB.md, D), so the week being ranked doesn't judge itself. */
export function sayOf(t: Twins | null, epoch: string, mine: ReadonlySet<number>, now: number): { votes: Vote[]; trust: number } {
  const all = t && t.epoch === epoch ? t.votes : [];
  const trust = twinTrust(all.filter(([, , day]) => (day + 1) * DAY <= now - 7 * DAY), mine);
  // (none earned: nothing of theirs is even asked for)
  return { votes: trust ? all : [], trust };
}

/** Refused or gone, as a list its owner hides: that one is skipped. Anything else (offline, busy, a dead key) stops the round for later. */
const skippable = (e: unknown) => {
  const s = (e as { status?: number }).status;
  return s === 403 || s === 404 || s === 422;
};

/** How far a round got, kept every few requests: a visit may be shorter than a round. */
export interface Part {
  since: number;
  /** finding them: the seeds (post, how many favorited it), and who favorited those asked about so far */
  seeds?: [id: number, favs: number][];
  by?: { favCount: number; by: Favoriter[] }[];
  /** reading their lists: how many are read, and every post in them, also what only one has so far */
  read?: number;
  votes?: Vote[];
}
/** A round left this long ago starts over. */
const PART_MS = DAY;
const SAVE_EVERY = 5;
/** Keeps how far it got; false once it should stop. */
type Save = (p: Part) => Promise<boolean>;

export async function findTwins(api: TwinApi, me: number, now: number, part: Part, save: Save): Promise<Twins["twins"] | null> {
  let { seeds, by = [] } = part;
  if (!seeds) {
    const favs: Post[] = [];
    for (let page = 1; page <= SEED_PAGES; page++) {
      const got = await api.favorites(me, page);
      favs.push(...got);
      if (got.length < PAGE) break;
    }
    seeds = pickSeeds(favs.filter((p) => !isExcluded(p) && Date.parse(p.created_at) < now - SEED_AGE)).map((s) => [e6Number(s.id), s.stats.fav_count]);
    if (!(await save({ since: part.since, seeds, by }))) return null;
  }
  for (let i = by.length; i < seeds.length; i++) {
    const [id, favCount] = seeds[i];
    let who: Favoriter[] = [];
    try {
      who = await api.favoriters(id);
    } catch (e) {
      if (!skippable(e)) throw e;
    }
    by = [...by, { favCount, by: who }];
    if (((i + 1) % SAVE_EVERY === 0 || i === seeds.length - 1) && !(await save({ since: part.since, seeds, by }))) return null;
  }
  return pickTwins(by, me).map(({ id, sim }) => ({ id, sim: Math.round(sim * 1000) / 1000 }));
}

export async function readLists(api: TwinApi, twins: Twins["twins"], now: number, part: Part, save: Save): Promise<Vote[] | null> {
  const votes = new Map<number, Vote>(part.votes?.map(([id, n, day]) => [id, [id, n, day]]));
  for (let i = part.read ?? 0; i < twins.length; i++) {
    let got: Post[] = [];
    try {
      got = await api.favorites(twins[i].id, 1);
    } catch (e) {
      if (!skippable(e)) throw e;
    }
    for (const p of new Map(got.map((p) => [p.id, p])).values()) {
      const day = Math.floor(Date.parse(p.created_at) / DAY);
      if (isExcluded(p) || !(day * DAY > now - VOTE_AGE)) continue;
      const id = e6Number(p.id);
      const v = votes.get(id) ?? [id, 0, day];
      v[1]++;
      votes.set(id, v);
    }
    if (((i + 1) % SAVE_EVERY === 0 || i === twins.length - 1) && !(await save({ since: part.since, read: i + 1, votes: [...votes.values()] }))) return null;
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

export function openTwins(name: string, me: number, epoch: () => string, ask: TwinApi, now: () => number = Date.now): TwinSync {
  const [, NEWS, TWINS] = predKeys(name);
  const store = createStore<Twins | null>(null);
  let stopped = false;
  // (a sign-out or the switch, mid-round: not one more request)
  const live = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    if (stopped) throw new Error("stopped");
    return f(...a);
  };
  const api: TwinApi = { favorites: live(ask.favorites), favoriters: live(ask.favoriters) };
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
    // (another tab may have done it, or some of it)
    const mine = epoch();
    await load();
    if (stopped || epoch() !== mine) return;
    let t: Twins = store.get() ?? { v: 2, epoch: mine, at: 0, lists: 0, twins: [], seeds: [], votes: [] };
    /** what was left of a round of this kind */
    const left = (kind: "seeds" | "read"): Part => (t.part?.[kind] !== undefined && now() - t.part.since < PART_MS ? t.part : { since: now() });
    const save: Save = (part) => keep((t = { ...t, part }));
    if (now() - t.at > TWINS_MS) {
      const twins = await findTwins(api, me, now(), left("seeds"), save);
      // (the old votes stay in use until the new lists are in)
      if (!twins || !(await keep((t = { ...t, part: undefined, at: now(), lists: 0, twins, seeds: t.part?.seeds?.map(([id]) => id) ?? [] })))) return;
    }
    if (now() - t.lists > LISTS_MS) {
      const votes = await readLists(api, t.twins, now(), left("read"), save);
      const seeds = new Set(t.seeds);
      if (votes) await keep({ ...t, part: undefined, lists: now(), votes: votes.filter(([id]) => !seeds.has(id)) });
    }
  };
  /** after a failure it waits longer each time, up to half a day */
  let fails = 0;
  let wait = 0;

  return {
    store,
    load,
    run: () =>
      now() < wait
        ? Promise.resolve()
        : (round ??= go()
            .then(
              () => void (fails = 0),
              () => void (wait = now() + Math.min(12 * 3_600_000, RETRY_MS * 2 ** fails++)),
            )
            .finally(() => (round = null))),
    stop() {
      stopped = true;
    },
  };
}
