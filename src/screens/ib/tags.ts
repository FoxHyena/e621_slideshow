import type { TagAction } from "@/components/TagActions";
import type { TagCategoryName } from "@/lib/e621/types";
import { blacklistLine } from "@/screens/actions";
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
