/** This visit's looks, for what comes next (src/lib/recommend/pred/mood.ts). In memory only: a reload is a new mood. */
import { likedBy, longLimits, saysOf, withoutFav, type Did, type Look } from "@/lib/recommend/pred/looks";
import { MOOD_MS, moodOf } from "@/lib/recommend/pred/mood";
import type { LooksFit } from "@/lib/recommend/pred/model";
import type { PredLog } from "./log";

/** The list is put in order again after this many looks, at most this often, by the newest FELT_MAX. */
export const FEEL_EVERY = 4;
export const FEEL_MS = 8000;
const FELT_MAX = 150;
/** Looks before what they're worth is known. */
const KNOWN_AT = 150;
const MEANT: readonly Did[] = ["fav", "save", "share"];
const meant = (l: Look) => !!l.did?.some((d) => MEANT.includes(d));

export interface Tonight {
  felt(l: Look, feats: string[]): void;
  /** Not interested, or null: taken back */
  no(id: number, feats: string[] | null): void;
  /** saved or shared, in front or not */
  yes(id: number, feats: string[]): void;
  /** the favorite was taken back */
  unfav(id: number): void;
  stop(): void;
}

export function openTonight(log: Pick<PredLog, "store">, feel: (mood: ReturnType<typeof moodOf>) => void, fit: () => LooksFit | null = () => null, now: () => number = Date.now): Tonight {
  let all: { l: Look; feats: string[]; no?: boolean; yes?: boolean }[] = [];
  let epoch = log.store.get().epoch;
  let last = 0;
  let fresh = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const add = (x: (typeof all)[number]) => {
    // Clear, or a sign-out, forgets tonight too
    const e = log.store.get().epoch;
    if (e !== epoch) all = [];
    epoch = e;
    // a look told again, longer, is the same look
    all = [...all.filter((o) => o.l.id !== x.l.id || o.no || x.no || (o.yes || x.yes ? !(o.yes && x.yes) : o.l.at !== x.l.at)), x].slice(-FELT_MAX);
    fresh++;
    if (timer || fresh < FEEL_EVERY || now() - last < FEEL_MS) return;
    // (after the scroll's own work)
    timer = setTimeout(() => {
      timer = undefined;
      fresh = 0;
      last = now();
      if (log.store.get().epoch !== epoch) return;
      const limit = longLimits(log.store.get().looks);
      const known = fit();
      const recent = all.filter((f) => f.l.at > now() - MOOD_MS);
      // (a save in front is in its look too: said once)
      const looked = new Set(recent.filter((f) => !f.yes && meant(f.l)).map((f) => f.l.id));
      const lately = recent.filter((f) => !f.yes || !looked.has(f.l.id));
      // (back from a post that was opened, scrolling on isn't passing on it)
      const opened = new Set(lately.filter((f) => f.l.did?.includes("open")).map((f) => f.l.id));
      const said = (l: Look) => {
        const s = saysOf(l, limit);
        return s === "pass" && opened.has(l.id) && !l.did?.length ? null : s;
      };
      feel(moodOf(lately.map((f) => ({ feats: f.feats, said: f.no ? null : said(f.l), much: likedBy(f.l, limit), fav: meant(f.l), no: f.no })), known && known.n >= KNOWN_AT ? known.sure.long : 1));
    }, 0);
  };
  return {
    felt: (l, feats) => add({ l, feats }),
    no(id, feats) {
      if (feats) add({ l: { id, at: now(), s: "feed", m: "image" }, feats, no: true });
      else all = all.filter((f) => !f.no || f.l.id !== id);
    },
    yes: (id, feats) => add({ l: { id, at: now(), s: "feed", m: "image", did: ["save"] }, feats, yes: true }),
    unfav(id) {
      all = all.map((f) => (f.l.id === id && f.l.did ? { ...f, l: { ...f.l, did: withoutFav(f.l.did) } } : f));
    },
    stop: () => clearTimeout(timer),
  };
}
