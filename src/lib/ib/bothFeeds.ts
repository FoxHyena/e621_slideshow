import { searchPosts, type Credentials } from "@/lib/e621/client";
import type { Post, Rating } from "@/lib/e621/types";
import { DEFAULT_FILTERS, type Filters } from "@/lib/feed/filters";
import type { BlacklistRule } from "@/lib/query/blacklist";
import { SUBSCRIPTIONS } from "@/lib/following/feed";
import { buildQuery, DEFAULT_TAG_LIMIT } from "@/lib/query/build";
import type { SearchSettings } from "@/lib/settings";
import { PostQueue, type Hide, type SlideQueue } from "@/lib/slideshow/queue";
import { storage, type FeedHead } from "@/lib/storage";
import { feedKey, feedSearch, type Feed, type FeedSpec, type Registry } from "@/state/feeds";
import { hideSnoozed } from "@/state/snoozes";
import { toast } from "@/shell/toast";
import { couldNotRefresh } from "@/lib/feed/format";
import { ibCall } from "./client";
import { ibQueue, type IbFeedEnv, type IbFeedSpec, type IbOrder } from "./feeds";
import { isNewIb, normTime } from "./following";
import { e6Number } from "./ids";
import { emptyQueue, failedQueue, MergedQueue, NO_KEY, type MergeChild } from "./merge";
import { minusRules, turnKeys } from "./mixed";
import { e6Words, ibWords, normMixed, splitMixed } from "@/lib/query/mixed";

/**
 * Both's feeds (docs/inkbunny/PLAN.md P8, UX §10, ENGINEERING §10): one e621 queue and one Inkbunny queue, merged
 * by a key both sides have. Registered in the feed registry under `both:` keys (dropped with the Inkbunny feeds
 * when an account changes, `state/ib.ts`). The children are the screens' own queues (the e621 one as the registry
 * would make it); the merge owns them, so nothing else pages or patches them.
 *
 * Favorites: e621 gives no "favorited at", so both sides are listed by upload date and merged by it (the order chip
 * offers only Newest). Following: key = (is it New on its own site, time), so every New post is on top.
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

/** How long Following on Both waits for Inkbunny's first page before showing e621's alone (UX §10). */
export const IB_FIRST_PAINT_MS = 1500;

type E6Side = Pick<BothEnv, "ratings" | "e6">;

/** The e621 side, as the registry builds it for a spec (src/state/feeds.ts `get`), but not registered. */
function e621Queue(spec: FeedSpec, env: E6Side, rules: BlacklistRule[], onChange: () => void, hide?: Hide): PostQueue {
  const limit = env.e6.user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;
  const feedEnv = { ratings: env.ratings, creds: env.e6.creds, user: env.e6.user };
  const built = { ...buildQuery(feedSearch(spec, feedEnv), limit), rules };
  const creds = env.e6.creds;
  return new PostQueue(built, spec.filters.media, (tags, page, n, opts) => searchPosts(tags, page, n, creds, opts?.signal, opts?.lane), { username: env.e6.user?.name }, onChange, hide);
}

/** Retry (one side failed): both sides read again beside the list on show, which stays until then, and for good if neither answers. */
function startOver(registry: Registry, key: string): void {
  const feed = registry.peek(key);
  if (!feed) return registry.drop(key);
  void registry.renew(feed).then((r) => r.error && toast.error(couldNotRefresh(r.error)));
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
      { onChange, restart: () => startOver(registry, key) },
    );
  });
}

/** What Search on Both is made of (S6): the text and the order chip, the two accounts (both optional: Search works signed out), the account-wide ratings and the Media chip. */
export interface BothSearchEnv {
  text: string;
  order: IbOrder;
  ratings: Record<Rating, boolean>;
  media: SearchSettings["media"];
  e6: { creds: Credentials | null; user: { name: string; tag_query_limit?: number } | null };
  /** the Inkbunny account, or null: read as the guest */
  ib: { user: string | null };
}

export function bothSearchKey(env: BothSearchEnv): string {
  return `both:${JSON.stringify(["search", normMixed(env.text), env.order, env.e6.user?.name ?? null, env.e6.creds?.username ?? null, env.ib.user?.toLowerCase() ?? "guest", env.ratings, env.media])}`;
}

/**
 * One query on both sites (UX §5, §18). e621 gets every word but `order:`; Inkbunny gets the plain words, and the minus words hide
 * its posts by keyword. "Newest" merges by upload time across both; "Most favorited" has the sites take turns, each in its own
 * order (e621's `order:favcount`, Inkbunny's `orderby=favs`). A side with nothing to search for is an empty side, not the firehose.
 */
export function bothSearch(registry: Registry, env: BothSearchEnv): Feed {
  const key = bothSearchKey(env);
  return registry.custom(key, (onChange, rules) => {
    const tokens = splitMixed(env.text);
    const e6Tags = normMixed(e6Words(tokens));
    const iText = ibWords(tokens);
    const e6Spec: FeedSpec = { kind: "search", tags: e6Tags, filters: { ...DEFAULT_FILTERS, media: env.media, order: env.order === "pop" ? "favcount" : "newest" } };
    const ibEnv: IbFeedEnv = { ratings: env.ratings, media: env.media, user: env.ib.user };
    const turns = turnKeys();
    return new MergedQueue(
      "both:search",
      (changed): MergeChild[] => [
        { site: "e6", queue: e6Tags ? e621Queue(e6Spec, env, rules, changed) : emptyQueue(), key: env.order === "pop" ? turns.e6 : (p: Post) => timeKey(p.created_at) },
        {
          site: "ib",
          queue: iText ? ibQueue({ kind: "search", text: iText, order: env.order }, ibEnv, rules, changed, ibCall, minusRules(tokens)) : emptyQueue(),
          key: env.order === "pop" ? turns.ib : (p: Post) => timeKey(p.ib?.created),
        },
      ],
      { onChange, restart: () => startOver(registry, key) },
    );
  });
}

/** What Following on Both is made of: the filters, both accounts, both sides' thresholds (the session's, so they are part of the feed). */
export interface BothFollowingEnv {
  ratings: Record<Rating, boolean>;
  filters: Filters;
  e6: { creds: Credentials | null; user: { name: string; tag_query_limit?: number } | null };
  ib: { user: string };
  /** e621's marker as read at the start of the session; null: you follow no one there, so nothing of e621's is New */
  e6Threshold: number | null;
  /** Inkbunny's threshold T (the inbox time after which a post is New) */
  ibThreshold: string;
  /** you follow someone on e621: if not, its side is empty (never the unfiltered firehose a followed-tags search might be asked for) */
  e6Follows: boolean;
  /** e621's marker couldn't be read (an error, or 10 s): that side is a failed child, and Retry starts over */
  e6Failed: string | null;
  /** after the first paint's chance (a refresh, a retry): wait for Inkbunny as long as it takes */
  patient: boolean;
  /** the key of e621-only Following's feed, under which its first page is saved (shared, so a switch of chip paints at once) */
  e6Key: string;
  e6Head: FeedHead | null;
}

export function bothFollowingEnv(o: Omit<BothFollowingEnv, "e6Key" | "e6Head"> & { remember: boolean }): BothFollowingEnv {
  const spec: FeedSpec = { kind: "search", tags: SUBSCRIPTIONS, filters: o.filters };
  const e6Key = feedKey(spec, { ratings: o.ratings, creds: o.e6.creds, user: o.e6.user });
  const e6Head = o.remember && o.e6.user && !o.e6Failed ? storage.loadFeedHead(o.e6.user.name, e6Key, Date.now()) : null;
  const { remember: _remember, ...rest } = o;
  void _remember;
  return { ...rest, e6Key, e6Head };
}

export function bothFollowingKey(env: BothFollowingEnv): string {
  return `both:${JSON.stringify(["following", env.e6.user?.name ?? null, env.e6.creds?.username ?? null, env.ib.user.toLowerCase(), env.ratings, env.e6Key, env.filters.media, env.filters.hideFaved, env.e6Threshold, env.ibThreshold, env.e6Follows, env.e6Failed !== null])}`;
}

/** Following on both sites: New of each on top (by that site's own marker), then the rest, each in time order. Not fetched until a screen asks. */
export function bothFollowing(registry: Registry, env: BothFollowingEnv): Feed {
  const key = bothFollowingKey(env);
  return registry.custom(key, (onChange, rules) => {
    const e6Spec: FeedSpec = { kind: "search", tags: SUBSCRIPTIONS, filters: env.filters };
    const ibEnv: IbFeedEnv = { ratings: env.ratings, media: env.filters.media, user: env.ib.user, hideFaved: env.filters.hideFaved };
    const { e6Threshold: e6T, ibThreshold: ibT } = env;
    return new MergedQueue(
      "both:following",
      (changed): MergeChild[] => {
        let e6: SlideQueue;
        if (env.e6Failed !== null) e6 = failedQueue(env.e6Failed);
        else if (!env.e6Follows) e6 = emptyQueue();
        else {
          const q = e621Queue(e6Spec, env, rules, changed, hideSnoozed);
          // e621 paints first, from the first page it saved last time (the same record e621-only Following keeps)
          if (env.e6Head) q.seed(env.e6Head.posts, env.e6Head.rawMax);
          e6 = q;
        }
        return [
          { site: "e6", queue: e6, key: (p: Post) => `${e6T !== null && e6Number(p.id) > e6T ? "1" : "0"}|${timeKey(p.created_at)}`, bucket: (p: Post) => (e6T !== null && e6Number(p.id) > e6T ? "1" : "0") },
          {
            site: "ib",
            queue: ibQueue({ kind: "inbox" }, ibEnv, rules, changed),
            key: (p: Post) => `${isNewIb(p, ibT) ? "1" : "0"}|${timeKey(p.ib?.inbox ?? p.ib?.created)}`,
            bucket: (p: Post) => (isNewIb(p, ibT) ? "1" : "0"),
            firstWaitMs: env.patient ? undefined : IB_FIRST_PAINT_MS,
          },
        ];
      },
      { onChange, restart: () => startOver(registry, key) },
    );
  });
}
