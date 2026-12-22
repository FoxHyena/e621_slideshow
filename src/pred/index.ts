/** Pred mode's chunk: everything but the door (src/state/pred.ts). Fetched only with the switch on. */
import { openLog, type PredLog } from "./log";
import { watch } from "./watch";

/** In no other chunk: a test looks for it to prove that nothing of this was fetched with the switch off. */
export const PRED_MARK = "pred-mode-chunk";

export interface Pred {
  name: string;
  log: PredLog;
  stop(): Promise<void>;
}

export async function startPred(name: string, remember: boolean): Promise<Pred> {
  performance.mark(PRED_MARK);
  const log = await openLog(name, remember);
  const unwatch = watch((l, post) => log.look(l, post), () => void log.flush());
  return {
    name,
    log,
    stop() {
      unwatch();
      return log.stop();
    },
  };
}
