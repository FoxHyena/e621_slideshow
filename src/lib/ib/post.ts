import type { Post } from "@/lib/e621/types";
import { adaptSubmission, type IbSubmissionRaw } from "./adapt";
import { ibCall, ibEpoch, IbError, isIbAbort, type IbCallOpts } from "./client";

/**
 * One Inkbunny post, asked for by its submission (docs/inkbunny/UX.md §6, §11; PLAN P6 "Fetch by id"): the
 * post page and the viewer opened from a link or a reload both come here, through the Inkbunny lane (at
 * most one call a second, O12.1). One `api_submissions` call carries every page (`files[]`), so the answer
 * is kept per submission for the visit and a page turn asks for nothing.
 *
 * The answer is a post, or "missing" for a submission Inkbunny doesn't have: an empty list, a hidden
 * one, or one whose id isn't one. A guest-blocked or friends-only submission is a post whose `ib.blocked`
 * says so: its page shows why (UX §11). A failed call, or a reply that can't be read, rejects (an
 * `IbError`, or a plain Error) and isn't kept.
 *
 * Answers belong to an account epoch (a sign-in or sign-out starts a new one): a caller in a new epoch never
 * joins an ask from an older one, and never believes an older answer.
 */

export type IbPostFound = { status: "ready"; post: Post } | { status: "missing" };

interface Kept {
  epoch: number;
  /** the first page, carrying `ib.pages`; null: no such submission */
  post: Post | null;
}

/** Most submissions kept a visit (the oldest asked go first). */
export const KEPT_MAX = 200;
const kept = new Map<number, Kept>();
const asking = new Map<number, { epoch: number; p: Promise<Kept> }>();

/** The page asked for out of the submission's first post; a page the submission doesn't have is its first. */
function pick(first: Post, page: number): Post {
  return first.ib?.pages?.[page] ?? first;
}

const found = (k: Kept, page: number): IbPostFound => (k.post ? { status: "ready", post: pick(k.post, page) } : { status: "missing" });

/** What the visit already knows of this page (null: not asked yet), so a screen needn't show a loader again. */
export function knownIbPost(sub: number, page: number): IbPostFound | null {
  const k = kept.get(sub);
  if (!k) return null;
  if (k.epoch !== ibEpoch()) {
    kept.delete(sub);
    return null;
  }
  return found(k, page);
}

function keep(sub: number, k: Kept) {
  // answers from an older epoch can't be believed again: out with them, then the oldest past the cap
  for (const [s, v] of kept) if (v.epoch !== ibEpoch()) kept.delete(s);
  kept.delete(sub);
  kept.set(sub, k);
  while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value!);
}

/**
 * Ask for a submission once, then keep the answer: a second ask in the same epoch while one is out shares it.
 * An ask the account's change cancelled (an abort the caller didn't cause) is made once more in the new epoch.
 */
export async function loadIbPost(sub: number, page: number, opts: IbCallOpts = {}): Promise<IbPostFound> {
  for (let again = 0; ; again++) {
    const now = knownIbPost(sub, page);
    if (now) return now;
    const epoch = ibEpoch();
    let ask = asking.get(sub);
    if (ask && ask.epoch !== epoch) ask = undefined;
    if (!ask) {
      const mine: { epoch: number; p: Promise<Kept> } = {
        epoch,
        p: ibCall<{ submissions?: IbSubmissionRaw[] } & Record<string, unknown>>(
          "submissions",
          // the description, for the post page (feeds ask for none); not writing or pools
          { submission_ids: String(sub), show_description: "yes", show_writing: "no", show_pools: "no" },
          { lane: "user", ...opts, epoch },
        )
          .then((r) => {
            const raw = (r.submissions ?? []).find((s) => String(s?.submission_id) === String(sub));
            // a reply that can't be adapted is an error to show, not a post that isn't there
            let post: Post | null;
            try {
              post = raw ? adaptSubmission(raw) : null;
            } catch {
              throw new IbError("Something went wrong", "bug");
            }
            // hidden: Inkbunny keeps the submission from everyone; to a visitor it isn't there
            if (post?.ib?.blocked === "hidden") post = null;
            const k: Kept = { epoch, post };
            if (epoch === ibEpoch()) keep(sub, k);
            return k;
          })
          .finally(() => {
            if (asking.get(sub) === mine) asking.delete(sub);
          }),
      };
      asking.set(sub, mine);
      ask = mine;
    }
    try {
      return found(await ask.p, page);
    } catch (e) {
      // the account changed under it: ask once more as the new one, unless this caller cancelled
      if (isIbAbort(e) && !opts.signal?.aborted && again < 1) continue;
      throw e;
    }
  }
}

/** Tests: forget everything this visit knew. */
export function resetIbPosts(): void {
  kept.clear();
  asking.clear();
}
