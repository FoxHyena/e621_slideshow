"use client";

/**
 * A post's ⋯ sheet (UX §5, DESIGN.md "Sheets"): a card's (Play from this post, Share post, Open on
 * e621, Blacklist this artist) or a held grid tile's (Favorite, Open artist, Play from here, Open on
 * e621). Moved out of feedParts.tsx so it loads after the first load, in the filter sheets' chunk.
 */
import { postParam } from "@/nav/routes";
import { EyeOff, Heart, Image as ImageIcon, Play, Share, User, UserX } from "lucide-react";
import { PostIdWords, SiteWord } from "@/components/PostFoot";
import { OnE621, SheetContext } from "@/components/SheetParts";
import { artistLabel, artists } from "@/lib/feed/format";
import { getNav } from "@/nav/history";
import { openPaused } from "@/player/intent";
import { blacklistLine, sharePost } from "@/screens/actions";
import { artistScreen, postRef, postScreen } from "@/nav/postLinks";
import { sitePostUrl } from "@/nav/siteLinks";
import { SnoozeHold, SnoozeRow, useSnoozeTarget } from "@/screens/snooze";
import { useScreen } from "@/shell/context";
import { Sheet } from "@/shell/Sheet";
import { favedOf, getFavs, heartLands, heartOf } from "@/state/favs";
import type { Post } from "@/lib/e621/types";
import type { Feed } from "@/state/feeds";
import { getGoo } from "@/state/goo";
import { useStore } from "@/state/store";
import { predStore } from "@/state/pred";
import { notInterested } from "./notInterested";
import { siteOf, type PostId, type Site } from "@/lib/ib/ids";

/** `page`: the post page's own ⋯ (no Open post, no Play: the page has none), given its `post`. */
export function PostMenu({ feed, id, post: given, page }: { feed: Feed | null; id: PostId; post?: Post; page?: boolean }) {
  const post = given ?? feed?.queue.posts.find((p) => p.id === id);
  const { entry, sheet } = useScreen();
  const faved = useStore(getFavs().store, (s) => (post ? favedOf(s, post) : false));
  if (!post) return null;
  // a held or right-clicked grid tile: Favorite, Open artist, Play from here, Open on e621
  const tile = sheet?.startsWith("tile:") ?? false;
  const artist = artists(post)[0];
  const close = () => getNav().back();
  const name = artist ? artistLabel(post, artist) : undefined;
  const site = siteOf(post.id);
  const onSite = <OnE621 href={sitePostUrl(post.id)} close={close} site={site} />;
  return (
    <Sheet
      title={`Post ${postRef(post)}${name ? ` by ${name}` : ""}`}
      testId="sheet-post"
      pop
      head={
        <SheetContext seed={artist ?? `post:${post.id}`} photo={post.ib?.icon} title={name ?? "unknown artist"} line={<><SiteWord post={post} /><PostIdWords post={post} mono={site === "ib"} /></>} plain={site === "ib"} />
      }
    >
      {tile ? (
        <div className="well-group">
          <OpenPost post={post} close={close} />
          <button
            type="button"
            className="well-row"
            data-on={faved || undefined}
            onClick={async () => {
              await close();
              if (!faved && heartLands(post)) getGoo().addFav(heartOf(post).id);
              getFavs().toggle(post);
            }}
            data-testid="tile-fav"
          >
            <Heart aria-hidden />
            <span>{faved ? "Unfavorite" : "Favorite"}</span>
          </button>
          {artist && (
            <button
              type="button"
              className="well-row"
              onClick={async () => {
                await close();
                getNav().push({ screen: artistScreen(site, artist), play: null });
              }}
            >
              <User aria-hidden />
              <span>Open artist</span>
            </button>
          )}
          <button
            type="button"
            className="well-row"
            onClick={async () => {
              await close();
              openPaused(false);
              getNav().push({ screen: entry.route.screen, play: postParam(post.id) });
            }}
          >
            <Play aria-hidden />
            <span>Play from here</span>
          </button>
          {onSite}
          <NotInterested post={post} feed={feed} close={close} />
        </div>
      ) : (
      <div className="well-group">
        {!page && <OpenPost post={post} close={close} />}
        {!page && <button
          type="button"
          className="well-row"
          onClick={async () => {
            await close();
            openPaused(false);
            getNav().push({ screen: entry.route.screen, play: postParam(post.id) });
          }}
        >
          <Play aria-hidden />
          <span>Play from this post</span>
        </button>}
        <button type="button" className="well-row" onClick={() => void sharePost(post)}>
          <Share aria-hidden />
          <span>Share post</span>
        </button>
        {onSite}
        <NotInterested post={post} feed={feed} close={close} />
        {artist && <PostSnooze site={site} post={post} photo={post.ib?.icon} close={close} />}
        {artist && (
          <button
            type="button"
            className="well-row"
            data-danger
            onClick={async () => {
              await close();
              // an Inkbunny artist's line can't hide an e621 artist of the same name (UX §15)
              if (site === "ib") blacklistLine(`ib:${artist}`, `${artist.replaceAll("_", " ")} (Inkbunny)`);
              else blacklistLine(artist);
            }}
          >
            <UserX aria-hidden />
            <span>Blacklist this artist</span>
          </button>
        )}
      </div>
      )}
    </Sheet>
  );
}

/** Snooze for 7 days, for the first of the post's artists you follow or watch (or one asleep, for Wake). A place is held while Inkbunny's list is read. */
function PostSnooze(p: { site: Site; post: Post; photo?: string | null; close: () => unknown }) {
  const { name, pending } = useSnoozeTarget(p.site, artists(p.post));
  if (pending) return <SnoozeHold />;
  return name ? <SnoozeRow site={p.site} name={name} label={artistLabel(p.post, name)} photo={p.photo} close={p.close} /> : null;
}

/** "Open post": the post's own page (DESIGN.md "A post on its own"), the first row of a post's ⋯. */
function OpenPost({ post, close }: { post: Post; close: () => Promise<unknown> }) {
  return (
    <button
      type="button"
      className="well-row"
      onClick={async () => {
        await close();
        getNav().push({ screen: postScreen(post.id), play: null });
      }}
      data-testid="open-post"
    >
      <ImageIcon aria-hidden />
      <span>Open post</span>
    </button>
  );
}

/** "Not interested": only in Pred mode's For You (UX.md "In For You"). */
function NotInterested({ post, feed, close }: { post: Post; feed: Feed | null; close: () => Promise<unknown> }) {
  const pred = useStore(predStore, (s) => s.pred);
  if (!pred || !feed?.queue.dismiss) return null;
  return (
    <button type="button" className="well-row" onClick={() => void close().then(() => notInterested(post, feed.queue))} data-testid="not-interested">
      <EyeOff aria-hidden />
      <span className="row-text">
        <b>Not interested</b>
        <small>Hide this post, show less like it</small>
      </span>
    </button>
  );
}
