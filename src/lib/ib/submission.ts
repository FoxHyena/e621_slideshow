import type { Post } from "@/lib/e621/types";
import { clearOwners, setOwner } from "@/lib/slideshow/pages";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { ibCall, ibEpoch, type IbLane } from "./client";

/**
 * One submission by its number (docs/inkbunny/ENGINEERING.md §5): what the comic page and the picture
 * viewer need when they open on a submission no feed on screen holds (a link, a reload). Feeds hand the
 * submissions they fetch to `rememberSubmission`, so a card that opens its own comic doesn't ask again.
 * Kept for the visit and for the account that asked (`ibEpoch`: a sign-in or sign-out asks anew).
 */

interface Entry {
  post: Post | null;
  /** asked with the description (feeds don't, `show_description=no`) */
  described: boolean;
}

const kept = new Map<string, Entry>();
const asking = new Map<string, Promise<Post | null>>();
const keyOf = (sub: number, epoch = ibEpoch()) => `${epoch}:${sub}`;
/** Submissions kept at most (a feed of 600 hands over 600). */
const KEPT_MAX = 800;

/** The account the owners were seen as: a change drops them (a post seen as a guest isn't shown as a member). */
let ownersEpoch = -1;
function owned(post: Post, epoch: number) {
  if (epoch !== ownersEpoch) {
    clearOwners();
    ownersEpoch = epoch;
  }
  setOwner(post);
}

/** A feed's post, for the comic page and the viewer to find (the first page: it carries the rest). */
export function rememberSubmission(post: Post, epoch = ibEpoch()) {
  const sub = post.ib?.sub;
  if (!sub) return;
  const k = keyOf(sub, epoch);
  owned(post, epoch);
  // a described answer is better than a feed's
  if (kept.get(k)?.described) return;
  kept.delete(k);
  kept.set(k, { post, described: !!post.ib?.description });
  if (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value!);
}

/** What is kept for this submission: a post (null when Inkbunny has none), or undefined when not asked. */
export function cachedSubmission(sub: number): Entry | undefined {
  return kept.get(keyOf(sub));
}

export interface AskOpts {
  /** ask for the description too (the comic page shows it) */
  describe?: boolean;
  lane?: IbLane;
  signal?: AbortSignal;
}

/**
 * The submission as one post (its first page, with every page in `ib.pages`), or null when Inkbunny
 * sends none. Rejects with the lane's `IbError`, so a screen picks its words by cause. One ask at a time
 * per submission: a second shares the first.
 */
export function ibSubmission(sub: number, { describe = false, lane = "user", signal }: AskOpts = {}): Promise<Post | null> {
  const epoch = ibEpoch();
  const k = keyOf(sub, epoch);
  const have = kept.get(k);
  if (have && (have.described || !describe || have.post === null)) return Promise.resolve(have.post);
  const flight = `${k}:${describe}`;
  let p = asking.get(flight);
  if (!p) {
    p = ibCall<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
      "submissions",
      { submission_ids: String(sub), show_description: describe ? "yes" : "no", show_writing: "no", show_pools: "no" },
      { lane, signal, epoch },
    )
      .then((r) => {
        const raw = (r.submissions ?? []).find((s) => String(s.submission_id) === String(sub));
        let post: Post | null = null;
        try {
          post = raw ? adaptSubmission(raw) : null;
        } catch {
          post = null;
        }
        if (epoch === ibEpoch()) {
          if (post) owned(post, epoch);
          kept.delete(k);
          kept.set(k, { post, described: describe });
        }
        return post;
      })
      .finally(() => asking.delete(flight));
    asking.set(flight, p);
  }
  return p;
}

/** Tests: a new visit. */
export function resetSubmissions() {
  kept.clear();
  asking.clear();
  clearOwners();
  ownersEpoch = -1;
}
