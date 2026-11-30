import type { Rating } from "@/lib/e621/types";
import type { SearchSettings } from "@/lib/settings";
import type { Feed, Registry } from "@/state/feeds";
import { ibCall, type IbCallOpts } from "./client";
import { IbQueue, type IbCall, type IbSearchFields } from "./queue";

/**
 * The Inkbunny feeds a guest can open (ENGINEERING §2 "feeds.ts"): an artist's gallery or scraps,
 * someone's favorites by name, Popular, and a keyword search. Registered with `registry.custom` under
 * keys that start `ib:` and name everything that changes the posts.
 */
export type IbFeedSpec =
  | { kind: "artist"; name: string; scraps?: boolean }
  | { kind: "favs"; name: string }
  | { kind: "popular"; days: number }
  | { kind: "search"; text: string };

export interface IbFeedEnv {
  ratings: Record<Rating, boolean>;
  media: SearchSettings["media"];
  /** the Inkbunny account the feed is read as; null is the guest */
  user: string | null;
}

const NAME = /^[\w-]{1,64}$/;

export function ibFeedKey(spec: IbFeedSpec, env: IbFeedEnv): string {
  return `ib:${JSON.stringify([spec, env.ratings, env.media, env.user ?? "guest"])}`;
}

/** What the feed's queue reports as its query (and what a screen may print). */
function describe(spec: IbFeedSpec): string {
  switch (spec.kind) {
    case "artist":
      return `${spec.scraps ? "scraps" : "gallery"}:${spec.name}`;
    case "favs":
      return `favs:${spec.name}`;
    case "popular":
      return `popular:${spec.days}`;
    case "search":
      return spec.text;
  }
}

/** A name's user id, from `api_username_autosuggest` (favorites search by id only); null if no exact match. */
async function userId(name: string, call: IbCall, opts: IbCallOpts): Promise<string | null> {
  const r = await call<{ results?: { id?: string | number; value?: string }[] } & Record<string, unknown>>("username_autosuggest", { username: name }, opts);
  const hit = (r.results ?? []).find((u) => typeof u.value === "string" && u.value.toLowerCase() === name.toLowerCase());
  const id = hit ? String(hit.id ?? "") : "";
  return /^[1-9]\d{0,9}$/.test(id) ? id : null;
}

/** `api_search`'s fields for a spec (null: nothing to search, the feed is empty). */
export function searchFields(spec: IbFeedSpec, call: IbCall = ibCall): IbSearchFields {
  return async (opts): Promise<Record<string, string> | null> => {
    switch (spec.kind) {
      case "artist":
        return NAME.test(spec.name) ? { username: spec.name, scraps: spec.scraps ? "only" : "no" } : null;
      case "favs": {
        if (!NAME.test(spec.name)) return null;
        const id = await userId(spec.name, call, opts);
        return id ? { favs_user_id: id } : null;
      }
      case "popular":
        return { orderby: "favs", dayslimit: String(Math.min(Math.max(Math.round(spec.days), 1), 365)) };
      case "search": {
        const text = spec.text.trim().slice(0, 256);
        return text ? { text, keywords: "yes", title: "yes", description: "no", md5: "no" } : null;
      }
    }
  };
}

/** The live feed for a spec, made on first ask (it doesn't fetch). */
export function ibFeed(registry: Registry, spec: IbFeedSpec, env: IbFeedEnv, call: IbCall = ibCall): Feed {
  return registry.custom(ibFeedKey(spec, env), (onChange, rules) =>
    new IbQueue(describe(spec), searchFields(spec, call), { ratings: env.ratings, media: env.media, rules, onChange, call }),
  );
}
