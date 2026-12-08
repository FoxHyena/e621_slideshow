/**
 * The Inkbunny favorites' part of For You's profile (S3b, PLAN P10). Apart from `profile.ts`, which the first load carries:
 * only the ranking (state/rec.ts, model.ts) reads these, and they load with For You.
 */
import { countTags, type Profile, type Seed } from "./profile";

/** A short key of the seeds' ids, "" for none: what tells two seed sets of one size apart (the fit's key, the ranking's inputs). */
export function seedKey(ib: readonly number[] | undefined): string {
  if (!ib?.length) return "";
  let h = 0;
  for (const id of ib) h = (Math.imul(h, 31) + id) | 0;
  return `${ib.length}:${(h >>> 0).toString(36)}`;
}

/** What a seed contributes, as one string: its id, rating and tags, with the categories and the tags in each sorted. */
function seedSig(s: Seed): string {
  const cats = Object.entries(s.tags)
    .filter(([, t]) => t && t.length > 0)
    .map(([c, t]) => `${c}:${[...t!].sort().join(",")}`)
    .sort();
  return `${s.id}|${s.rating}|${cats.join(";")}`;
}

/** Whether two seed lists give the profile the same thing: the same seeds with the same ratings and tags, in any order. */
export function sameSeeds(a: readonly Seed[], b: readonly Seed[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const x = a.map(seedSig).sort();
  const y = b.map(seedSig).sort();
  return x.every((s, i) => s === y[i]);
}

/**
 * The profile as if the matched Inkbunny favorites were e621 favorites (S3b, PLAN P10): each counts once,
 * after the real ones (so `favIds[0]`, where an incremental sync stops, stays e621's newest), and a seed
 * the account has favorited on e621 already counts once. With none to add it returns `profile` itself.
 */
export function withSeeds(profile: Profile, seeds: readonly Seed[]): Profile {
  if (seeds.length === 0) return profile;
  const known = new Set(profile.favIds);
  const tags = { ...profile.tags };
  const fresh: number[] = [];
  for (const seed of seeds) {
    if (known.has(seed.id)) continue;
    known.add(seed.id);
    fresh.push(seed.id);
    countTags(tags, seed.tags);
  }
  return fresh.length === 0 ? profile : { ...profile, tags, favIds: [...profile.favIds, ...fresh], ib: fresh };
}
