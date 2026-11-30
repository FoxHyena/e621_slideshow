import { idSeed, siteOf, type PostId } from "@/lib/ib/ids";

/**
 * Where a post that has gone (blacklisted, say) would have been: the nearest older post, or -1. Only a
 * newest-first list of one site can say: within a site a newer post has the larger number (e621's id,
 * an Inkbunny key's submission), and a mixed list is never read as ordered (P6 "Scroll restore", O6.9).
 */
export function nearestOlder(posts: readonly { id: PostId }[], id: PostId): number {
  const site = siteOf(id);
  const newestFirst = posts.every((p, k) => siteOf(p.id) === site && (k === 0 || idSeed(p.id) < idSeed(posts[k - 1].id)));
  return newestFirst ? posts.findIndex((p) => idSeed(p.id) < idSeed(id)) : -1;
}
