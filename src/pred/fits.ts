/** Pred mode's fits, and the worker they run in. Without workers they run here, one after another. */
import type { FavFeatures, Learned, Negatives } from "@/lib/recommend/model";
import type { Kept } from "@/lib/recommend/pred/memory";
import { cleanProfile, fitFavorites, fitLooks, type LooksFit } from "@/lib/recommend/pred/model";
import type { Profile } from "@/lib/recommend/profile";

export type Ask =
  | { what: "favs"; profile: Profile; favs: FavFeatures; neg: Negatives }
  | { what: "looks"; kept: Pick<Kept, "looks" | "feats" | "no"> };
export type Got<A extends Ask> = A extends { what: "favs" } ? { profile: Profile; fit: Learned } : LooksFit;

export function runFit(ask: Ask): { profile: Profile; fit: Learned } | LooksFit {
  if (ask.what === "looks") return fitLooks(ask.kept);
  const profile = cleanProfile(ask.profile, ask.favs);
  return { profile, fit: fitFavorites(profile, ask.favs, ask.neg) };
}

export interface Fitter {
  fit<A extends Ask>(ask: A): Promise<Got<A>>;
  stop(): void;
}

export function openFitter(): Fitter {
  let worker: Worker | null = null;
  let n = 0;
  const waiting = new Map<number, { ask: Ask; ok: (got: never) => void; no: (e: Error) => void }>();
  const here = async (ask: Ask) => {
    await new Promise((r) => setTimeout(r, 0));
    return runFit(ask);
  };
  const start = () => {
    const w = new Worker(new URL("./fit.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ n: number; got?: unknown; failed?: string }>) => {
      const x = waiting.get(e.data.n);
      waiting.delete(e.data.n);
      if (e.data.failed !== undefined) x?.no(new Error(e.data.failed));
      else x?.ok(e.data.got as never);
    };
    // a browser that won't start it: what was asked runs here, and so does the rest
    w.onerror = () => {
      dead = true;
      worker = null;
      w.terminate();
      for (const [k, x] of [...waiting]) {
        waiting.delete(k);
        void here(x.ask).then((got) => x.ok(got as never), x.no);
      }
    };
    return w;
  };
  let dead = typeof Worker === "undefined";
  return {
    fit: <A extends Ask>(ask: A) =>
      new Promise<Got<A>>((ok, no) => {
        if (!dead && !worker) {
          try {
            worker = start();
          } catch {
            dead = true;
          }
        }
        if (dead || !worker) return void here(ask).then((g) => ok(g as Got<A>), no);
        waiting.set(++n, { ask, ok: ok as never, no });
        worker.postMessage({ n, ask });
      }),
    stop() {
      worker?.terminate();
      worker = null;
      dead = true;
      waiting.clear();
    },
  };
}
