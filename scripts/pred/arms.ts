// The rankings the lab compares. Each takes an account's window and a comparison sample, and gives the order.
import type { Post } from "../../src/lib/e621/types";
import { mediaKind } from "../../src/lib/e621/types";
import { learnedScore } from "../../src/lib/recommend/learn";
import { cohortQuality, rankAll, type Ranked } from "../../src/lib/recommend/rank";
import { AGREE_FULL, agreed, BLEND, blend } from "../../src/lib/recommend/pred/blend";
import { MIN_AGREE, twinCounts } from "../../src/lib/recommend/pred/twins";
import { mix, TRY_EVERY, TRY_NEAR, unsure } from "../../src/lib/recommend/pred/mix";
import { DAY } from "./data";
import type { Loaded } from "./load";

export const BASELINE = "today";
type Arm = (x: Loaded, sample: number) => Post[] | Promise<Post[]>;

const today: Arm = (x, s) => rankAll(x.pool.ranked, 1, (r) => learnedScore(r.post, x.learned(s))).map((r) => r.post);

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

/** Only twins who agree count: nothing for one, the whole weight at `full` of them. Their finds need MIN_AGREE. As the app does it. */
const agree = (w: number = BLEND.twins, full = AGREE_FULL): Arm => (x, s) => {
  const n = twinCounts(x.twins, x.twinFavs);
  const all = [...x.pool.ranked, ...fromTwins(x, (id) => (n.get(id) ?? 0) >= MIN_AGREE)];
  const v = blend(all.map((r) => r.post), (p) => learnedScore(p, x.learned(s)), new Map(), { quality: 1, twins: 0, long: 0, pass: 0 });
  return all
    .map((r, i) => ({ post: r.post, v: v[i] + w * agreed(n.get(x.idOf(r.post)) ?? 0, full) }))
    .sort((a, b) => b.v - a.v || x.idOf(b.post) - x.idOf(a.post))
    .map((r) => r.post);
};

/** An order, as it is shown: artists and families held apart, and tries, as the app does it. */
const mixed = (arm: Arm, every = TRY_EVERY): Arm => async (x, s) => {
  const order = await arm(x, s);
  const near = order.slice(0, TRY_NEAR);
  return mix(order, { every, tries: every ? unsure(near, x.learned(s), cohortQuality(order)) : [] }).posts;
};

export const ARMS: Record<string, Arm> = {
  [BASELINE]: today,
  twins: agree(),
  mix: mixed(agree(), 0),
  pred: mixed(agree()),
  // the control: someone else's twins, used the same way
  placebo: async (x, s) => agree()({ ...x, ...(await x.placebo()) }, s),
};
