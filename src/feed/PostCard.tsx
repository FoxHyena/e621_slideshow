"use client";

/**
 * The post panel (DESIGN.md v6 "Post panel"): who made it (mark, name, "New · 2h ago · #id"),
 * the picture at its own aspect, one sideways row of tags, then score and the favourite pill at
 * the right end. Its height comes from `layout.ts`, so the feed can window cards before their
 * pictures load.
 */
import { ArrowUp, Heart, MoreHorizontal, Play } from "lucide-react";
import { TOAST_ICONS } from "@/shell/toastLook";
import { toast } from "@/shell/toast";
import { memo, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import type { Post } from "@/lib/e621/types";
import { mediaKind, TAG_CATEGORY_COLORS } from "@/lib/e621/types";
import { ago, artistLabel, artists, cardTags, compact } from "@/lib/feed/format";
import { getNav } from "@/nav/history";
import { CARD_CHROME } from "@/lib/feed/layout";
import { displayUrl } from "@/lib/slideshow/media";
import { favCountOf, favedOf, getFavs, heartOf, heartPops, opensInstead } from "@/state/favs";
import { getGoo } from "@/state/goo";
import { getSession } from "@/state/session";
import { liveGoo, livePool } from "@/shell/gooLive";
import { useStore } from "@/state/store";
import Avatar from "@/components/Avatar";
import { AlsoWords, hasAlso, PostIdWords, SiteWord } from "@/components/PostFoot";
import type { TagHold } from "@/components/TagActions";
import { FollowPill } from "./FollowPill";
import { turnMark } from "./motion";
import { ComicWell, IbOpenPill, motionFx, pictureSettled } from "@/shell/lazy";
import { usePicWait } from "@/feed/picWait";
import { handVideo } from "@/player/intent";
import { siteOf, submissionOf, type PostId } from "@/lib/ib/ids";
import { artistScreen, isPostScreen, postRef, postScreen, postShareUrl } from "@/nav/postLinks";
import { getIbFlags, pictureLoaded } from "@/state/ibFlags";

/** A second tap this soon is a double tap. */
const DOUBLE_TAP_MS = 200;
/** The first cards of a feed: their pictures load at once, ahead of everything else (ENGINEERING §5). */
const FIRST_CARDS = 2;
/**
 * An eager first-two-cards picture that has neither loaded nor failed this long after it was asked for is asked
 * for again, once (iOS Safari can drop a request it began while the page was still settling, and say nothing: the
 * well then waits for good, until the viewer asks for the same file). The wait is long because the new address
 * starts from zero: a slow download that is still coming must not be cut short. Any picture card (never a
 * video's poster) that errors is asked for again once too: a blip is not "Can't show this one" for good.
 */
const PIC_STALL_MS = 25_000;
/** Tags shown before the "+N" tag. */
const TAGS_SHOWN = 12;

export interface PostCardProps {
  post: Post;
  index: number;
  mediaHeight: number;
  /** the card nearest the middle: its video plays */
  live: boolean;
  /** reduced motion: videos wait for a tap */
  still: boolean;
  now: number;
  hold: TagHold;
  /** Following: above e621's seen marker */
  fresh?: boolean;
  /** For You, Results, Favorites: a Follow pill for an artist you don't follow */
  follow?: boolean;
  /** the post page: no tag row (its tags are in their own panel) */
  tagless?: boolean;
  /** For You: the tags it picked this post for; they lead the tag row with For You's spark */
  marked?: string[];
  onOpen: (post: Post, index: number) => void;
  onMenu: (post: Post) => void;
}

/**
 * Favouriting, as you see it (DESIGN.md "Fav pill and the heart's goo"): goo drips off the pill,
 * the artist's mark spins, and the drop that lets go falls onto the tab bar's goo. Signed out
 * there's no favourite to celebrate (the toggle asks you to sign in).
 */
function celebrate(id: PostId, btn: HTMLElement | null, mark: Element | null) {
  // only where a heart lands: e621's with e621 signed in, Inkbunny's with an Inkbunny sign-in
  if (siteOf(id) === "ib" ? getIbFlags().store.get().user === null : !getSession().store.get().creds) return;
  void motionFx().then((m) => m.drip(btn));
  turnMark(mark);
  const r = btn?.getBoundingClientRect();
  // the drop leaves from under the middle drip, which hangs about 23 below the pill
  // (on a computer there's no bar: it falls past the bottom of the window into the sidebar's pool)
  if (r && r.width > 0 && !liveGoo()?.dropFrom(r.left + r.width * 0.55, r.bottom + 23)) livePool()?.dropFrom(r.left + r.width * 0.55, r.bottom + 23);
  // a post favourited again this session drips, but adds no more goo
  getGoo().addFav(id);
}

/**
 * The heart pill: the post's own site's heart, one per post (an Inkbunny post also on e621 included: UX §9).
 * In Reading only an Inkbunny heart is an outlined link that opens the post on Inkbunny, keeping the count
 * and a filled glyph if it is already favorited.
 */
function FavPill({ post, btnRef, onFaved }: { post: Post; btnRef?: RefObject<HTMLButtonElement | null>; onFaved: () => void }) {
  const favs = getFavs();
  const faved = useStore(favs.store, (s) => favedOf(s, post));
  const count = useStore(favs.store, (s) => favCountOf(s, post));
  const readingOnly = useStore(getIbFlags().store, (f) => f.user !== null && f.hearts === "open");
  const [pop, setPop] = useState(0);
  if (readingOnly && siteOf(post.id) === "ib")
    return (
      <Suspense fallback={null}>
        <IbOpenPill sub={submissionOf(post.id)} faved={faved} count={count} />
      </Suspense>
    );
  return (
    <button
      ref={btnRef}
      type="button"
      className="fav-pill"
      aria-pressed={faved}
      aria-label={`Favorite, ${compact(count)}`}
      data-testid="card-fav"
      onClick={() => {
        // a heart that can't land (signed out of Inkbunny, or e621): no pop, no celebration
        if (!faved && heartPops(post)) {
          setPop((p) => p + 1);
          onFaved();
        }
        favs.toggle(post);
      }}
    >
      <Heart key={pop} aria-hidden className={pop ? "fav-pop" : undefined} />
      <span>{compact(count)}</span>
    </button>
  );
}

function CardMedia({ post, index, height, live, still, onOpen, onFaved }: { post: Post; index: number; height: number; live: boolean; still: boolean; onOpen: PostCardProps["onOpen"]; onFaved: () => void }) {
  const kind = mediaKind(post);
  const src = displayUrl(post, "sample");
  const poster = post.files.sample.jpg ?? post.files.preview.jpg ?? undefined;
  const [muted, setMuted] = useState(true);
  /** the live video, so a tap can hand its moment to the viewer */
  const clip = useRef<HTMLVideoElement>(null);
  const [burst, setBurst] = useState(0);
  const [failed, setFailed] = useState(false);
  /** 1 once the picture has been asked for again */
  const [again, setAgain] = useState(0);
  const counted = useRef(false);
  const base = kind === "video" ? poster : src;
  // asked for again: a new address, so the browser starts a request instead of joining the one that went quiet
  const picSrc = base && again ? `${base}${base.includes("?") ? "&" : "?"}again=${again}` : base;
  const { wait, well, img: pic } = usePicWait(
    picSrc,
    () => {
      pictureLoaded(post.id, true);
      if (!counted.current) pictureSettled();
      counted.current = true;
    },
    () => {
      // a first miss is asked for again (a dropped request, a blip); the second is the file's own
      if (again < 1 && kind !== "video") setAgain(1);
      else {
        setFailed(true);
        pictureLoaded(post.id, false);
      }
      if (!counted.current) pictureSettled();
      counted.current = true;
    },
  );
  const first = index < FIRST_CARDS;
  const waiting = wait !== undefined && !failed && kind !== "video";
  useEffect(() => {
    if (!first || !waiting || again > 0) return;
    const t = setTimeout(() => setAgain(1), PIC_STALL_MS);
    return () => clearTimeout(t);
  }, [first, waiting, again, picSrc]);
  const lastTap = useRef(0);
  const single = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A card windowed out mid double-tap window mustn't open the player afterwards.
  useEffect(() => () => clearTimeout(single.current), []);
  const favs = getFavs();
  // videos play in view (unless motion is reduced); a tap opens the viewer (since 2026-11-30)
  const playing = kind === "video" && live && !still;

  const onTap = () => {
    const t = performance.now();
    if (t - lastTap.current < DOUBLE_TAP_MS) {
      clearTimeout(single.current);
      lastTap.current = 0;
      // (in Reading only a double tap opens nothing: only the pill and the player's heart do)
      if (opensInstead(post)) return;
      if (heartPops(post)) setBurst((b) => b + 1);
      // A double tap favorites; it never un-favorites.
      if (!favedOf(favs.store.get(), post)) {
        onFaved();
        favs.toggle(post);
      }
      return;
    }
    lastTap.current = t;
    single.current = setTimeout(() => {
      // a video carries on in the viewer from where it is, with sound as this card's mute says
      if (kind === "video") handVideo(post.id, clip.current?.currentTime ?? 0, muted);
      onOpen(post, index);
    }, DOUBLE_TAP_MS);
  };

  return (
    <div ref={well} className="post-media" style={{ height }} onClick={onTap} data-testid="card-media" data-pic-wait={failed || playing ? undefined : wait}>
      {/* eslint-disable @next/next/no-img-element -- remote CDN media, no Next image optimization wanted */}
      {failed || !src ? (
        <span className="post-media-gone">Can&rsquo;t show this one</span>
      ) : kind === "video" && playing ? (
        <video
          ref={clip}
          src={src}
          poster={poster}
          muted={muted}
          playsInline
          loop
          autoPlay
          preload="metadata"
          onLoadedData={() => {
            pictureLoaded(post.id, true);
            pictureSettled();
          }}
          onError={() => {
            setFailed(true);
            pictureLoaded(post.id, false);
            pictureSettled();
          }}
          data-testid="card-video"
        />
      ) : (
        <img
          src={picSrc ?? undefined}
          alt=""
          loading={first ? "eager" : "lazy"}
          fetchPriority={first ? "high" : undefined}
          decoding="async"
          draggable={false}
          {...pic}
          data-testid="card-image"
        />
      )}
      {/* eslint-enable @next/next/no-img-element */}
      {kind === "video" && !playing && (
        <span className="post-play" aria-hidden>
          <Play />
        </span>
      )}
      {kind === "video" && (
        <button
          type="button"
          className="post-mute"
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={!muted}
          onClick={(e) => {
            e.stopPropagation();
            setMuted((m) => !m);
          }}
        >
          {/* lucide's volume-x and volume-2, as masks (first-load budget) */}
          <span aria-hidden className="post-mute-glyph" data-muted={muted || undefined} />
        </button>
      )}
      {burst > 0 && <Heart key={burst} className="heart-burst post-burst" aria-hidden />}
    </div>
  );
}

/** Fade a tag row's edge only by as much as is hidden past it, so the last tag is whole at the end. */
function fadeTags(e: React.UIEvent<HTMLDivElement>) {
  const r = e.currentTarget;
  const rest = r.scrollWidth - r.clientWidth - r.scrollLeft;
  r.style.setProperty("--fl", `${Math.min(16, Math.max(0, r.scrollLeft))}px`);
  r.style.setProperty("--fr", `${Math.min(28, Math.max(0, rest))}px`);
}

/** The artist's page on the post's own site (an Inkbunny post's artist is never e621's, UX §3). */
const openArtistPage = (id: PostId, name: string) => getNav().push({ screen: artistScreen(siteOf(id), name), play: null });
/** The post's own page; nothing on that page itself (its panel is this post). */
function openPostPage(id: PostId) {
  if (isPostScreen(getNav().current().route.screen, id)) return;
  getNav().push({ screen: postScreen(id), play: null });
}

function PostCardImpl({ post, index, mediaHeight, live, still, now, hold, fresh = false, follow = false, tagless, marked, onOpen, onMenu }: PostCardProps) {
  const by = artists(post);
  const name = by[0] ? artistLabel(post, by[0]) : undefined;
  const seed = by[0] ?? `post:${post.id}`;
  const ib = siteOf(post.id) === "ib";
  const tags = cardTags(post, marked);
  // "+N" opens the rest in the same row (it scrolls sideways), so the card keeps its height
  const [allTags, setAllTags] = useState(false);
  const tagRow = useRef<HTMLDivElement>(null);
  const shown = allTags ? tags : tags.slice(0, TAGS_SHOWN);
  const more = tags.length - shown.length;
  const who = useRef<HTMLDivElement>(null);
  const fav = useRef<HTMLButtonElement>(null);
  const mark = () => who.current?.querySelector(".mark") ?? null;
  // no celebration for a heart that can't land (signed out, or Reading only); the goo counts it under the heart's own id
  const faved = () => void (heartPops(post) && celebrate(heartOf(post).id, fav.current, mark()));
  return (
    <article
      className="post"
      style={{ height: CARD_CHROME - (tagless ? 36 : 0) + mediaHeight }}
      aria-label={`${fresh ? (post.ib?.again ? "Updated post" : "New post") : "Post"} ${postRef(post)}${name ? ` by ${name}` : ""}`}
      data-testid="post-card"
      data-post-id={String(post.id)}
      data-index={index}
    >
      <header className="post-head">
        <div ref={who} className="post-who">
          {/* The bar opens the post's page; the artist's mark and name open the artist (owner,
              2026-11-27: "Unless we tap artist's name, tapping the post's bar should open the post") */}
          {/* on the post page (the only tagless card) the bar's post part does nothing: no button there */}
          {!tagless && (
            <button type="button" className="post-by" aria-label={`Open post ${postRef(post)}`} onClick={() => openPostPage(post.id)} data-testid="card-open" />
          )}
          {by[0] ? (
            <button type="button" className="post-artist-mark" tabIndex={-1} aria-hidden onClick={() => openArtistPage(post.id, by[0])}>
              <Avatar seed={seed} fresh={fresh} photo={post.ib?.icon} className="post-avatar" />
            </button>
          ) : (
            <Avatar seed={seed} fresh={fresh} photo={post.ib?.icon} className="post-avatar" />
          )}
          <div className="post-idn">
            {by[0] ? (
              <button
                type="button"
                className="post-name post-artist"
                aria-label={`More from ${name}${by.length > 1 ? ` and ${by.length - 1} more` : ""}`}
                onClick={() => openArtistPage(post.id, by[0])}
                data-testid="card-artist"
              >
                <span>{name}</span>
                {by.length > 1 && <span className="post-also">+{by.length - 1}</span>}
              </button>
            ) : (
              <span className="post-name post-name-none">
                <span>unknown artist</span>
              </span>
            )}
            <span className="post-when" data-also={hasAlso(post) || undefined}>
              {/* where the site is named, the number stays whole and the lead ends in the ellipsis instead (globals.css) */}
              <span className="post-when-lead">
                {fresh && (
                  <b className="post-new" data-testid="card-new">
                    {post.ib?.again ? "Updated" : "New"}
                  </b>
                )}
                {fresh && " · "}
                <SiteWord post={post} />
                <time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString()}>
                  {ago(post.created_at, now)}
                </time>
                {hasAlso(post) && (
                  <>
                    {" · "}
                    <AlsoWords post={post} />
                  </>
                )}
                {hasAlso(post) ? <span className="post-when-sep">{" · "}</span> : " · "}
              </span>
              {/* in a feed the "N pages" pill says the page; the post's own page keeps the words */}
              <PostIdWords post={post} mono pageWords={!!tagless} also={false} />
            </span>
          </div>
        </div>
        {/* no Follow pill on an Inkbunny post: watching is Tier 3 (UX §15) */}
        {follow && !ib && by[0] && (
          <FollowPill
            key={by[0]}
            name={by[0]}
            onFollowed={() => {
              const m = mark();
              void motionFx().then((fx) => fx.followBurst(m as HTMLElement | null, by[0]));
              turnMark(m);
            }}
          />
        )}
        <button data-pop-end type="button" className="post-menu" aria-label="More" aria-haspopup="dialog" onClick={() => onMenu(post)} data-testid="card-menu">
          <MoreHorizontal aria-hidden />
        </button>
      </header>
      <CardMedia key={String(post.id)} post={post} index={index} height={mediaHeight} live={live} still={still} onOpen={onOpen} onFaved={faved} />
      {!tagless && <div ref={tagRow} className="post-tags" data-testid="card-tags" onScroll={fadeTags}>
        {shown.map(([c, t]) => (
          <button
            key={`${c}:${t}`}
            type="button"
            className="post-tag"
            style={{ color: `var(--color-tag-${c}, ${TAG_CATEGORY_COLORS[c]})` }}
            data-marked={marked?.includes(t) || undefined}
            aria-label={marked?.includes(t) ? `${t.replaceAll("_", " ")}, For You picked this` : undefined}
            data-picked={hold.held?.tag === t || undefined}
            onPointerDown={(e) => hold.onPointerDown(e, t, c, post.id)}
            onClick={(e) => hold.onClick(e, t, c, post.id)}
            onContextMenu={(e) => e.preventDefault()}
            aria-haspopup="dialog"
            data-testid="card-tag"
            data-tag={t}
          >
            {marked?.includes(t) && <span aria-hidden className="post-tag-spark" />}
            {t.replaceAll("_", " ")}
          </button>
        ))}
        {more > 0 && (
          <button
            type="button"
            className="post-tag post-tag-more"
            aria-label={`${more} more tags`}
            onClick={() => {
              setAllTags(true);
              // the first new tag takes the button's place, and the focus
              requestAnimationFrame(() => tagRow.current?.querySelectorAll<HTMLElement>(".post-tag")[TAGS_SHOWN]?.focus({ preventScroll: true }));
            }}
            data-testid="card-tags-more"
          >
            +{more}
          </button>
        )}
      </div>}
      <footer className="post-foot">
        <CopyLink id={post.id} />
        {/* a comic's page (src/feed/comics.tsx): its well comes in its own time, the card doesn't wait */}
        {(!!post.pools?.length || (post.ib?.pageCount ?? 1) > 1) && (
          <Suspense>
            <ComicWell post={post} onOpen={() => onOpen(post, index)} />
          </Suspense>
        )}
        {/* Inkbunny has no score (UX §15) */}
        {!ib && (
          <span className="post-score" aria-label={`Score ${post.stats.score.total}`}>
            <ArrowUp aria-hidden />
            {compact(post.stats.score.total)}
          </span>
        )}
        <FavPill post={post} btnRef={fav} onFaved={faved} />
      </footer>
    </article>
  );
}

/**
 * Copy link (DESIGN.md "Post panel", Footer; owner's pick "Tags + Left"): a well at the footer's left
 * end copies the post's link in this app (`/post/<number>`, `/ib-post/<sub>`: `postShareUrl`), the link "Share post" shares. The glyph is
 * a green check for 1.4 s.
 */
function CopyLink({ id }: { id: PostId }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(postShareUrl(location.origin, id));
    } catch {
      toast("Couldn't copy the link", { icon: TOAST_ICONS.error });
      return;
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), 1400);
    toast("Link copied", { icon: <span className="glyph-link" /> });
  };
  return (
    <button type="button" className="post-copy" aria-label="Copy link" data-done={done || undefined} onClick={() => void copy()} data-testid="card-copy">
      {/* the link and check glyphs are CSS masks (globals.css), not icon components: the feed's first load is at its budget */}
    </button>
  );
}

export const PostCard = memo(PostCardImpl);
