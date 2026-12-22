// What the lab knows about an account, made the way the app makes it (state/rec.ts, screens/ForYou.tsx).
import type { Post } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import { DEFAULT_TAG_LIMIT } from "../../src/lib/query/build";
import { addFavorites, emptyProfile, type Profile } from "../../src/lib/recommend/profile";
import type { Ranked } from "../../src/lib/recommend/rank";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { RecommendedQueue, recQueries, searchTiers } from "../../src/lib/recommend/stream";
import { countsOf, EMPTY_TAG_CACHE, FAV_PAGE, impliedBy, refreshImplied, refreshTagCache, tagsToLookUp, type RecApi, type TagCache } from "../../src/lib/recommend/sync";
import { computeWeights, coveredTags, isName, NO_OVERRIDES, topTags, withoutCovered } from "../../src/lib/recommend/weights";
import { DEFAULT_SEARCH } from "../../src/lib/settings";
import { getFavorites, getImplications, getTags, newestPostId, searchPosts } from "./net";

export const DAY = 24 * 3600_000;
export const WINDOWS = [7, 30] as const;
export type Days = (typeof WINDOWS)[number] | 90;
/** The people named are looked at over 90 days too: not everyone favorites what's new. */
export const windowsOf = (a: Account): readonly Days[] => (a.set === "named" ? [...WINDOWS, 90] : WINDOWS);
/** Twins are found by favorites from before this: outside the window, whichever it is. */
export const seedsBefore = (at: number, days: Days) => at - Math.max(30, days) * DAY;
/** 5 pages are one sample, as in model.ts NEG_QUERIES; 30 give six samples that share no request */
export const NEG_RANDOM = "date:<30_days_ago order:random";
export const NEG_RANDOM_PAGES = 30;
export const NEG_POPULAR = "date:<30_days_ago date:>=210_days_ago order:score";

export interface Account {
  n: number;
  id: number;
  /** `named`: people who said yes, by name; `similar`: others with their taste. Neither is ever tuned on. */
  set: "tune" | "held" | "fresh" | "fresh2" | "named" | "similar";
}
export interface Prepared {
  account: Account;
  at: number;
  /** newest-favorited first, with §3's rule applied */
  favs: Post[];
  /** favorites that rule took out */
  dropped: number;
}

export async function prepare(account: Account, at: number): Promise<Prepared> {
  const all: Post[] = [];
  for (let page = 1; page <= 40; page++) {
    const batch = await getFavorites(account.id, page);
    all.push(...batch);
    if (batch.length < FAV_PAGE) break;
  }
  const seen = new Set<number>();
  const uniq = all.filter((p) => !seen.has(e6Number(p.id)) && seen.add(e6Number(p.id)));
  const favs = uniq.filter((p) => !isExcluded(p));
  return { account, at, favs, dropped: uniq.length - favs.length };
}

export interface Pool {
  days: Days;
  profile: Profile;
  train: Post[];
  /** favorites uploaded inside the window: what a ranking should find */
  hidden: Set<number>;
  /** For You's own candidates, by tag match and with the account's own favorite taken off each count */
  ranked: Ranked[];
  pages: number;
  /** e621's counts for the account's tags, which is what a card's named tags go by */
  cache: TagCache;
  /** the tags For You's first round of searching goes by */
  tags: string[];
}

/** For You's candidate search on what the account had favorited before the window, by the app's own queue and defaults. */
export async function candidates(x: Prepared, days: Days): Promise<Pool> {
  const cutoff = x.at - days * DAY;
  const old = (p: Post) => Date.parse(p.created_at) < cutoff;
  const train = x.favs.filter(old);
  const hidden = new Set(x.favs.filter((p) => !old(p)).map((p) => e6Number(p.id)));
  const profile = { ...addFavorites(emptyProfile("lab"), train, x.at), reported: train.length };
  const api: RecApi = {
    favoriteCount: async () => train.length,
    favorites: async () => [],
    tagCounts: getTags,
    implications: getImplications,
    newestPostId: newestPostId,
  };
  // an account's own cache: which names share a request depends only on the account, so a rerun finds it on disk
  let cache: TagCache = await refreshTagCache(EMPTY_TAG_CACHE, tagsToLookUp(profile), api, x.at);
  const all = computeWeights(profile, countsOf(cache), cache.site?.n ?? 0);
  cache = await refreshImplied(cache, topTags(all, Infinity), api, x.at);
  const implied = impliedBy(cache);
  const weights = withoutCovered(all, coveredTags(profile, all, implied));
  const settings = {
    ...DEFAULT_SEARCH,
    source: "recommended" as const,
    date: { ...DEFAULT_SEARCH.date, enabled: true, mode: "within" as const, amount: days, unit: "days" as const },
  };
  const tiers = searchTiers(weights, NO_OVERRIDES, settings.breadth, (t) => isName(profile.tags[t]?.cat), 1, implied);
  let pages = 0;
  const q = new RecommendedQueue(
    recQueries(settings, tiers, DEFAULT_TAG_LIMIT),
    async (query, page, limit) => {
      pages++;
      const batch = await searchPosts(query, page, limit);
      for (const p of batch) if (hidden.has(e6Number(p.id))) p.stats.fav_count -= 1;
      return batch;
    },
    weights,
    // (as the queue's own skip: a page shortened before it gets here would read as the last one)
    { media: settings.media, rules: [], ctx: {}, skip: isExcluded },
    new Set(),
    () => {},
    null,
    null,
    undefined,
    implied,
  );
  await q.ensure();
  if (q.error) throw new Error("the candidate search failed");
  const ranked = q.posts.map((post) => ({ post, ...q.matchFor(post.id)! }));
  return { days, profile, train, hidden, ranked, pages, cache, tags: tiers[0] };
}
