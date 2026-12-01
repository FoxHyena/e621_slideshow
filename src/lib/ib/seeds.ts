import type { Post } from "@/lib/e621/types";
import type { Seed } from "@/lib/recommend/profile";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { forYouIdsFromIbFavorites } from "./bridge";
import { lookupMatches } from "./bridgeFeed";
import { ibCall, ibEpoch, IbError, isIbAbort, type IbCallOpts } from "./client";
import { searchFields } from "./feeds";
import { e6Number, type PostId } from "./ids";
import type { IbCall } from "./queue";

/**
 * Inkbunny favorites as For You's seeds (S3b, PLAN P10, UX §17): the newest favorites of the signed-in
 * member are read, found on e621 by file hash, and the e621 posts they match count in For You's profile
 * as favorites do. A favorite with no match adds nothing, and an Inkbunny id never reaches e621 code:
 * what comes out is e621 posts' own ids and tags.
 *
 * All in the background lanes (Inkbunny `bg` at most one a second, e621 `bg` under its 2 a second), a
 * page of 100 favorites at a time, and the newest `SEED_MAX` only: a taste sample, not the whole shelf.
 */

/** Favorites read at most: five pages, ten Inkbunny calls (about ten seconds) once a day. */
export const SEED_MAX = 500;
const PAGE = 100;

export interface SeedRead {
  seeds: Seed[];
  /** favorites read (before matching) */
  read: number;
  /** every page asked for came: a partial read is used but not kept */
  complete: boolean;
}

export interface SeedReadOpts {
  signal: AbortSignal;
  max?: number;
  /** tests pass fakes */
  call?: IbCall;
  match?: (posts: Post[], opts: { signal: AbortSignal; failed: Set<PostId> }) => Promise<ReadonlyMap<PostId, Post>>;
}

/** An e621 post as a seed: only what the profile counts. */
export const toSeed = (p: Post): Seed => ({ id: e6Number(p.id), rating: p.rating, tags: p.tags });

interface SearchReply {
  rid?: string;
  pages_count?: string | number;
  submissions?: { submission_id: string }[];
}

/**
 * The seeds of one member's favorites, newest first. Throws on an abort, and on a failure before anything
 * was read; a failure after that ends the read early (`complete: false`).
 */
export async function readSeeds(who: { name: string; id?: string | null }, opts: SeedReadOpts): Promise<SeedRead> {
  const { signal } = opts;
  const call = opts.call ?? ibCall;
  const match = opts.match ?? ((posts, o) => lookupMatches(posts, { signal: o.signal, lane: "bg", failed: o.failed }));
  const max = opts.max ?? SEED_MAX;
  const lane = { lane: "bg", signal, epoch: ibEpoch() } satisfies IbCallOpts;
  const fields = await searchFields({ kind: "favs", name: who.name, ...(who.id ? { id: who.id } : {}) }, call)(lane);
  const out: Seed[] = [];
  const have = new Set<number>();
  let read = 0;
  let complete = true;
  // nothing to search (a name that is no name, or no user id found): not "no favorites", so not kept as such
  if (!fields) return { seeds: out, read, complete: false };
  let rid: string | null = null;
  for (let page = 1; read < max; page++) {
    try {
      const found: SearchReply & Record<string, unknown> = await call<SearchReply & Record<string, unknown>>(
        "search",
        rid ? { rid, page: String(page), submissions_per_page: String(PAGE) } : { ...fields, get_rid: "yes", page: String(page), submissions_per_page: String(PAGE) },
        lane,
      );
      if (!rid) rid = typeof found.rid === "string" && /^\w{1,64}$/.test(found.rid) ? found.rid : null;
      const ids = (found.submissions ?? []).map((s) => String(s.submission_id)).filter((s) => /^[1-9]\d{0,9}$/.test(s)).slice(0, max - read);
      const pages = Number(found.pages_count ?? 0);
      if (ids.length > 0) {
        const posts = await details(ids, call, lane);
        if (signal.aborted) throw new DOMException("The request was cancelled", "AbortError");
        // a failed e621 never fails the read: those favorites add nothing this time, and the read isn't complete
        const failed = new Set<PostId>();
        const matches = await match(posts, { signal, failed }).catch((e) => {
          if (isIbAbort(e)) throw e;
          failed.add(posts[0]?.id);
          return new Map<PostId, Post>();
        });
        // the e621 account changed meanwhile: its answer is for another, and the read is over
        if (signal.aborted) throw new DOMException("The request was cancelled", "AbortError");
        if (failed.size > 0) complete = false;
        const byId = new Map([...matches.values()].map((m) => [e6Number(m.id), m]));
        for (const id of forYouIdsFromIbFavorites(posts, matches)) {
          const m = byId.get(e6Number(id));
          if (m && !have.has(e6Number(id))) {
            have.add(e6Number(id));
            out.push(toSeed(m));
          }
        }
        read += ids.length;
      }
      if (ids.length === 0 || !Number.isFinite(pages) || page >= pages) break;
      // no search id to read on with: what there is of a longer list is not all of it
      if (!rid) {
        complete = false;
        break;
      }
    } catch (e) {
      if (isIbAbort(e) || signal.aborted) throw e;
      // nothing read: the caller says so; some read: what there is is used, and asked for again next time
      if (read === 0 || !(e instanceof IbError)) throw e;
      complete = false;
      break;
    }
  }
  return { seeds: out, read, complete };
}

/** One `api_submissions` call for up to 100 ids, adapted; an odd submission is left out on its own. */
async function details(ids: string[], call: IbCall, lane: IbCallOpts): Promise<Post[]> {
  const r = await call<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
    "submissions",
    { submission_ids: ids.join(","), show_description: "no", show_writing: "no", show_pools: "no" },
    lane,
  );
  const byId = new Map((r.submissions ?? []).map((s) => [String(s.submission_id), s]));
  return ids.flatMap((id) => {
    const s = byId.get(id);
    try {
      const post = s ? adaptSubmission(s) : null;
      return post ? [post] : [];
    } catch {
      return [];
    }
  });
}
