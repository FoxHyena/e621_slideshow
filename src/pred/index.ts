/** Pred mode's chunk: everything but the door (src/state/pred.ts). Fetched only with the switch on. */
import type { Post } from "@/lib/e621/types";
import { openLog, peekLog, type PredLog } from "./log";
export { peekLog };
import { openFitter } from "./fits";
import { openTaste, type TasteKeeper } from "./taste";
import { e6Number } from "@/lib/ib/ids";
import { features } from "@/lib/recommend/learn";
import { ARTIST } from "@/lib/recommend/pred/blend";
import { looksSay } from "@/lib/recommend/pred/model";
import { OLD_DEEP, OLD_ENOUGH, OLD_PAGES, oldQueries, topArtists } from "@/lib/recommend/pred/old";
import { isDone } from "@/lib/recommend/pred/memory";
import { isExcluded } from "@/lib/recommend/pred/young";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { artists } from "@/lib/feed/format";
import { getFollows, isFollowed } from "@/state/follows";
import { VISIT_MS } from "@/state/pred";
import { getRec, shownTeamOf } from "@/state/rec";
import { getSnoozes } from "@/state/snoozes";
import { openTonight } from "./tonight";
import { openTwins, sayOf, twinApi } from "./twinSync";
import { watch } from "./watch";
import type { Profile } from "@/lib/recommend/profile";
import type { Overrides } from "@/lib/recommend/weights";
import type { SearchSettings } from "@/lib/settings";
import type { RankedList } from "@/lib/storage";
import type { Credentials } from "@/lib/e621/client";
import { PredListQueue, PredQueue, type Replay, type PredOptions, type QueueArgs, type ReplayArgs } from "./queue";

/** In no other chunk: a test looks for it to prove that nothing of this was fetched with the switch off. */
export const PRED_MARK = "pred-mode-chunk";

const TWINS_CHECK_MS = 30 * 60_000;
/** Unseen posts a new visit needs to begin with; with fewer, it waits for its own ranking. */
const BEGIN_MIN = 10;

/** what the search for older posts to mix in is made from (old.ts) */
export interface OldFrom {
  s: SearchSettings;
  /** the tags For You searches first */
  tags: readonly string[];
  tagLimit: number;
  profile: Profile;
  overrides: Overrides;
}

export interface Pred {
  name: string;
  log: PredLog;
  /** its own profile and fit: what For You ranks with (null until the first one is made) */
  taste: TasteKeeper;
  /** whether what your looks taught weighs on a ranking yet */
  knowsLooks(): boolean;
  /** a new ranking, from the arguments today's queue takes */
  rank(how: Pick<PredOptions, "pinned" | "older"> & { compare?: boolean | "looks"; old?: OldFrom }, ...args: QueueArgs): PredQueue;
  /** a saved one, from the arguments the restored list takes */
  replay(saved: Pick<RankedList, "ids" | "by" | "teams">, how: Replay, ...rest: ReplayArgs): PredListQueue;
  /** whether this is still the visit its last look was in (then you go on where you were) */
  sameVisit(now?: number): boolean;
  /** a ranking's posts you haven't seen, in its order: what a new visit begins with while the next is made. Null: too few to begin with */
  unseen(ids: readonly number[]): number[] | null;
  /** `next` takes over from `was` below what its reader has come near */
  goOn(was: SlideQueue, next: SlideQueue): void;
  /** the ids of a list: all of one of its own, loaded or not */
  idsOf(q: SlideQueue): readonly number[];
  /** "Not interested": out of the list, remembered, and undone by the function it answers */
  notInterested(post: Post): () => void;
  stop(): Promise<void>;
}

export interface Account {
  name: string;
  id: number | null;
  creds: Credentials;
  remember: boolean;
}

/** What a post gets for who made it, as things stand now. */
const byArtist = (p: Post) => (getSnoozes().hides(p) ? ARTIST.snooze : artists(p).some((a) => isFollowed(getFollows().store.get(), a)) ? ARTIST.follow : 0);

/** `wanted`: still to be started; a sign-out or the switch while it loads sends nothing more. */
export async function startPred({ name, id, creds, remember }: Account, wanted: () => boolean = () => true): Promise<Pred> {
  performance.mark(PRED_MARK);
  const log = await openLog(name, remember);
  const tonight = openTonight(log, (mood) => each((q) => q instanceof PredQueue && q.feel(mood)), () => taste.store.get()?.looks ?? null);
  const unwatch = watch(
    (look, post) => {
      // (by the list on show: a ranking waiting for Update ranking, or the one before, may have placed it otherwise)
      const by = shownTeamOf(look.id);
      const l = by ? { ...look, by } : look;
      log.look(l, post);
      if (!isExcluded(post)) tonight.felt(l, features(post));
    },
    (id, saved) => {
      if (saved) {
        log.yes(saved);
        if (!isExcluded(saved)) tonight.yes(id, features(saved));
        return;
      }
      log.unfav(id);
      tonight.unfav(id);
    },
    () => void log.flush(),
    () => void log.check(),
  );
  // people with your taste: only with Remember, and only for a log that is kept
  const twins = log.durable && id !== null ? openTwins(name, id, () => log.store.get().epoch, twinApi(creds)) : null;
  await twins?.load();
  const taste = openTaste(name, log, getRec(), openFitter());
  await taste.load();
  // behind the page's own requests (the `bg` lane), and looked at again as often as a list could be due
  if (wanted()) {
    // who you follow, ahead of the ranking's searches: it counts in the first list too (every card asks for it anyway)
    void getFollows().ensure("page");
    void twins?.run();
  }
  const again = twins && setInterval(() => void twins.run(), TWINS_CHECK_MS);
  // every list of this visit still in use: a "no" leaves the one being made beside the one on show, too
  let lists: WeakRef<PredQueue | PredListQueue>[] = [];
  const list = <Q extends PredQueue | PredListQueue>(q: Q): Q => {
    lists = [...lists.filter((r) => r.deref()), new WeakRef(q)];
    return q;
  };
  /** (nothing from before a Clear: twins found since come at their next round) */
  const byTwins = () => sayOf(twins?.store.get() ?? null, log.store.get().epoch, new Set(getRec().store.get().profile?.favIds), Date.now());
  const each = (f: (q: PredQueue | PredListQueue) => void) => lists.forEach((r) => r.deref() && f(r.deref()!));
  return {
    name,
    log,
    taste,
    knowsLooks: () => {
      const say = looksSay(taste.store.get()?.looks ?? null);
      return !!say && say.trust.long + say.trust.pass > 0;
    },
    rank: ({ compare, old: from, ...how }, ...args) => {
      log.settle();
      const old = from && { queries: oldQueries(from.s, from.tags, topArtists(from.profile, from.overrides), from.tagLimit, Date.now(), 1 + Math.floor(Math.random() * 1e6)), pages: OLD_DEEP, enough: { pages: OLD_PAGES, posts: OLD_ENOUGH } };
      // the same coin through a ranking, so a re-sort weaves alike
      const flips: boolean[] = [];
      const coin = compare ? (round: number) => (flips[round] ??= Math.random() < 0.5) : undefined;
      return list(new PredQueue({ ...how, artist: byArtist, old, coin, against: compare === "looks" ? compare : undefined, kept: log.store.get, ...byTwins(), looks: taste.store.get()?.looks ?? null }, ...args));
    },
    replay: (saved, how, ...rest) => list(new PredListQueue(log.store.get, taste.store.get()?.looks ?? null, saved, how, ...rest)),
    sameVisit: (now = Date.now()) => now - (log.store.get().looks.at(-1)?.at ?? 0) < VISIT_MS,
    unseen(ids) {
      const kept = log.store.get();
      const left = ids.filter((id) => !isDone(kept, id));
      return left.length < BEGIN_MIN ? null : left;
    },
    goOn(was, next) {
      if (next instanceof PredQueue && (was instanceof PredQueue || was instanceof PredListQueue)) next.follow(was.head());
    },
    idsOf: (q) => (q instanceof PredQueue || q instanceof PredListQueue ? q.every() : q.posts.map((p) => e6Number(p.id))),
    notInterested(post) {
      log.no(post);
      if (!isExcluded(post)) tonight.no(e6Number(post.id), features(post));
      each((q) => q.dismiss(post.id));
      return () => {
        log.no(post, true);
        tonight.no(e6Number(post.id), null);
        each((q) => q.undismiss(post.id));
      };
    },
    stop() {
      unwatch();
      tonight.stop();
      twins?.stop();
      taste.stop();
      if (again) clearInterval(again);
      return log.stop();
    },
  };
}
