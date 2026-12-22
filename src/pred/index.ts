/** Pred mode's chunk: everything but the door (src/state/pred.ts). Fetched only with the switch on. */
import type { Post } from "@/lib/e621/types";
import { openLog, peekLog, type PredLog } from "./log";
export { peekLog };
import { openTwins, twinApi } from "./twinSync";
import { watch } from "./watch";
import type { Credentials } from "@/lib/e621/client";
import { PredListQueue, PredQueue, type QueueArgs } from "./queue";
import type { SlideQueue } from "@/lib/slideshow/queue";
import type { IdListQueue } from "@/lib/recommend/restore";

/** In no other chunk: a test looks for it to prove that nothing of this was fetched with the switch off. */
export const PRED_MARK = "pred-mode-chunk";

const TWINS_CHECK_MS = 30 * 60_000;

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

export interface Account {
  name: string;
  id: number | null;
  creds: Credentials;
  remember: boolean;
}

export async function startPred({ name, id, creds, remember }: Account): Promise<Pred> {
  performance.mark(PRED_MARK);
  const log = await openLog(name, remember);
  const unwatch = watch((l, post) => log.look(l, post), () => void log.flush());
  // people with your taste: only with Remember, and only for a log that is kept
  const twins = log.durable && id !== null ? openTwins(name, id, () => log.store.get().epoch, twinApi(creds)) : null;
  await twins?.load();
  // behind the page's own requests (the `bg` lane), and looked at again as often as a list could be due
  void twins?.run();
  const again = twins && setInterval(() => void twins.run(), TWINS_CHECK_MS);
  return {
    name,
    log,
    rank: (...args) => new PredQueue(log.store.get(), twins?.store.get()?.votes ?? [], ...args),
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
      twins?.stop();
      if (again) clearInterval(again);
      return log.stop();
    },
  };
}
