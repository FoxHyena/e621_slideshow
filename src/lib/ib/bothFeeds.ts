import { searchPosts, type Credentials } from "@/lib/e621/client";
import type { Post, Rating } from "@/lib/e621/types";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import type { BlacklistRule } from "@/lib/query/blacklist";
import { buildQuery, DEFAULT_TAG_LIMIT } from "@/lib/query/build";
import type { SearchSettings } from "@/lib/settings";
import { PostQueue } from "@/lib/slideshow/queue";
import { feedSearch, type Feed, type FeedSpec, type Registry } from "@/state/feeds";
import { ibQueue, type IbFeedEnv, type IbFeedSpec } from "./feeds";
import { normTime } from "./following";
import { MergedQueue, NO_KEY, type MergeChild } from "./merge";

/**
 * Both's feeds (docs/inkbunny/PLAN.md P8, UX §10, ENGINEERING §10): one e621 queue and one Inkbunny queue, merged
 * by a key both sides have. Registered in the feed registry under `both:` keys (dropped with the Inkbunny feeds
 * when an account changes, `state/ib.ts`). The children are the screens' own queues (the e621 one as the registry
 * would make it); the merge owns them, so nothing else pages or patches them.
 *
 * Favorites: e621 gives no "favorited at", so both sides are listed by upload date and merged by it (the order chip
 * offers only Newest). Following (S4b) builds on the same.
 */

export type BothKind = "favorites";

export interface BothEnv {
  ratings: Record<Rating, boolean>;
  media: SearchSettings["media"];
  /** the e621 account (both are signed in in Both) */
  e6: { creds: Credentials | null; user: { name: string; tag_query_limit?: number } | null };
  /** the Inkbunny account, and its user id when it is known (your own favorites need no lookup) */
  ib: { user: string; id?: string };
}

export function bothFeedKey(kind: BothKind, env: BothEnv): string {
  return `both:${JSON.stringify([kind, env.e6.user?.name ?? null, env.e6.creds?.username ?? null, env.ib.user.toLowerCase(), env.ratings, env.media])}`;
}

/** A post's time as one comparable string, both sites alike (UTC, microseconds), or `NO_KEY` when it has none. */
export const timeKey = (raw: string | null | undefined): string => normTime(raw) ?? NO_KEY;

/** The e621 side, as the registry builds it for a spec (src/state/feeds.ts `get`), but not registered. */
function e621Queue(spec: FeedSpec, env: BothEnv, rules: BlacklistRule[], onChange: () => void): PostQueue {
  const limit = env.e6.user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;
  const feedEnv = { ratings: env.ratings, creds: env.e6.creds, user: env.e6.user };
  const built = { ...buildQuery(feedSearch(spec, feedEnv), limit), rules };
  const creds = env.e6.creds;
  return new PostQueue(built, spec.filters.media, (tags, page, n, opts) => searchPosts(tags, page, n, creds, opts?.signal, opts?.lane), { username: env.e6.user?.name }, onChange);
}

/** Your favorites on both sites in one list, newest uploaded first (UX §8). Not fetched until a screen asks. */
export function bothFavorites(registry: Registry, env: BothEnv): Feed {
  const key = bothFeedKey("favorites", env);
  return registry.custom(key, (onChange, rules) => {
    const e6Spec: FeedSpec = { kind: "favorites", tags: "", filters: { ...DEFAULT_FILTERS, media: env.media } };
    const ibSpec: IbFeedSpec = { kind: "favs", name: env.ib.user, id: env.ib.id, uploaded: true };
    const ibEnv: IbFeedEnv = { ratings: env.ratings, media: env.media, user: env.ib.user };
    return new MergedQueue(
      "both:favorites",
      (changed): MergeChild[] => [
        { site: "e6", queue: e621Queue(e6Spec, env, rules, changed), key: (p: Post) => timeKey(p.created_at) },
        { site: "ib", queue: ibQueue(ibSpec, ibEnv, rules, changed), key: (p: Post) => timeKey(p.ib?.created) },
      ],
      { onChange, restart: () => registry.drop(key) },
    );
  });
}
