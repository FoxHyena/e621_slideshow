/**
 * What Pred mode learns from (docs/pred-mode/ENGINEERING.md "Learning"): your favorites without what `young.ts` names, and your looks.
 * Pure: the app runs it in a worker, the lab in a process.
 */
import type { Post } from "../../e621/types";
import { features, learnWeights } from "../learn";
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

/** Today's fit (model.ts `fitLearned`), on the clean profile and a sample as clean. */
export function fitFavorites(clean: Profile, favs: FavFeatures, neg: Negatives): Learned {
  const mine = new Set(clean.favIds);
  const positives = clean.favIds.flatMap((id) => (favs.feats[id] ? [favs.feats[id]] : []));
  const others = neg.feats.filter((f, i) => !mine.has(neg.ids[i]) && !isExcludedFeatures(f));
  return { favKey: favKey(clean), negAt: neg.at, weights: [...learnWeights(positives, others)] };
}

/** What the looks taught. `n`: how many posts said something. */
export interface LooksFit {
  n: number;
  nos: number;
  long: [string, number][];
  pass: [string, number][];
}
/** A long look full screen says more than a pause in the feed; "Not interested" more than any pass. */
export const VIEWER_LONG = 1.5;
export const NO_WEIGHT = 5;
/** Posts that said something before the looks count in full; one "Not interested" goes as far as NO_COUNTS of them. */
export const FULL_AT = 300;
const NO_COUNTS = 15;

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
  const all = [...posts.values()];
  // a post looked at long and passed on another time: the long look is what it said
  const fit = (weight: (x: (typeof all)[number]) => number) => {
    const [yes, no] = [all.filter((x) => weight(x) > 0), all.filter((x) => weight(x) === 0)];
    if (!yes.length || !no.length) return [];
    return [...learnWeights(yes.map((x) => x.feats), no.map((x) => x.feats), { weights: [...yes.map(weight), ...no.map(() => 1)] })];
  };
  return {
    n: all.filter((x) => x.long || x.pass).length,
    nos: Object.keys(kept.no).length,
    long: fit((x) => x.long),
    pass: fit((x) => (x.long ? 0 : x.pass)),
  };
}

/** How the looks weigh on a ranking; null while they say nothing. */
export function looksSay(fit: LooksFit | null): LooksSay | null {
  if (!fit?.n || (!fit.long.length && !fit.pass.length)) return null;
  const score = (weights: [string, number][]) => {
    const w = new Map(weights);
    return (p: Post) => features(p).reduce((s, t) => s + (w.get(t) ?? 0), 0);
  };
  return { trust: Math.min(1, (fit.n + fit.nos * NO_COUNTS) / FULL_AT), long: score(fit.long), pass: score(fit.pass) };
}
