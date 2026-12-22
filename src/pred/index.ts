/** Pred mode's chunk: everything but the door (src/state/pred.ts). Fetched only with the switch on. */
import type { Post } from "@/lib/e621/types";
import { openLog, peekLog, type PredLog } from "./log";
export { peekLog };
import { openFitter } from "./fits";
import { openTaste, type TasteKeeper } from "./taste";
import { getRec } from "@/state/rec";
import { openTwins, twinApi } from "./twinSync";
import { watch } from "./watch";
import type { RankedList } from "@/lib/storage";
import type { Credentials } from "@/lib/e621/client";
import { PredListQueue, PredQueue, type PredOptions, type QueueArgs, type ReplayArgs } from "./queue";

/** In no other chunk: a test looks for it to prove that nothing of this was fetched with the switch off. */
export const PRED_MARK = "pred-mode-chunk";

const TWINS_CHECK_MS = 30 * 60_000;

export interface Pred {
  name: string;
  log: PredLog;
  /** its own profile and fit: what For You ranks with (null until the first one is made) */
  taste: TasteKeeper;
  /** a new ranking, from the arguments today's queue takes */
  rank(how: Pick<PredOptions, "pinned" | "older">, ...args: QueueArgs): PredQueue;
  /** a saved one, from the arguments the restored list takes */
  replay(saved: Pick<RankedList, "ids" | "by">, ...rest: ReplayArgs): PredListQueue;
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

export async function startPred({ name, id, creds, remember }: Account): Promise<Pred> {
  performance.mark(PRED_MARK);
  const log = await openLog(name, remember);
  const unwatch = watch((l, post) => log.look(l, post), () => void log.flush(), () => void log.check());
  // people with your taste: only with Remember, and only for a log that is kept
  const twins = log.durable && id !== null ? openTwins(name, id, () => log.store.get().epoch, twinApi(creds)) : null;
  await twins?.load();
  // behind the page's own requests (the `bg` lane), and looked at again as often as a list could be due
  void twins?.run();
  const taste = openTaste(name, log, getRec(), openFitter());
  await taste.load();
  const again = twins && setInterval(() => void twins.run(), TWINS_CHECK_MS);
  // every list of this visit still in use: a "no" leaves the one being made beside the one on show, too
  let lists: WeakRef<PredQueue | PredListQueue>[] = [];
  const list = <Q extends PredQueue | PredListQueue>(q: Q): Q => {
    lists = [...lists.filter((r) => r.deref()), new WeakRef(q)];
    return q;
  };
  const each = (f: (q: PredQueue | PredListQueue) => void) => lists.forEach((r) => r.deref() && f(r.deref()!));
  return {
    name,
    log,
    taste,
    rank: (how, ...args) => {
      log.settle();
      return list(new PredQueue({ ...how, kept: log.store.get, votes: twins?.store.get()?.votes ?? [], looks: taste.store.get()?.looks ?? null }, ...args));
    },
    replay: (saved, ...rest) => list(new PredListQueue(log.store.get(), taste.store.get()?.looks ?? null, saved, ...rest)),
    notInterested(post) {
      log.no(post);
      each((q) => q.dismiss(post.id));
      return () => {
        log.no(post, true);
        each((q) => q.undismiss(post.id));
      };
    },
    stop() {
      unwatch();
      twins?.stop();
      taste.stop();
      if (again) clearInterval(again);
      return log.stop();
    },
  };
}
