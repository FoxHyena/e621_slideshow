/**
 * Pages of one Inkbunny submission, as the player and the viewer step through them (docs/inkbunny/UX.md §6,
 * ENGINEERING §5). A feed holds one post per submission (its first page, carrying every page in
 * `ib.pages`); the player's slides are those pages, one after another. An e621 post is its own only page,
 * so for e621 every function here gives what it was given. Pure, so a test reads it.
 */
import type { Post } from "@/lib/e621/types";
import { ibKey, pageOf, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";

/** The id of the feed's card for a post: an Inkbunny page's submission's first page, else the id itself. */
export function cardId(id: PostId): PostId {
  return siteOf(id) === "ib" ? ibKey(submissionOf(id), 0) : id;
}

/** Whether two posts are pages of one submission, or the same e621 post. */
export const sameCard = (a: PostId, b: PostId) => cardId(a) === cardId(b);

/**
 * The feed's posts as slides. With `everyPage` (Play started from Your favorites with "Every page in
 * favorites" on: DESIGN.md "Inkbunny sets in Play") each Inkbunny submission is its pages, a favorited
 * Comic too; otherwise an Inkbunny post is one slide, its first page, as an e621 comic's page is. The
 * same array when nothing is expanded (every e621 feed, and Off), so those slides are the posts.
 */
export function slidesOf(posts: Post[], everyPage = false): Post[] {
  if (!everyPage || !posts.some((p) => p.ib?.pages)) return posts;
  return posts.flatMap((p) => p.ib?.pages ?? [p]);
}

/**
 * The cap ends the show once: moves that meet it together (the slide timer and a tap) all ask `hit()`, and only
 * the first is told so (it says the end, pauses, toasts). `reset()` when the show moves off the end.
 */
export function capOnce() {
  let said = false;
  return {
    seen: () => said,
    hit: () => (said ? false : (said = true)),
    reset: () => void (said = false),
  };
}

// ---- the submissions this visit has seen -------------------------------------------------

/**
 * Each Inkbunny submission the visit has fetched, by number, as its first page (the post that carries
 * `ib.pages`): a page past the first isn't in any feed, so the viewer and the reader read the rest of the
 * submission from here. In memory, the newest kept (a feed of 600 hands over 600).
 */
const owners = new Map<number, Post>();
const OWNERS_MAX = 800;

export function setOwner(post: Post) {
  const sub = post.ib?.sub;
  if (!sub) return;
  owners.delete(sub);
  owners.set(sub, post);
  if (owners.size > OWNERS_MAX) owners.delete(owners.keys().next().value!);
}
export const ownerOf = (sub: number): Post | undefined => owners.get(sub);
/** An account change or a new visit: what was seen as one user isn't kept for the next. */
export const clearOwners = () => owners.clear();

/** The slide for an id: e621's post, or an Inkbunny submission's page, looked for among the feed's posts. */
export function pageInFeed(posts: Post[], id: PostId | null): Post | null {
  if (id === null) return null;
  if (siteOf(id) === "e6") return posts.find((p) => p.id === id) ?? null;
  const owner = posts.find((p) => siteOf(p.id) === "ib" && submissionOf(p.id) === submissionOf(id));
  return owner ? pageOfOwner(owner, id) : null;
}

/** A page of the submission whose first page is `owner`, or null when it has none. */
export function pageOfOwner(owner: Post, id: PostId): Post | null {
  const at = pageOf(id);
  return owner.ib?.pages?.[at] ?? (at === 0 ? owner : null);
}

/** Where a slide's post sits among the feed's posts (the counter, and what `ensure` takes), or -1. */
export function ownerIndex(posts: Post[], slide: Post): number {
  const card = cardId(slide.id);
  return posts.findIndex((p) => p.id === card);
}

/**
 * Where to settle when the post the show was on has left the queue (a failed picture, a new blacklist
 * line): the first slide of the post that took its place, by the post's index, not the slide's, so a
 * set removed on its page 3 does not land on page 3 of the next set. The last slide when none is left.
 */
export function reseat(posts: Post[], slides: Post[], postAt: number): number {
  const i = slides.findIndex((s) => ownerIndex(posts, s) >= postAt);
  return i >= 0 ? i : slides.length - 1;
}

/**
 * The slide a move lands on, or null past an end. `page`: one slide on or back (the timer, a swipe, ←/→).
 * `post`: the skip buttons and Shift+←/→. On, that is the next post's first page. Back, it is this
 * post's first page when you are further in, else the previous post's first page, so the button never
 * goes dead in the middle of a post. For e621 both are one step.
 */
export function moveTarget(slides: Post[], index: number, d: 1 | -1, by: "page" | "post"): number | null {
  const here = slides[index];
  if (!here) return null;
  const inside = (i: number) => i >= 0 && i < slides.length;
  if (by === "page") return inside(index + d) ? index + d : null;
  const card = cardId(here.id);
  const firstOf = (i: number) => {
    const c = cardId(slides[i].id);
    while (i > 0 && cardId(slides[i - 1].id) === c) i--;
    return i;
  };
  if (d === 1) {
    for (let i = index + 1; i < slides.length; i++) if (cardId(slides[i].id) !== card) return i;
    return null;
  }
  const first = firstOf(index);
  if (first < index) return first;
  return first > 0 ? firstOf(first - 1) : null;
}
