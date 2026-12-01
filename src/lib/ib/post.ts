import type { Post } from "@/lib/e621/types";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { ibCall, ibEpoch, type IbCallOpts } from "./client";

/**
 * One Inkbunny post, asked for by its submission (docs/inkbunny/UX.md §6, §11; PLAN P6 "Fetch by id"): the
 * post page and the viewer opened from a link or a reload both come here, through the Inkbunny lane (at
 * most one call a second, O12.1). One `api_submissions` call carries every page (`files[]`), so the answer
 * is kept per submission for the visit and a page turn asks for nothing.
 *
 * The answer is a post, or "missing" for a submission Inkbunny doesn't have: an empty list, a hidden
 * one, or one that doesn't adapt. A guest-blocked or friends-only submission is a post whose `ib.blocked`
 * says so: its page shows why (UX §11). A failed call rejects with an `IbError` and isn't kept.
 */

export type IbPostFound = { status: "ready"; post: Post } | { status: "missing" };

interface Kept {
  epoch: number;
  /** the first page, carrying `ib.pages`; null: no such submission */
  post: Post | null;
}

const kept = new Map<number, Kept>();
const asking = new Map<number, Promise<Kept>>();

/** The page asked for out of the submission's first post; a page the submission doesn't have is its first. */
function pick(first: Post, page: number): Post {
  return first.ib?.pages?.[page] ?? first;
}

const found = (k: Kept, page: number): IbPostFound => (k.post ? { status: "ready", post: pick(k.post, page) } : { status: "missing" });

/** What the visit already knows of this page (null: not asked yet), so a screen needn't show a loader again. */
export function knownIbPost(sub: number, page: number): IbPostFound | null {
  const k = kept.get(sub);
  return k && k.epoch === ibEpoch() ? found(k, page) : null;
}

/** Ask for a submission once, then keep the answer: a second ask while one is out shares it. */
export async function loadIbPost(sub: number, page: number, opts: IbCallOpts = {}): Promise<IbPostFound> {
  const now = knownIbPost(sub, page);
  if (now) return now;
  let p = asking.get(sub);
  if (!p) {
    const epoch = ibEpoch();
    const mine: Promise<Kept> = ibCall<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
      "submissions",
      // the description, for the post page (feeds ask for none); not writing or pools
      { submission_ids: String(sub), show_description: "yes", show_writing: "no", show_pools: "no" },
      { lane: "user", ...opts, epoch },
    )
      .then((r) => {
        const raw = (r.submissions ?? []).find((s) => String(s?.submission_id) === String(sub));
        let post: Post | null = null;
        try {
          post = raw ? adaptSubmission(raw) : null;
        } catch {
          post = null;
        }
        // hidden: Inkbunny keeps the submission from everyone; to a visitor it isn't there
        if (post?.ib?.blocked === "hidden") post = null;
        const k: Kept = { epoch, post };
        if (epoch === ibEpoch()) kept.set(sub, k);
        return k;
      })
      .finally(() => {
        if (asking.get(sub) === mine) asking.delete(sub);
      });
    p = mine;
    asking.set(sub, p);
  }
  return found(await p, page);
}

/** Tests: forget everything this visit knew. */
export function resetIbPosts(): void {
  kept.clear();
  asking.clear();
}
