/**
 * Pred mode's own read of you (docs/pred-mode/ENGINEERING.md "Learning"): the profile and the fit without what `young.ts` names, and
 * what your looks taught. Made in the background and kept, so a visit ranks at once with the last one. Today's are never changed.
 */
import { bigStorage } from "@/lib/bigStorage";
import { favKey, type FavFeatures, type Learned, type Negatives } from "@/lib/recommend/model";
import type { LooksFit } from "@/lib/recommend/pred/model";
import type { Profile } from "@/lib/recommend/profile";
import { predKeys } from "@/lib/storage";
import type { RecState } from "@/state/rec";
import { createStore, type Store } from "@/state/store";
import type { Fitter } from "./fits";
import type { PredLog } from "./log";

export interface Taste {
  v: 1;
  /** the log's own (log.ts): nothing of before a Clear or a sign-out comes back */
  epoch: string;
  /** whose favorites and which sample `profile` and `fit` were made from: today's favKey, and the sample's time */
  of: string;
  /** …and which saved or shared posts (`yesKey`) */
  yes?: string;
  profile: Profile;
  fit: Learned;
  looks: LooksFit | null;
  /** the looks and "no"s `looks` was fitted on */
  seen: number;
}

/** Fitted again after this many new looks or "no"s. */
export const REFIT_EVERY = 25;
const LOOK_MS = 4000;

export interface TasteKeeper {
  readonly store: Store<Taste | null>;
  load(): Promise<void>;
  /** Whether it is made from the favorites `r` holds (or can't be yet: today's own fit for them isn't in). */
  fresh(r: RecState): boolean;
  stop(): void;
}

interface Source {
  store: Store<RecState>;
  learnedFrom(): Promise<{ favs?: FavFeatures; neg?: Negatives }>;
}

const ofState = (r: RecState): string | null => (r.profile && r.fit && r.fit.favKey === favKey(r.profile) ? `${r.fit.favKey}@${r.fit.negAt}` : null);
/** The saved and shared posts there are, in short: how many, and the newest. Empty: none. */
const yesKey = (log: PredLog) => {
  const at = Object.values(log.store.get().yes ?? {}).map((y) => y.at);
  return at.length ? `${at.length}:${Math.max(...at)}` : "";
};
const count = (log: PredLog) => {
  const k = log.store.get();
  return k.looks.length + 100_000 * Object.keys(k.no).length;
};

export function openTaste(name: string, log: PredLog, rec: Source, fitter: Fitter): TasteKeeper {
  const [, NEWS, , TASTE] = predKeys(name);
  const store = createStore<Taste | null>(null);
  let stopped = false;
  let busy = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const epoch = () => log.store.get().epoch;

  const keep = async (t: Taste) => {
    if (stopped || t.epoch !== epoch()) return;
    store.set(t);
    if (!log.durable) return;
    await bigStorage.update([NEWS, TASTE], ([n]) => ((n as { epoch?: string } | undefined)?.epoch === t.epoch ? { [TASTE]: t } : null));
  };

  const work = async () => {
    const r = rec.store.get();
    const of = ofState(r);
    const mine = epoch();
    let t = store.get();
    const yes = yesKey(log);
    if (r.name === name && of && r.profile && (t?.of !== of || (t.yes ?? "") !== yes)) {
      const { favs, neg } = await rec.learnedFrom();
      // (a favorite whose tags aren't in yet can't be told apart: the sync that brings them comes round again)
      if (favs && neg && r.profile.favIds.every((id) => favs.feats[id])) {
        const { profile, fit } = await fitter.fit({ what: "favs", profile: r.profile, favs, neg, yes: log.store.get().yes });
        t = { v: 1, epoch: mine, of, yes, profile, fit, looks: t?.looks ?? null, seen: t?.seen ?? -1 };
        await keep(t);
      }
    }
    const k = log.store.get();
    if (!t || k.epoch !== mine) return;
    const n = count(log);
    if (n !== t.seen && (n < t.seen || n - t.seen >= REFIT_EVERY || t.looks === null)) {
      const looks = await fitter.fit({ what: "looks", kept: { looks: k.looks, feats: k.feats, no: k.no } });
      await keep({ ...t, looks, seen: n });
    }
  };

  const go = () => {
    timer = undefined;
    if (stopped) return;
    if (busy) return void (again = true);
    busy = true;
    void work()
      .catch(() => {})
      .finally(() => {
        busy = false;
        if (again) soon();
        again = false;
      });
  };
  const soon = (ms = 0) => {
    if (!stopped) timer ??= setTimeout(go, ms);
  };
  const un = [
    rec.store.subscribe(() => {
      if (ofState(rec.store.get()) !== store.get()?.of) soon();
    }),
    log.store.subscribe(() => {
      const t = store.get();
      if (t && t.epoch !== epoch()) {
        // Clear: the favorites' part is not from looks, so it stays, unless saved or shared posts are in it
        store.set(t.yes ? null : { ...t, epoch: epoch(), looks: null, seen: -1 });
        soon();
      } else soon(LOOK_MS);
    }),
  ];

  return {
    store,
    async load() {
      const t = log.durable ? ((await bigStorage.get(TASTE)) as Taste | undefined) : undefined;
      if (t && t.v === 1 && t.epoch === epoch() && t.profile && t.fit?.telling) store.set(t);
      soon();
    },
    fresh: (r) => {
      const of = ofState(r);
      return of === null || store.get()?.of === of;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      un.forEach((f) => f());
      fitter.stop();
    },
  };
}
