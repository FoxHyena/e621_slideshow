import type { Rating } from "@/lib/e621/types";
import type { BlacklistRule } from "@/lib/query/blacklist";
import type { SearchSettings } from "@/lib/settings";
import type { Feed, Registry } from "@/state/feeds";
import { getIbWatches, type IbWatchesApi } from "@/state/ibWatches";
import { hideSnoozed } from "@/state/snoozes";
import { lookupMatches } from "./bridgeFeed";
import { ibCall, type IbCallOpts } from "./client";
import { FIRST_BATCH, IbQueue, type IbCall, type IbSearchFields } from "./queue";

/**
 * The Inkbunny feeds a guest can open (ENGINEERING §2 "feeds.ts"): an artist's gallery or scraps,
 * someone's favorites by name, Popular, and a keyword search. Registered with `registry.custom` under
 * keys that start `ib:` and name everything that changes the posts.
 */
export type IbFeedSpec =
  | { kind: "artist"; name: string; scraps?: boolean; order?: IbOrder }
  /** someone's favorites by name; `id` is their user id when it is known (your own: no lookup), S2c */
  | { kind: "favs"; name: string; id?: string; /** by when each was uploaded, not when you favorited it: what Both merges favorites by (S4, PLAN P8) */ uploaded?: boolean }
  | { kind: "popular"; days: number }
  | { kind: "search"; text: string; order?: IbOrder }
  /** the signed-in inbox: the "New Submissions" of the artists you watch, newest added first (S2b, PLAN P7) */
  | { kind: "inbox" };

/** The order chip (UX §3, §5): Inkbunny's own newest (`create_datetime`, its default), or by favorites. */
export type IbOrder = "new" | "pop";

/** Popular's spans (UX §5: Today · Week · Month), as `dayslimit`. */
export const POPULAR_DAYS = [1, 7, 30] as const;

export interface IbFeedEnv {
  ratings: Record<Rating, boolean>;
  media: SearchSettings["media"];
  /** the Inkbunny account the feed is read as; null is the guest */
  user: string | null;
  /** look each page's posts up on e621 (S3a); on unless a test says otherwise */
  bridge?: boolean;
  /** Hide favorited (S2c): posts you have favorited on Inkbunny are left out (the account's own `favorite` flag) */
  hideFaved?: boolean;
  /** A small preview ("Inkbunny suggests"): `PREVIEW_PAGE` posts, one page, in the background lane */
  preview?: boolean;
}

/** A preview's page: enough for a card's three tiles after the filters, most of the time. */
export const PREVIEW_PAGE = 6;

const NAME = /^[\w-]{1,64}$/;

/** A spec in one spelling, so the same posts never sit under two keys (an unset order is Newest). */
function canon(spec: IbFeedSpec): IbFeedSpec {
  switch (spec.kind) {
    case "artist":
      // Inkbunny's names are case-blind: /ib-artist/Fox and /ib-artist/fox are one feed
      return { kind: "artist", name: spec.name.toLowerCase(), ...(spec.scraps ? { scraps: true } : {}), ...(spec.order === "pop" ? { order: "pop" } : {}) };
    case "favs":
      return { kind: "favs", name: spec.name.toLowerCase(), ...(spec.id && /^[1-9]\d{0,11}$/.test(spec.id) ? { id: spec.id } : {}), ...(spec.uploaded ? { uploaded: true } : {}) };
    case "popular":
      return { kind: "popular", days: dayslimit(spec.days) };
    case "search":
      return { kind: "search", text: spec.text.trim().slice(0, 256), ...(spec.order === "pop" ? { order: "pop" } : {}) };
    case "inbox":
      return spec;
  }
}

const dayslimit = (days: number) => (Number.isFinite(days) ? Math.min(Math.max(Math.round(days), 1), 365) : 7);

export function ibFeedKey(spec: IbFeedSpec, env: IbFeedEnv): string {
  return `ib:${JSON.stringify([canon(spec), env.ratings, env.media, env.user ?? "guest", ...(env.hideFaved ? ["hide-faved"] : [])])}`;
}

/** What the feed's queue reports as its query (and what a screen may print). */
function describe(spec: IbFeedSpec): string {
  switch (spec.kind) {
    case "artist":
      return `${spec.scraps ? "scraps" : "gallery"}:${spec.name}`;
    case "favs":
      return `favs:${spec.name}`;
    case "popular":
      return `popular:${dayslimit(spec.days)}`;
    case "search":
      return spec.text;
    case "inbox":
      return "inbox";
  }
}

/** A name's user id, from `api_username_autosuggest` (favorites search by id only); null if no exact match. */
export async function userId(name: string, call: IbCall, opts: IbCallOpts): Promise<string | null> {
  const r = await call<{ results?: { id?: string | number; value?: string }[] } & Record<string, unknown>>("username_autosuggest", { username: name }, opts);
  const hit = (r.results ?? []).find((u) => typeof u.value === "string" && u.value.toLowerCase() === name.toLowerCase());
  const id = hit ? String(hit.id ?? "") : "";
  return /^[1-9]\d{0,9}$/.test(id) ? id : null;
}

/** `api_search`'s fields for a spec (null: nothing to search, the feed is empty). */
/** The inbox's search: what the signed-in account hasn't marked read, in the order it was added (PLAN P7). */
export const INBOX_FIELDS = { unread_submissions: "yes", orderby: "unread_datetime" } as const;

export function searchFields(spec: IbFeedSpec, call: IbCall = ibCall): IbSearchFields {
  return async (opts): Promise<Record<string, string> | null> => {
    switch (spec.kind) {
      case "inbox":
        return { ...INBOX_FIELDS };
      case "artist":
        return NAME.test(spec.name)
          ? { username: spec.name, scraps: spec.scraps ? "only" : "no", ...(spec.order === "pop" ? { orderby: "favs" } : {}) }
          : null;
      case "favs": {
        if (!NAME.test(spec.name)) return null;
        const id = spec.id && /^[1-9]\d{0,11}$/.test(spec.id) ? spec.id : await userId(spec.name, call, opts);
        // in the order they were favorited (UX §4); Both lists them by upload date (P8)
        return id ? { favs_user_id: id, orderby: spec.uploaded ? "create_datetime" : "fav_datetime" } : null;
      }
      case "popular":
        return { orderby: "favs", dayslimit: String(dayslimit(spec.days)) };
      case "search": {
        const text = spec.text.trim().slice(0, 256);
        return text ? { text, keywords: "yes", title: "yes", description: "no", md5: "no", ...(spec.order === "pop" ? { orderby: "favs" } : {}) } : null;
      }
    }
  };
}

/**
 * Whether you watch an artist, for the remembered posts only: unknown (null) until the list is read, and for a list with no one in it
 * (an empty or malformed reply says nothing reliable; hiding every remembered post on it would be worse than showing one too many).
 */
export function knownWatching(w: Pick<IbWatchesApi, "watching" | "store">, name: string): boolean | null {
  const r = w.watching(name);
  return r === false && w.store.get().watches.length === 0 ? null : r;
}
const watchingKnown = (name: string) => knownWatching(getIbWatches(), name);

/** A spec's queue, not in the registry: the feed's own (`ibFeed`), or a child of Both's (`bothFeeds.ts`). */
export function ibQueue(spec: IbFeedSpec, env: IbFeedEnv, rules: BlacklistRule[], onChange: () => void, call: IbCall = ibCall, extraRules: BlacklistRule[] = []): IbQueue {
  return new IbQueue(describe(spec), searchFields(spec, call), {
    ratings: env.ratings,
    media: env.media,
    rules,
    extraRules,
    onChange,
    call,
    inbox: spec.kind === "inbox",
    memory: spec.kind === "inbox" ? env.user : null,
    watching: spec.kind === "inbox" ? watchingKnown : undefined,
    // Following's inbox (alone, or as a side of Both) leaves out the artists you snoozed
    hide: spec.kind === "inbox" ? hideSnoozed : undefined,
    hideFaved: env.hideFaved,
    firstBatch: FIRST_BATCH,
    // a preview reads a few posts, one page, behind what you opened (P1: six cards could spend the hour, two calls each at your priority)
    ...(env.preview ? { pageSize: PREVIEW_PAGE, lane: "bg" as const, maxPages: 1 } : {}),
    bridge: env.bridge === false ? undefined : (posts, signal) => lookupMatches(posts, { signal, lane: "page" }),
  });
}

/** The live feed for a spec, made on first ask (it doesn't fetch). */
export function ibFeed(registry: Registry, spec: IbFeedSpec, env: IbFeedEnv, call: IbCall = ibCall): Feed {
  return registry.custom(ibFeedKey(spec, env), (onChange, rules) => ibQueue(spec, env, rules, onChange, call));
}
