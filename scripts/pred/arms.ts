// The rankings the lab compares. Each takes an account's window and a comparison sample, and gives the order.
import type { Post } from "../../src/lib/e621/types";
import { mediaKind } from "../../src/lib/e621/types";
import { features, learnedScore } from "../../src/lib/recommend/learn";
import { cohortQuality, percentiles, rankAll, type Ranked } from "../../src/lib/recommend/rank";
import { AGREE_FULL, agreed, BLEND, blend, POPULAR } from "../../src/lib/recommend/pred/blend";
import { ASK_MAX, MIN_AGREE, twinCounts, twinTrust } from "../../src/lib/recommend/pred/twins";
import { mix, TRY_EVERY, TRY_NEAR, unsure, STRETCH } from "../../src/lib/recommend/pred/mix";
import { isUpload, TELLING } from "../../src/lib/recommend/model";
import { fitLooks, looksSay } from "../../src/lib/recommend/pred/model";
import { inMood, MOOD, moodOf, type Felt } from "../../src/lib/recommend/pred/mood";
import { DAY } from "./data";
import { type Against, type LabFit, type Loaded } from "./load";

export const BASELINE = "today";
type Arm = (x: Loaded, sample: number) => Post[] | Promise<Post[]>;
const tasteOf = (x: Loaded, s: number) => x.taste?.(s) ?? ((p: Post) => learnedScore(p, x.learned(s)));

const today: Arm = (x, s) => rankAll(x.pool.ranked, 1, (r) => learnedScore(r.post, x.learned(s))).map((r) => r.post);

/** Taste from the favorites made before the hidden ones, the newer counting more (`half`: how many newer ones halve a favorite's say). */
const past = (half: number, quality = 1): Arm => (x, s) => rankAll(x.pool.ranked, quality, (r) => learnedScore(r.post, x.before(s, half))).map((r) => r.post);
/** Popularity counting less, or more. */
const popular = (quality: number): Arm => (x, s) => rankAll(x.pool.ranked, quality, (r) => tasteOf(x, s)(r.post)).map((r) => r.post);

/** The window's posts your twins favorited that For You's own search didn't find. */
function fromTwins(x: Loaded, ok: (id: number) => boolean = () => true): Ranked[] {
  const have = new Set(x.pool.ranked.map((r) => x.idOf(r.post)));
  const mine = new Set(x.pool.train.map(x.idOf));
  const out: Ranked[] = [];
  for (const posts of x.twinFavs.values()) {
    for (const post of posts) {
      const id = x.idOf(post);
      if (have.has(id) || mine.has(id) || !ok(id) || Date.parse(post.created_at) < x.at - x.pool.days * DAY) continue;
      if (!post.files.original.url || mediaKind(post) === "other") continue;
      have.add(id);
      out.push({ post, score: 0, reasons: [] });
    }
  }
  return out;
}

/** The posts the app would ask for: enough twins agree, the most agreed on first, and no more than it asks. */
function asked(x: Loaded, n: Map<number, number>): (id: number) => boolean {
  const born = new Map([...x.twinFavs.values()].flat().map((p) => [x.idOf(p), Date.parse(p.created_at)]));
  const ids = [...n].filter(([id, k]) => k >= MIN_AGREE && born.get(id)! >= x.at - x.pool.days * DAY).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const ok = new Set(ids.slice(0, ASK_MAX).map(([id]) => id));
  return (id) => ok.has(id);
}

/** Twins, as far as they've earned it by what they agreed on before the window (the app also has the window itself to go by). */
function trusted(x: Loaded): number {
  const born = new Map([...x.twinFavs.values()].flat().map((p) => [x.idOf(p), Date.parse(p.created_at)]));
  const before = [...twinCounts(x.twins, x.twinFavs)].filter(([id]) => !x.seeds.has(id) && born.get(id)! < x.at - x.pool.days * DAY && born.get(id)! >= x.at - Math.max(60, x.pool.days + 30) * DAY);
  return twinTrust(before, new Set(x.pool.train.map(x.idOf)));
}
const earned = (quality = 1): Arm => (x, s) => {
  const trust = trusted(x);
  return trust ? agree(BLEND.twins * trust, AGREE_FULL, quality)(x, s) : popular(quality)(x, s);
};

/** How much popularity counts for this person: what would have found most of what they favorited in the three weeks before the window. */
const WEIGHTS = [0, 0.25, 0.5, 1, 1.5];
const own = new WeakMap<Loaded, Promise<number>>();
function weightOf(x: Loaded): Promise<number> {
  let w = own.get(x);
  if (!w) own.set(x, (w = (async () => {
    const m = await x.month();
    const past = m.pool.ranked.filter((r) => Date.parse(r.post.created_at) < x.at - 7 * DAY);
    const liked = past.filter((r) => m.pool.hidden.has(x.idOf(r.post))).length;
    if (liked < 10) return 0.5;
    const hits = await Promise.all(WEIGHTS.map(async (q) => {
      let n = 0;
      for (let s = 0; s < 2; s++) n += rankAll(past, q, (r) => learnedScore(r.post, m.learned(s))).slice(0, 200).filter((r) => m.pool.hidden.has(x.idOf(r.post))).length;
      return n;
    }));
    if (process.env.LAB_SURE) process.stderr.write(`weight ${WEIGHTS[hits.indexOf(Math.max(...hits))]} of ${hits.join(" ")}\n`);
    return WEIGHTS[hits.indexOf(Math.max(...hits))];
  })()));
  return w;
}
/** That weight on the week; half on the month, which the three weeks before are part of. */
const learnedWeight: Arm = async (x, s) => mixed(earned(x.pool.days === 7 ? await weightOf(x) : 0.5))(x, s);

/** Only twins who agree count: nothing for one, the whole weight at `full` of them. Their finds need MIN_AGREE. As the app does it. */
const agree = (w: number = BLEND.twins, full = AGREE_FULL, quality = 1): Arm => (x, s) => {
  const n = twinCounts(x.twins, x.twinFavs);
  const all = [...x.pool.ranked, ...fromTwins(x, asked(x, n))];
  const v = blend(all.map((r) => r.post), tasteOf(x, s), new Map(), { quality, twins: 0, long: 0, pass: 0 });
  return all
    .map((r, i) => ({ post: r.post, v: v[i] + w * agreed(n.get(x.idOf(r.post)) ?? 0, full) }))
    .sort((a, b) => b.v - a.v || x.idOf(b.post) - x.idOf(a.post))
    .map((r) => r.post);
};

/** An order, as it is shown: artists held apart, and tries, as the app does it. */
const mixed = (arm: Arm, every = TRY_EVERY): Arm => async (x, s) => {
  const order = await arm(x, s);
  const near = order.slice(0, TRY_NEAR);
  return mix(order, { every, tries: every ? unsure(near, x.learned(s), cohortQuality(order)) : [] }).posts;
};

/** The same dice every run. */
const dice = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
/**
 * People to look at posts for the lab, which has no looks of anyone. "keen" stops at what they would go on to favorite (four times in
 * five) and flings past most of the rest; "random" stops and flings with no taste at all; "asleep" leaves everything open as long.
 */
type Viewer = "keen" | "random" | "asleep";
const looksAt = (who: Viewer, liked: boolean, roll: () => number): "long" | "pass" | null => {
  const r = roll();
  if (who === "asleep") return "long";
  if (who === "random") return r < 0.15 ? "long" : r < 0.65 ? "pass" : null;
  return liked ? (r < 0.8 ? "long" : null) : r < 0.08 ? "long" : r < 0.65 ? "pass" : null;
};
/** how long that is: spread out, as real looks are */
const MS = { long: [8000, 20_000], pass: [320, 1400], none: [1600, 6000] };
const msOf = (said: "long" | "pass" | null, roll: () => number) => {
  const [lo, hi] = MS[said ?? "none"];
  return Math.round(lo + roll() * (hi - lo));
};

const months = new WeakMap<Loaded, Promise<Loaded>>();
/** What a viewer's looks at the three weeks before the last one taught. */
async function looksFit(x: Loaded, s: number, who: Viewer, shown = 400) {
  if (!months.has(x)) months.set(x, x.month());
  const m = await months.get(x)!;
  const roll = dice(1000 + s);
  const past = (await today(m, s)).filter((p) => Date.parse(p.created_at) < x.at - 7 * DAY).slice(0, shown);
  const seen = past.map((p, i) => ({ id: x.idOf(p), at: i, s: "feed" as const, m: "image" as const, ms: msOf(looksAt(who, m.pool.hidden.has(x.idOf(p)), roll), roll) }));
  return fitLooks({ looks: seen, no: {}, feats: Object.fromEntries(past.map((p) => [x.idOf(p), features(p)])) });
}

/** C: ranks the week by those looks, beside everything else. */
const looks = (who: Viewer, w = BLEND.long): Arm => async (x, s) => {
  if (x.pool.days !== 7) return earned()(x, s);
  const fit = await looksFit(x, s, who);
  if (process.env.LAB_SURE) process.stderr.write(`${who} long ${fit.sure.long.toFixed(2)} pass ${fit.sure.pass.toFixed(2)}\n`);
  const n = twinCounts(x.twins, x.twinFavs);
  const trust = trusted(x);
  const all = [...x.pool.ranked, ...(trust ? fromTwins(x, asked(x, n)) : [])].map((r) => r.post);
  const v = blend(all, (p) => learnedScore(p, x.learned(s)), n, { ...BLEND, twins: BLEND.twins * trust, quality: 1, long: w, pass: w }, looksSay(fit));
  return all.map((post, i) => ({ post, v: v[i] })).sort((a, b) => b.v - a.v || x.idOf(b.post) - x.idOf(a.post)).map((r) => r.post);
};

/** E: the feed as someone scrolls it, five posts at a time, what's two screens ahead moving with what they stop at. */
const mood = (who: Viewer, w = MOOD, known = false): Arm => async (x, s) => {
  // someone whose looks are known by now: what the three weeks before were worth
  const sure = known && x.pool.days === 7 ? (await looksFit(x, s, who)).sure.long : 1;
  const roll = dice(2000 + s);
  let order = await mixed(earned())(x, s);
  const n = twinCounts(x.twins, x.twinFavs);
  const v = blend(order, (p) => learnedScore(p, x.learned(s)), n, { ...BLEND, twins: BLEND.twins * trusted(x), quality: 1 });
  const value = new Map(order.map((p, i) => [p, v[i]]));
  const felt: Felt[] = [];
  for (let at = 0; at < 200 && at < order.length; at += 5) {
    for (const p of order.slice(at, at + 5)) felt.push({ feats: features(p), said: looksAt(who, x.pool.hidden.has(x.idOf(p)), roll), fav: false });
    const from = Math.max(STRETCH, at + 5 + 4);
    order = [...order.slice(0, from), ...inMood(order.slice(from), (p) => value.get(p)!, moodOf(felt, sure), { before: order.slice(0, from), w })];
  }
  return order;
};

const drop = isUpload;
/** 1 at a tag on 1 post in 20; a rarer one gets more, a commoner one less. */
const rare = (a: number) => (pos: number, neg: number) => {
  const p = (pos + neg) / 2;
  return Math.min(6, (0.0475 / (p * (1 - p))) ** (a / 2));
};
const telling = TELLING.room!;
export const FITS: Record<string, LabFit> = {
  clean: { drop },
  "clean-c20": { drop, C: 0.2 },
  "rare-50": { drop, room: rare(0.5) },
  "rare-100": { drop, room: rare(1) },
  telling: { drop, room: telling },
  sign: { drop, sign: true },
  "rare-50-sign": { drop, room: rare(0.5), sign: true },
  "telling-sign": { drop, room: telling, sign: true },
};
/** Pred mode before U: tags weighed as For You weighed them until then. */
const plain: Arm = (x, s) => mixed(earned(x.pool.days === 7 ? POPULAR.week : POPULAR.older))(x, s);
/** Pred mode with its tags weighed another way. */
const fit = (name: string, how: LabFit, against?: Against): Arm => (x, s) => plain({ ...x, learned: (k) => x.weighed(k, name, how, against) }, s);
const late = (name: string, how: LabFit, against?: Against): Arm => (x, s) =>
  plain({ ...x, learned: (k) => new Map([...x.weighed(k, name, how, against)].filter(([t]) => !isUpload(t))) }, s);
/** Beside the weights, how like its nearest favorites a post is (`share` of taste; 1: nothing else). */
const nearest = (share: number, k: number, against: number, how = "clean"): Arm => (x, s) => {
  const learned = (n: number) => x.weighed(n, how, FITS[how]);
  const near = x.near(s, k, against);
  const posts = [...new Set([...x.pool.ranked.map((r) => r.post), ...fromTwins(x).map((r) => r.post)])];
  const [a, b] = [percentiles(posts.map((p) => learnedScore(p, learned(s)))), percentiles(posts.map(near))];
  const v = new Map(posts.map((p, i) => [x.idOf(p), (1 - share) * a[i] + share * b[i]]));
  return plain({ ...x, learned, taste: () => (p) => v.get(x.idOf(p)) ?? 0 }, s);
};
const byTelling = late("late telling sign", TELLING);
const fitted: Record<string, Arm> = {
  ...Object.fromEntries(Object.entries(FITS).map(([name, how]) => [`fit-${name}`, fit(name, how)])),
  // upload years stay in the fit, to take what only tells new favorites from old posts, and count for nothing after it
  "late-telling": late("late telling", { room: telling }),
  "late-telling-rated": late("late telling rated", { room: telling }, "rated"),
  "late-telling-found": late("late telling found", { room: telling }, "found"),
  "near-telling": nearest(0.5, 5, 0, "telling"),
  "against-found": fit("clean found", FITS.clean, "found"),
  "against-rated": fit("clean rated", FITS.clean, "rated"),
  "near-all": nearest(1, 5, 0),
  "near-half": nearest(0.5, 5, 0),
  "near-less": nearest(0.5, 5, 1),
  "near-one": nearest(0.5, 1, 0),
};

export const ARMS: Record<string, Arm> = {
  ...fitted,
  // For You as it was before U: what every result is set against, so that they can be compared
  [BASELINE]: today,
  // For You as it ships: its tags weighed by how telling they are (U)
  "today-telling": (x, s) => today({ ...x, learned: (k) => new Map([...x.weighed(k, "late telling sign", TELLING)].filter(([t]) => !isUpload(t))) }, s),
  twins: earned(),
  // what ships: popularity at a share of its weight (W, 2026-12-22), and tags weighed by how telling they are (U)
  pred: byTelling,
  // both ways of weighing them (T). All below weigh them as `today` does
  "pred-plain": plain,
  "pred-telling": byTelling,
  // what every result before W calls "pred". Looks and mood below still count popularity whole: set them against this one
  "pred-100": mixed(earned()),
  "pred-75": mixed(earned(0.75)),
  "pred-50": mixed(earned(0.5)),
  "pred-25": mixed(earned(0.25)),
  "pred-own": learnedWeight,

  past: past(0),
  "past-1000": past(1000),
  "past-300": past(300),
  "past-100": past(100),
  "popular-25": popular(0.25),
  "popular-50": popular(0.5),
  "popular-150": popular(1.5),
  "looks-keen": looks("keen"),
  "looks-random": looks("random"),
  "looks-asleep": looks("asleep"),
  "mood-keen": mood("keen", MOOD, true),
  "mood-random": mood("random", MOOD, true),
  "mood-asleep": mood("asleep", MOOD, true),
  // the control: someone else's twins, used the same way
  "twins-all": agree(),
  placebo: async (x, s) => earned()({ ...x, ...(await x.placebo()) }, s),
};
