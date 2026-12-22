import type { Post, TagCategoryName } from "../e621/types";
import { NOBODY, NOT_ARTISTS } from "../feed/format";
import { NO_OVERRIDES } from "./empty";
import type { Profile } from "./profile";

/** A tag must be on at least this many favorites to count. One odd favorite is not a taste. */
export const MIN_SUPPORT = 3;
/** Shrinkage: weight scales by n / (n + SHRINK), so small counts are damped. */
export const SHRINK = 5;
/**
 * Share of the favorites at which a tag's weight is halved: weight also scales by s / (s + SHARE_HALF),
 * s = n / favorites. The count damping above is absolute, so with thousands of favorites every tag on
 * 50 of them got full weight, and rare names (an artist or character on 1% of the favorites) hit the
 * lift cap and took every search slot. By share, a tag on 10% of the favorites keeps 83% of its weight
 * and one on 1% keeps 33%, at any profile size. A small profile hardly changes: 3 favorites of 100 is
 * already 3%.
 */
export const SHARE_HALF = 0.02;
/**
 * Share of all e621 posts at which a tag's weight is halved: weight also scales by
 * 1 / (1 + c / SITE_HALF), c = the tag's share of the site. Lift is a log, so it squashes how
 * specific a tag is: male_penetrating_male (3.6% of e621, 9× in one profile) scored 2.2 and a
 * muzzle (0.24%, 20×) 3.0, and with the share damping the broad tag tied the kink. Broad tags
 * also make poor searches: they fill the window with posts anyone might like. The weighting
 * exists to find what is unusually common in someone's favorites and not on e621 at large
 * (owner), so a tag on 1% of the site keeps half its weight and one on 3.6% keeps 22%.
 */
export const SITE_HALF = 0.01;
/**
 * Lift is capped at "50× more common in your favorites than on e621". Past
 * that, rarer isn't more telling: without the cap an artist with 500 posts and
 * 9 favorites (190×) outweighed a kink on 20% of the favorites (33×), and rare
 * tags crowded out the ones that actually describe the favorites. Above the
 * cap, how many favorites carry the tag decides.
 */
export const MAX_LIFT = Math.log(50);

/**
 * Meta tags (hi_res, 2024, ...) say nothing about taste. Artists get no bonus:
 * they're already rare on the site, which the lift rewards on its own.
 * Characters count half (owner: "characters weighted less"): as rare as
 * artists, they hit the lift cap after a few dozen favorites and topped every
 * list, though a character says less about a picture than what is in it.
 */
export const CAT_MULT: Record<TagCategoryName, number> = {
  artist: 1,
  character: 0.5,
  species: 1,
  general: 1,
  copyright: 0.5,
  lore: 0.5,
  contributor: 0.5,
  meta: 0,
  invalid: 0,
};

/**
 * Artist-category tags that say nothing about taste: e621's do-not-post and content-warning marks
 * (`avoid_posting` was a heavy favoriter's strongest tag) and its placeholders for no one.
 */
export const notTaste = (tag: string) => NOT_ARTISTS.has(tag) || NOBODY.has(tag);

/**
 * At most this share of the searched tags are names, artists and characters together (pins
 * aside), when there are other tags to search. Names are rare on e621, so lift tops out for any
 * artist or character favorited a few dozen times, and for someone with many favorites every
 * searched slot went to one. The rest still count when ranking.
 */
export const NAME_SHARE = 1 / 3;

/** Whether a tag category names someone: an artist or a character. */
export const isName = (cat: TagCategoryName | undefined) => cat === "artist" || cat === "character";

export interface Overrides {
  pinned: string[];
  muted: string[];
  /**
   * Tune's "Filter artists": For You's taste ignores artist tags (a pinned one still counts),
   * so it ranks by what is in a picture, not who drew it. Off when missing (older saves).
   */
  noArtists?: boolean;
}

export { NO_OVERRIDES } from "./empty";

/**
 * Lift of each tag: how much more common it is among the favorites than across e621.
 * `globalCounts` is post_count per tag; `nSite` is the total post count. Tags without
 * a global count are skipped, since their lift can't be measured.
 */
export function computeWeights(
  profile: Profile,
  globalCounts: Record<string, number>,
  nSite: number,
  overrides: Overrides = NO_OVERRIDES,
  /** SHARE_HALF; 0 turns the share damping off (the backtest compares) */
  shareHalf = SHARE_HALF,
  /** SITE_HALF; 0 turns the site-breadth damping off (the backtest compares) */
  siteHalf = SITE_HALF,
): Map<string, number> {
  const weights = new Map<string, number>();
  const nFav = profile.favIds.length;
  if (nFav > 0 && nSite > 0) {
    for (const [tag, { n, cat }] of Object.entries(profile.tags)) {
      const count = globalCounts[tag];
      if (n < MIN_SUPPORT || !count || notTaste(tag) || (overrides.noArtists && cat === "artist")) continue;
      const share = n / nFav;
      const site = count / nSite;
      const lift = Math.min(MAX_LIFT, Math.log(share / site));
      const breadth = siteHalf ? 1 / (1 + site / siteHalf) : 1;
      const w = Math.max(0, lift) * (n / (n + SHRINK)) * (share / (share + shareHalf)) * breadth * CAT_MULT[cat];
      if (w > 0) weights.set(tag, w);
    }
  }
  const max = Math.max(1, ...weights.values());
  for (const tag of overrides.pinned) weights.set(tag, max);
  for (const tag of overrides.muted) weights.delete(tag);
  return weights;
}

/** The `k` highest-weighted tags, strongest first. */
export function topTags(weights: Map<string, number>, k: number): string[] {
  return [...weights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, k)
    .map(([tag]) => tag);
}

/** What a tag brings along on e621: every tag it implies, followed all the way (sync.ts `impliedBy`). */
export type Implied = (tag: string) => readonly string[];
const NO_IMPLIED: Implied = () => [];

/**
 * A broader tag is covered when at least this share of its favorites carry a narrower tag that implies
 * it. e621 puts a tag's implications on every post that has it, so hypnotic_visor's favorites all carry
 * hypnotic_device too; when hypnotic_device has no favorites of its own (85 of 85 have the visor), the
 * two are one taste counted twice. 95%: in a backtest account's top 150 tags, every pair at 95% or more
 * was one thing (dobermann and pinscher 100%, chastity_cage and chastity_device 95.3%); husky had 90%
 * of nordic_sled_dog's favorites, the rest other sled dogs.
 */
export const COVER_SHARE = 0.95;

/**
 * Broader tags that say nothing their narrower tag doesn't (COVER_SHARE), each with the tag that covers
 * it: for the search they add only posts the favorites pass over, and when ranking they count the
 * narrower tag a second time. Owner (2026-11-28), on a friend's "some tags overlap almost 100%". Only
 * tags with a weight cover or are covered, so a muted or filtered-out tag covers nothing; a pinned tag
 * is never covered. When a covering tag is covered in turn, the narrowest one that covers it too is named.
 */
export function coveredTags(
  profile: Profile,
  weights: ReadonlyMap<string, number>,
  implied: Implied,
  overrides: Overrides = NO_OVERRIDES,
  /** COVER_SHARE; the backtest tries others */
  share = COVER_SHARE,
): Map<string, string> {
  const direct = new Map<string, string>();
  for (const narrow of weights.keys()) {
    const n = profile.tags[narrow]?.n ?? 0;
    for (const broad of implied(narrow)) {
      const nb = profile.tags[broad]?.n ?? 0;
      if (!weights.has(broad) || overrides.pinned.includes(broad) || nb === 0 || n / nb < share) continue;
      // the narrower tag on the most of its favorites, then the stronger one
      const prev = direct.get(broad);
      const pn = prev ? (profile.tags[prev]?.n ?? 0) : -1;
      if (!prev || n > pn || (n === pn && (weights.get(narrow) ?? 0) > (weights.get(prev) ?? 0))) direct.set(broad, narrow);
    }
  }
  // name the narrowest tag that still covers it on its own (so Tune's "N with X" stays at 95% or more)
  const nb = (t: string) => profile.tags[t]?.n ?? 0;
  const out = new Map<string, string>();
  for (const [broad, first] of direct) {
    let by = first;
    for (const seen = new Set([broad]); ; ) {
      seen.add(by);
      const next = direct.get(by);
      if (!next || seen.has(next) || !implied(next).includes(broad) || nb(next) / nb(broad) < share) break;
      by = next;
    }
    out.set(broad, by);
  }
  return out;
}

/** The weights without the covered tags (`coveredTags`). */
export function withoutCovered(weights: Map<string, number>, covered: ReadonlyMap<string, string>): Map<string, number> {
  if (covered.size === 0) return weights;
  const out = new Map(weights);
  for (const t of covered.keys()) out.delete(t);
  return out;
}

export type SearchKind = "pinned" | "signature";

interface PlannedSearch {
  tag: string;
  kind: SearchKind;
}

/**
 * Which profile tags the candidate search uses, strongest first: pins, then
 * the highest-weight ("signature") tags up to `breadth`, with no more than
 * NAME_SHARE of them names (`isName`: artists, characters) while other tags are left.
 *
 * A tag isn't searched beside a broader tag it implies (`implied`): `~husky ~nordic_sled_dog` finds
 * what `~nordic_sled_dog` alone does, so the narrower tag's slot goes to the next tag. It still counts
 * when ranking.
 *
 * Searching by cover (weight × favorites) as well kept the pool larger, but
 * with generic tags like `canine` and `sex` that the weighting exists to
 * ignore. Pool size isn't the goal, so weight alone decides.
 */
export function searchPlan(
  weights: Map<string, number>,
  overrides: Overrides,
  breadth: number,
  isName: (tag: string) => boolean = () => false,
  implied: Implied = NO_IMPLIED,
): PlannedSearch[] {
  const pins = overrides.pinned.filter((t) => weights.has(t)).slice(0, breadth);
  const pinned = pins.map((tag): PlannedSearch => ({ tag, kind: "pinned" }));
  const slots = Math.max(0, breadth - pins.length);
  // a pin finds its narrower tags already
  const ranked = topTags(weights, weights.size).filter((t) => !pins.includes(t) && !implied(t).some((b) => pins.includes(b)));
  const picked: string[] = [];
  const found = (t: string) => implied(t).some((b) => picked.includes(b));
  // a broader tag takes the place of the narrower ones it finds anyway
  const take = (t: string) => {
    for (let i = picked.length - 1; i >= 0; i--) if (implied(picked[i]).includes(t)) picked.splice(i, 1);
    picked.push(t);
  };
  // names up to their share; past it they wait, and fill in only if other tags run out
  const nameCap = Math.ceil(slots * NAME_SHARE);
  for (const t of ranked) {
    if (picked.length >= slots) break;
    if (found(t)) continue;
    if (!isName(t) || picked.filter(isName).length < nameCap) take(t);
  }
  for (const t of ranked) {
    if (picked.length >= slots) break;
    if (!picked.includes(t) && !found(t)) take(t);
  }
  const signature = ranked.filter((t) => picked.includes(t)).map((tag): PlannedSearch => ({ tag, kind: "signature" }));
  return [...pinned, ...signature];
}

/**
 * The tags of a post that another of its weighted tags implies (`implied`): it has them because it has
 * that narrower tag ("chastity device" on a "chastity cage" post), so when ranking by tag match they
 * add nothing of their own (`scorePost`). Owner, 2026-11-28: two tags of one idea shouldn't both count.
 */
export function impliedWithin(tags: readonly string[], weights: ReadonlyMap<string, number>, implied: Implied): Set<string> {
  const out = new Set<string>();
  for (const t of tags) if ((weights.get(t) ?? 0) > 0) for (const b of implied(t)) if (b !== t) out.add(b);
  return out;
}

/** `implied` without the pinned tags: a pin counts on every post that has it (as coveredTags never covers one). */
export function exceptPinned(implied: Implied, pinned: readonly string[]): Implied {
  if (pinned.length === 0) return implied;
  return (t) => implied(t).filter((b) => !pinned.includes(b));
}

/**
 * A tag whose e621 count isn't known is damped as one on SITE_HALF of the site would be: halved. Tags
 * are looked up only when MIN_SUPPORT favorites carry them, so an unknown one is a rare favorite tag
 * whose breadth can't be told, neither a sure signature nor a sure everyday tag.
 */
const UNKNOWN_BREADTH = 0.5;

/**
 * The learned weights as reasons (the marked tags, Post info's "For you because"): each scaled by how
 * specific the tag is on e621, the site-breadth damping `computeWeights` gives tag match (SITE_HALF).
 * The learned ranking compares the favorites against a sample of all of e621, so the everyday tags
 * of someone's favorites (male/male, male, mammal) weighed most there and named almost every card
 * (before model.ts TELLING),
 * though nearly every post For You searched carries them too. Owner, 2026-12-07, on a card marked
 * "male/male" and "male": "really generic tags... confusing why they showed up versus others". The
 * ranking itself is unchanged; only which of its tags are named. A pin is named as it weighs.
 */
export function reasonWeights(
  learned: ReadonlyMap<string, number>,
  globalCounts: Readonly<Record<string, number>>,
  nSite: number,
  pinned: readonly string[] = [],
  siteHalf = SITE_HALF,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [tag, w] of learned) {
    if (w <= 0) continue;
    const count = globalCounts[tag];
    const breadth = pinned.includes(tag) ? 1 : count && nSite > 0 ? 1 / (1 + count / nSite / siteHalf) : UNKNOWN_BREADTH;
    out.set(tag, w * breadth);
  }
  return out;
}

/**
 * Why For You picked a post: its tags with the strongest positive weights, strongest first (Post
 * info's "For you because you fav otter and cozy a lot", and the marked tags on a For You card).
 * The weights are the ones that ranked it: the learned ones when there are, else tag match, where a
 * tag another one implies counts for nothing (`impliedWithin`) and so isn't a reason either.
 */
export function pickedFor(
  post: Pick<Post, "tags">,
  weights: ReadonlyMap<string, number>,
  n = 2,
  implied: Implied = NO_IMPLIED,
  /**
   * Which implications keep a broader tag from being named. "weighted" (tag match): any weighted narrower
   * tag on the post, as it then adds nothing to the score. "named" (the learned ranking, where every tag
   * counts in full): only a narrower tag named before it, so a broader tag that counted isn't hidden by a
   * weak one that isn't named (a review of 2026-12-07).
   */
  held: "weighted" | "named" = "weighted",
): string[] {
  const tags = Object.values(post.tags)
    .flat()
    .filter((t): t is string => !!t);
  const ranked = tags.filter((t) => (weights.get(t) ?? 0) > 0).sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0));
  if (held === "weighted") {
    const out = impliedWithin(tags, weights, implied);
    return ranked.filter((t) => !out.has(t)).slice(0, n);
  }
  const named: string[] = [];
  for (const t of ranked) {
    if (named.length >= n) break;
    if (!named.some((m) => m !== t && implied(m).includes(t))) named.push(t);
  }
  return named;
}
