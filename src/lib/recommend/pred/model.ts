/**
 * What Pred mode learns from (docs/pred-mode/ENGINEERING.md "Learning"): your favorites without what `young.ts` names, and your looks.
 * Pure: the app runs it in a worker, the lab in a process.
 */
import type { Post } from "../../e621/types";
import { features, learnWeights, type LearnOptions } from "../learn";
import { favKey, type FavFeatures, type Learned, type Negatives } from "../model";
import type { Profile } from "../profile";
import type { LooksSay } from "./blend";
import { longLimits, saysOf } from "./looks";
import type { Kept } from "./memory";
import { isExcludedFeatures } from "./young";

/** The profile as if the favorites that aren't learned from had never been. The same object when there are none. */
export function cleanProfile(p: Profile, favs: FavFeatures): Profile {
  const out = p.favIds.filter((id) => favs.feats[id] && isExcludedFeatures(favs.feats[id]));
  if (!out.length) return p;
  const drop = new Map<string, number>();
  for (const id of out) for (const t of new Set(favs.feats[id])) drop.set(t, (drop.get(t) ?? 0) + 1);
  const tags: Profile["tags"] = {};
  for (const [t, s] of Object.entries(p.tags)) {
    const n = s.n - (drop.get(t) ?? 0);
    if (n > 0) tags[t] = { ...s, n };
  }
  const gone = new Set(out);
  const ib = p.ib?.filter((id) => !gone.has(id));
  return { ...p, tags, favIds: p.favIds.filter((id) => !gone.has(id)), ...(ib && { ib }) };
}

/**
 * Tags of the upload, not of what's in it: its year, which with favorites set against posts of other months says only when they were made,
 * and its resolution.
 */
export const isUpload = (t: string): boolean => /^(19|20)\d\d$|^(low|hi|absurd|superabsurd)_res$/.test(t);

/**
 * Another way to weigh a tag: as freely as it tells favorites from other posts, the log of how much commoner it is on one side (NBSVM,
 * Wang & Manning 2012). Weighed all alike, the tags nearly every post has come out on top, and one on nine favorites and no other post
 * at all gets a quarter of what "rated explicit" does (docs/pred-mode/RESEARCH.md). And a tag you favorite more than most never counts
 * against a post: related tags share their credit, and one that takes it all leaves the others below zero.
 */
export const TELLING: LearnOptions = { sign: true, room: (pos, neg) => Math.min(3, Math.abs(Math.log(pos / neg))) };
/** Whether Pred mode weighs them so. On ten new people it ranked no better in a week's posts, and better in a month's (LAB.md T). */
export const WEIGH_TELLING = false;

/** For You's fit (model.ts `fitLearned`) on the clean profile and a sample as clean; `telling`: weighed by TELLING, upload tags in the fit, to take what is theirs, and out of what it says. */
export function fitFavorites(clean: Profile, favs: FavFeatures, neg: Negatives, telling: boolean = WEIGH_TELLING): Learned {
  const mine = new Set(clean.favIds);
  const positives = clean.favIds.flatMap((id) => (favs.feats[id] ? [favs.feats[id]] : []));
  const others = neg.feats.filter((f, i) => !mine.has(neg.ids[i]) && !isExcludedFeatures(f));
  const weights = [...learnWeights(positives, others, telling ? TELLING : {})];
  return { favKey: favKey(clean), negAt: neg.at, weights: telling ? weights.filter(([t]) => !isUpload(t)) : weights };
}

/** What the looks taught. `n`: how many posts said something. */
export interface LooksFit {
  n: number;
  nos: number;
  long: [string, number][];
  pass: [string, number][];
  /** how well half of them foretells the other half, 0 (no better than chance) to 1: someone who stops at anything teaches nothing */
  sure: { long: number; pass: number };
}
/** A long look full screen says more than a pause in the feed; "Not interested" more than any pass. */
export const VIEWER_LONG = 1.5;
export const NO_WEIGHT = 5;
/** Posts that said something before the looks count in full; one "Not interested" goes as far as NO_COUNTS of them. */
export const FULL_AT = 300;
const NO_COUNTS = 15;
/** How often a post looked at long must score above one that wasn't, on looks the fit hasn't seen: chance is 0.5. (LAB.md, C) */
const SURE_FROM = 0.52;
const SURE_AT = 0.6;

/** How often a `yes` scores above a `no` (ties count half). */
export function auc(yes: readonly number[], no: readonly number[]): number {
  if (!yes.length || !no.length) return 0.5;
  const all = [...yes.map((v) => ({ v, y: 1 })), ...no.map((v) => ({ v, y: 0 }))].sort((a, b) => a.v - b.v);
  let ranks = 0;
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j < all.length && all[j].v === all[i].v) j++;
    for (let k = i; k < j; k++) if (all[k].y) ranks += (i + j + 1) / 2;
    i = j;
  }
  return (ranks - (yes.length * (yes.length + 1)) / 2) / (yes.length * no.length);
}

export function fitLooks(kept: Pick<Kept, "looks" | "feats" | "no">): LooksFit {
  const limit = longLimits(kept.looks);
  /** each post once, by the strongest thing it said */
  const posts = new Map<number, { feats: string[]; long: number; pass: number }>();
  for (const l of kept.looks) {
    const feats = kept.feats[l.id];
    if (!feats || isExcludedFeatures(feats)) continue;
    const x = posts.get(l.id) ?? { feats, long: 0, pass: 0 };
    const said = saysOf(l, limit);
    if (said === "long") x.long = Math.max(x.long, l.s === "viewer" || l.s === "page" ? VIEWER_LONG : 1);
    if (said === "pass") x.pass = 1;
    posts.set(l.id, x);
  }
  for (const [id, no] of Object.entries(kept.no)) if (!isExcludedFeatures(no.feats)) posts.set(Number(id), { feats: no.feats, long: 0, pass: NO_WEIGHT });
  // (halves by a scrambled id: every other post would follow any rhythm the feed has)
  const all = [...posts].map(([id, x]) => ({ ...x, half: (Math.imul(id, 0x9e3779b1) >>> 17) & 1 }));
  // a post looked at long and passed on another time: the long look is what it said
  type Say = (x: (typeof all)[number]) => number;
  const fit = (weight: Say, from = all) => {
    const [yes, no] = [from.filter((x) => weight(x) > 0), from.filter((x) => weight(x) === 0)];
    if (!yes.length || !no.length) return [];
    return [...learnWeights(yes.map((x) => x.feats), no.map((x) => x.feats), { weights: [...yes.map(weight), ...no.map(() => 1)] })];
  };
  /** each half judged by what the other half taught */
  const sure = (weight: Say) => {
    const at = [0, 1].map((half) => {
      const w = new Map(fit(weight, all.filter((x) => x.half === half)));
      const rest = all.filter((x) => x.half !== half).map((x) => ({ yes: weight(x) > 0, v: x.feats.reduce((s, t) => s + (w.get(t) ?? 0), 0) }));
      const [yes, no] = [rest.filter((x) => x.yes), rest.filter((x) => !x.yes)];
      if (!yes.length || !no.length) return 0;
      // less what luck alone does with so few: early on, looks at anything can seem to foretell something
      return auc(yes.map((x) => x.v), no.map((x) => x.v)) - Math.sqrt((yes.length + no.length + 1) / (12 * yes.length * no.length));
    });
    return Math.min(1, Math.max(0, ((at[0] + at[1]) / 2 - SURE_FROM) / (SURE_AT - SURE_FROM)));
  };
  const long: Say = (x) => x.long;
  const pass: Say = (x) => (x.long ? 0 : x.pass);
  return {
    n: all.filter((x) => x.long || x.pass).length,
    nos: Object.keys(kept.no).length,
    long: fit(long),
    pass: fit(pass),
    sure: { long: sure(long), pass: sure(pass) },
  };
}

/** How the looks weigh on a ranking; null while they say nothing. */
export function looksSay(fit: LooksFit | null): LooksSay | null {
  if (!fit?.n || (!fit.long.length && !fit.pass.length)) return null;
  const score = (weights: [string, number][]) => {
    const w = new Map(weights);
    return (p: Post) => features(p).reduce((s, t) => s + (w.get(t) ?? 0), 0);
  };
  const enough = Math.min(1, fit.n / FULL_AT);
  // (a "Not interested" is said on purpose: it counts whatever the looks are worth)
  return {
    trust: { long: enough * fit.sure.long, pass: Math.min(1, enough * fit.sure.pass + (fit.nos * NO_COUNTS) / FULL_AT) },
    long: score(fit.long),
    pass: score(fit.pass),
  };
}
