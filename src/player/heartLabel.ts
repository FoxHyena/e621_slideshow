import { favCountOf, heartOf, type FavState, type Hearted } from "@/state/favs";

/** The count a heart's label says: Inkbunny's, with your toggle, for an Inkbunny post; the post's own otherwise (e621's label has never folded the overlay in). */
export const heartLabelCount = (s: FavState, post: Hearted): number => (heartOf(post) === post ? post.stats.fav_count : favCountOf(s, post));
