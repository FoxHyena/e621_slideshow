import type { TagAction } from "@/components/TagActions";
import type { Post, TagCategoryName } from "@/lib/e621/types";
import { siteOf } from "@/lib/ib/ids";
import { blacklistLine, onFeedTag } from "@/screens/actions";
import { openIbArtist, openIbResults } from "./nav";

/**
 * A held tag on an Inkbunny feed (UX §15): the artist's chip opens their Inkbunny page, a keyword
 * searches Inkbunny (underscores back to spaces); Blacklist adds `ib:<name>` for an artist, so it can't
 * hide an e621 artist of that name, else the keyword. Never "pin". Inkbunny feeds hold only Inkbunny
 * posts in S1, so the screen can decide the site for every card.
 */
export function onIbTag(tag: string, action: TagAction, category?: TagCategoryName): void {
  const artist = category === "artist";
  if (action === "open") openIbArtist(tag);
  else if (action === "search") openIbResults(tag.replaceAll("_", " "));
  else if (action === "blacklist") {
    if (artist) blacklistLine(`ib:${tag}`, `${tag} (Inkbunny)`);
    else blacklistLine(tag);
  }
}

/**
 * A held tag on a feed that mixes the sites (Both): the post it was held on decides. An Inkbunny post's
 * tag acts on Inkbunny (`onIbTag`); an e621 post's keeps e621's (`onFeedTag`).
 */
export function onSiteTag(tag: string, action: TagAction, category?: TagCategoryName, id?: Post["id"]): void {
  if (id !== undefined && siteOf(id) === "ib") onIbTag(tag, action, category);
  else onFeedTag(tag, action);
}
