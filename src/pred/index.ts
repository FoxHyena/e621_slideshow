/** Pred mode's chunk: everything but the door (src/state/pred.ts). Fetched only with the switch on. */
import type { Post } from "@/lib/e621/types";
import { openLog, peekLog, type PredLog } from "./log";
export { peekLog };
import { watch } from "./watch";
import { PredListQueue, PredQueue, type QueueArgs } from "./queue";
import type { SlideQueue } from "@/lib/slideshow/queue";
import type { IdListQueue } from "@/lib/recommend/restore";

/** In no other chunk: a test looks for it to prove that nothing of this was fetched with the switch off. */
export const PRED_MARK = "pred-mode-chunk";

export interface Pred {
  name: string;
  log: PredLog;
  /** a new ranking, from the arguments today's queue takes */
  rank(...args: QueueArgs): PredQueue;
  /** a saved one, from the arguments the restored list takes */
  replay(ids: readonly number[], ...rest: ConstructorParameters<typeof IdListQueue> extends [unknown, ...infer R] ? R : never): PredListQueue;
  /** "Not interested": out of the list, remembered, and undone by the function it answers */
  notInterested(post: Post, queue: SlideQueue | undefined): () => void;
  stop(): Promise<void>;
}

export async function startPred(name: string, remember: boolean): Promise<Pred> {
  performance.mark(PRED_MARK);
  const log = await openLog(name, remember);
  const unwatch = watch((l, post) => log.look(l, post), () => void log.flush());
  return {
    name,
    log,
    rank: (...args) => new PredQueue(log.store.get(), ...args),
    replay: (ids, ...rest) => new PredListQueue(log.store.get(), ids, ...rest),
    notInterested(post, queue) {
      log.no(post);
      queue?.dismiss?.(post.id);
      return () => {
        log.no(post, true);
        queue?.undismiss?.(post.id);
      };
    },
    stop() {
      unwatch();
      return log.stop();
    },
  };
}
