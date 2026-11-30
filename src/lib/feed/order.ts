import { e6Number, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";

/**
 * Where a post that has gone (blacklisted, say) would have been: the nearest older post, or -1. Only a
 * newest-first list of one site can say: within a site a newer post has the larger number (e621's id,
 * an Inkbunny key's submission), and a mixed list is never read as ordered (P6 "Scroll restore", O6.9).
 * Pages of one submission share its age (S1e round 2, #3).
 */
export function nearestOlder(posts: readonly { id: PostId }[], id: PostId): number {
  const site = siteOf(id);
  const age = (x: PostId) => (site === "ib" ? submissionOf(x) : e6Number(x));
  const newestFirst = posts.every((p, k) => siteOf(p.id) === site && (k === 0 || age(p.id) <= age(posts[k - 1].id)));
  return newestFirst ? posts.findIndex((p) => age(p.id) < age(id)) : -1;
}
