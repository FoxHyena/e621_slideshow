// The rankings the lab compares. Each takes an account's window and a comparison sample, and gives the order.
import type { Post } from "../../src/lib/e621/types";
import { mediaKind } from "../../src/lib/e621/types";
import { learnedScore } from "../../src/lib/recommend/learn";
import { cohortQuality, percentiles, rankAll, type Ranked } from "../../src/lib/recommend/rank";
import { twinVotes } from "../../src/lib/recommend/pred/twins";
import { DAY } from "./data";
import type { Loaded } from "./load";

export const BASELINE = "today";
type Arm = (x: Loaded, sample: number) => Post[] | Promise<Post[]>;

const today: Arm = (x, s) => rankAll(x.pool.ranked, 1, (r) => learnedScore(r.post, x.learned(s))).map((r) => r.post);

/** The window's posts your twins favorited that For You's own search didn't find. */
function fromTwins(x: Loaded): Ranked[] {
  const have = new Set(x.pool.ranked.map((r) => x.idOf(r.post)));
  const mine = new Set(x.pool.train.map(x.idOf));
  const out: Ranked[] = [];
  for (const posts of x.twinFavs.values()) {
    for (const post of posts) {
      const id = x.idOf(post);
      if (have.has(id) || mine.has(id) || Date.parse(post.created_at) < x.at - x.pool.days * DAY) continue;
      if (!post.files.original.url || mediaKind(post) === "other") continue;
      have.add(id);
      out.push({ post, score: 0, reasons: [] });
    }
  }
  return out;
}

/** taste + quality + w × how much your twins back it */
const twins = (w: number, more: boolean, how: "share" | "rare" = "share"): Arm => (x, s) => {
  const all = more ? [...x.pool.ranked, ...fromTwins(x)] : x.pool.ranked;
  const votes = twinVotes(x.twins, x.twinFavs);
  const taste = percentiles(all.map((r) => learnedScore(r.post, x.learned(s))));
  const quality = cohortQuality(all.map((r) => r.post));
  const back = all.map((r) => {
    const v = votes.get(x.idOf(r.post)) ?? 0;
    return how === "rare" ? v / Math.log2(4 + r.post.stats.fav_count) : v;
  });
  const top = Math.max(...back, 1e-9);
  return all
    .map((r, i) => ({ post: r.post, v: taste[i] + quality[i] + w * Math.sqrt(back[i] / top) }))
    .sort((a, b) => b.v - a.v || x.idOf(b.post) - x.idOf(a.post))
    .map((r) => r.post);
};

export const ARMS: Record<string, Arm> = {
  [BASELINE]: today,
  "twins-score": twins(0.5, false),
  "twins-0.25": twins(0.25, true),
  "twins-0.5": twins(0.5, true),
  "twins-1": twins(1, true),
  "twins-2": twins(2, true),
  "twins-rare-1": twins(1, true, "rare"),
  "twins-rare-2": twins(2, true, "rare"),
  // the control: someone else's twins, used the same way
  "placebo-1": async (x, s) => twins(1, true)({ ...x, ...(await x.placebo()) }, s),
};
