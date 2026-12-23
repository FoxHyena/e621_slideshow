"use client";

/**
 * `/post/<number>` (DESIGN.md "A post on its own", the post page): a pushed screen that works signed
 * out. The pushed header with Back and the tools (Share, ⋯); the post panel as in a feed, without
 * its tag row; one panel with the description and every tag by kind (the Post info sheet's labels),
 * then the file line; a group with Source and Open on e621; "More from <artist>" with six tiles.
 * The tab bar stays; there is no Play. On a wide computer the post keeps the 600 column and the rest
 * stands in a 344 column 24 to its right. Rides in the artist page's chunk (src/shell/lazy.ts).
 */
import { postParam } from "@/nav/routes";
import { askPost, hasKnownPost, knownPost, onAccountLeft, rememberPosts } from "@/feed/postCache";
import { getFeeds } from "@/state/feeds";
import { useInFront } from "@/state/pred";
import { revealed } from "@/feed/revealed";
import { DText } from "@/lib/e621/dtext";
import { ArrowRightLeft, ArrowUp, Ban, ChevronRight, ExternalLink, Heart, Link2, Lock, MoreHorizontal, Search, Share } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/shell/toast";
import { named } from "@/shell/toastLook";
import Avatar from "@/components/Avatar";
import { InlineLoader } from "@/components/Loader";
import { StateBlock } from "@/components/State";
import { tagTargets, useTagHold, type TagAction } from "@/components/TagActions";
import TagActionsOverlay from "@/components/TagTargets";
import { PostCard } from "@/feed/PostCard";
import { searchPosts } from "@/lib/e621/client";
import { TAG_CATEGORY_COLORS, type Post, type TagCategoryName } from "@/lib/e621/types";
import { ago, artistLabel, artists, compact } from "@/lib/feed/format";
import { mediaHeight, tallCap } from "@/lib/feed/layout";
import { blacklistedBy, parseBlacklist } from "@/lib/query/blacklist";
import { getNav } from "@/nav/history";
import { fileSize, KINDS } from "@/player/sheets";
import { useScreen } from "@/shell/context";
import { RAIL_QUERY } from "@/shell/rail";
import { blacklistOf, getPrefs } from "@/state/prefs";
import { getRec } from "@/state/rec";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { blacklistLine, openArtist, openIbSignIn, openResults, openSignIn, sharePost } from "./actions";
import { getIbFlags } from "@/state/ibFlags";
import { PostMenu, Toolbar } from "./feedParts";
import { ComicGroup } from "@/feed/comics";
import { e6Id, e6Number, ibKey, idFrom, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";
import { plainDescription } from "@/nav/description";
import { postLabelParts, postRef, postScreen, siteName } from "@/nav/postLinks";
import { sitePostUrl } from "@/nav/siteLinks";
import { IbArtistBridge, ibCore } from "@/shell/lazy";
import { PostIdWords, SiteWord } from "@/components/PostFoot";
import { IbAskFailed, IbMissing, IbRatedOut, OpenOnInkbunny } from "@/components/IbAskPanel";
import { useIbSubmission } from "@/feed/comics";
import { ensureInkbunnyOn, ShowInkbunny } from "./ShowInkbunny";
import { WaitImg } from "@/feed/picWait";

const MORE_SHOWN = 6;
const label = (t: string) => t.replaceAll("_", " ");

type Found = { status: "loading" } | { status: "ready"; post: Post } | { status: "missing" } | { status: "rated" } | { status: "error"; message: string; /** Inkbunny isn't available right now: no Try again (UX §12) */ off?: boolean };

/** One answer per post a visit (src/feed/postCache.ts): Back and forward don't ask again. */
function usePost(id: number): [Found, () => void] {
  const creds = useStore(getSession().store, (s) => s.creds);
  const ready = useStore(getSession().store, (s) => s.ready);
  const user = creds?.username;
  const key = `${user ?? ""}:${id}`;
  const [found, setFound] = useState<{ key: string; f: Found } | null>(null);
  const [tries, setTries] = useState(0);
  // a list has it already: the page opens on that copy (kept, as the list may go)
  const loaded = ready && !hasKnownPost(user, id) ? getFeeds().post(e6Id(id)) : undefined;
  if (loaded) rememberPosts(user, [id], new Map([[id, loaded]]));
  useEffect(() => {
    if (!ready) return;
    if (hasKnownPost(user, id)) return;
    let live = true;
    askPost(user, id, () => searchPosts(`id:${id}`, 1, 1, creds))
      .then((p) => {
        if (live) setFound({ key, f: p ? { status: "ready", post: p } : { status: "missing" } });
      })
      .catch((e: unknown) => live && setFound({ key, f: { status: "error", message: e instanceof Error ? e.message : "e621 didn't answer." } }));
    return () => {
      live = false;
    };
  }, [key, user, id, creds, ready, tries]);
  if (hasKnownPost(user, id)) {
    const p = knownPost(user, id);
    return [p ? { status: "ready", post: p } : { status: "missing" }, () => {}];
  }
  return [
    found?.key === key ? found.f : { status: "loading" },
    // Try again shows the loader while it asks (a review, 2026-11-27: it looked like nothing happened)
    () => {
      setFound(null);
      setTries((t) => t + 1);
    },
  ];
}

/**
 * An Inkbunny post by its submission, through the one fetcher (`ibSubmission`, src/lib/ib/submission.ts, by the
 * `useIbSubmission` hook: one `api_submissions` call a visit with the description, shared with the viewer and the comic
 * page). The page asked for out of the submission is its first when it has no such page; a submission Inkbunny doesn't
 * have is "missing", one the account's rating settings hide is "rated"; a call that fails is `ask`, the lane's words and cause for the panel (UX §12).
 */
function useIbPost(sub: number, page: number): { found: Found; ask: ReturnType<typeof useIbSubmission> } {
  const ask = useIbSubmission(sub, { describe: true });
  return { found: ibFound(ask.post, ask.error, page), ask };
}

/** The ask's answer as this page's state: a submission the account's rating settings hide is "rated", not missing. Pure, for the tests. */
export function ibFound(post: Post | null | undefined, error: { message: string } | null, page: number): Found {
  if (error) return { status: "error", message: error.message };
  if (post === undefined) return { status: "loading" };
  if (post === null) return { status: "missing" };
  // the account's own rating settings hide it: it is there, so not "missing" (the words say so)
  if (post.ib?.blocked === "hidden") return { status: "rated" };
  return { status: "ready", post: post.ib?.pages?.[page] ?? post };
}

/** A source's site, for the Source row ("bsky.app"); only web links count. */
function sourceOf(post: Post): { url: string; site: string } | null {
  for (const s of post.sources ?? []) {
    try {
      const u = new URL(s);
      if (u.protocol === "https:" || u.protocol === "http:") return { url: u.href, site: u.hostname.replace(/^www\./, "") };
    } catch {
      // not a link (e621 allows plain text sources)
    }
  }
  return null;
}

/** The column the panel stands in, and the picture's cap on a computer. */
function useColumn(ref: React.RefObject<HTMLElement | null>): { width: number; cap: number } {
  const [col, setCol] = useState({ width: 0, cap: Infinity });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCol({ width: el.clientWidth, cap: tallCap(matchMedia(RAIL_QUERY).matches, innerHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return col;
}

/** `/post/<number>`: an e621 post, asked of e621. */
export function PostScreen({ id }: { id: number }) {
  const [found, retry] = usePost(id);
  return (
    <PostFrame
      id={e6Id(id)}
      found={found}
      retry={retry}
      waiting={`Finding post #${id}`}
      failed={(f) => (
        <StateBlock
          mood="oops"
          screen
          head="Couldn't load the post"
          text={f.message}
          testId="post-error"
          actions={
            <button type="button" className="btn-tonal" onClick={retry}>
              Try again
            </button>
          }
        />
      )}
      missing={
        <StateBlock
          mood="look"
          screen
          head={`No post #${id} on e621`}
          text="It was deleted, or the link is wrong."
          testId="post-missing"
          actions={
            <button type="button" className="btn-tonal" onClick={() => getNav().push({ screen: { kind: "search" }, play: null })}>
              <Search aria-hidden className="state-icon" />
              Search
            </button>
          }
        />
      }
    />
  );
}

/**
 * `/ib-post/<submission>[/<page>]` (docs/inkbunny/UX.md §6, §11): the same page for an Inkbunny post, asked
 * of Inkbunny by its submission. "Open on Inkbunny" stands where "Open on e621" does, the description is
 * plain text and the keywords are its tags. A submission Inkbunny doesn't have says so; a guest-blocked
 * or friends-only one says why, in the picture's place. Opened cold with Inkbunny off, it carries the
 * "Show Inkbunny in the app" row (§13).
 */
export function IbPostScreen({ sub, page }: { sub: number; page: number }) {
  const { found, ask } = useIbPost(sub, page);
  const { entry } = useScreen();
  // `/ib-post/<sub>/<n>` is canonical: a page past the last one is the submission's first, at its own address,
  // so the key, `data-post-id` and Share agree (round 1, #6)
  const real = found.status === "ready" ? (found.post.ib?.page ?? page) : page;
  useEffect(() => {
    if (real !== page) void getNav().replace({ ...entry.route, screen: { kind: "ibPost", sub, page: real } });
  }, [real, page, sub]); // eslint-disable-line react-hooks/exhaustive-deps -- the route as it is when the page is found
  return (
    <PostFrame
      id={ibKey(sub, page)}
      found={found}
      retry={ask.retry}
      waiting={`Finding post #${sub}`}
      // the feed's panel by cause (busy counts down and asks again by itself, a few times; off has no button), and Open on Inkbunny always
      failed={() => (ask.error ? <IbAskFailed sub={sub} error={ask.error} auto={ask.auto} onRetry={ask.retry} onNow={ask.retryNow} /> : null)}
      missing={<IbMissing sub={sub} testId="post-missing" />}
      rated={<IbRatedOut sub={sub} testId="post-rated" />}
    />
  );
}

/** The page's frame, whichever site the post is on: the tools, then the answer to the ask. */
function PostFrame({ id, found, waiting, missing, rated, failed }: { id: PostId; found: Found; retry: () => void; waiting: string; missing: React.ReactNode; rated?: React.ReactNode; failed: (f: Extract<Found, { status: "error" }>) => React.ReactNode }) {
  const { sheet } = useScreen();
  const post = found.status === "ready" ? found.post : null;
  const menu = !!post && sheet === `post:${post.id}`;

  return (
    <div className="screen-frame post-page" data-testid="post-page" data-post-id={String(id)}>
      <Toolbar>
        {post && (
          <button type="button" className="toolbar-circle" aria-label="Share post" onClick={() => void sharePost(post)} data-testid="post-share">
            <Share aria-hidden />
          </button>
        )}
        {post && (
          <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" onClick={() => getNav().openSheet(`post:${post.id}`)} data-testid="post-more">
            <MoreHorizontal aria-hidden />
          </button>
        )}
      </Toolbar>
      {found.status === "loading" && (
        <div className="post-page-wait">
          <InlineLoader label={waiting} />
        </div>
      )}
      {found.status === "missing" && missing}
      {found.status === "rated" && rated}
      {found.status === "error" && failed(found)}
      {post && <PostBody post={post} />}
      {menu && post && <PostMenu feed={null} id={post.id} post={post} page />}
    </div>
  );
}

export function PostBody({ post }: { post: Post }) {
  const signedIn = useStore(getSession().store, (s) => !!s.creds);
  const username = useStore(getSession().store, (s) => s.user?.name);
  const blacklist = useStore(getPrefs().store, blacklistOf);
  const matched = useMemo(() => blacklistedBy(parseBlacklist(blacklist), post, { username }), [blacklist, post, username]);
  const [shown, setShown] = useState(() => revealed.has(post.id));
  const hiddenByE621 = !post.files.original.url;
  const ib = siteOf(post.id) === "ib";
  const col = useRef<HTMLDivElement>(null);
  const { width, cap } = useColumn(col);
  const [now] = useState(() => Date.now());
  const reduced = useMemo(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  const act = (tag: string, action: TagAction, category?: TagCategoryName) => {
    // an Inkbunny keyword or artist: Inkbunny's own targets (its chunk is loaded: the post came from it)
    // (with Inkbunny off, opening an artist or searching a keyword turns it on first, UX §13; if it can't, nothing else happens.
    // Blacklisting needs no Inkbunny feed)
    if (ib) {
      const go = async () => (await ibCore()).onIbTag(tag, action, category);
      return void (action === "open" || action === "search" ? ensureInkbunnyOn().then(async (on) => {
        if (on) await go();
      }) : go());
    }
    if (action === "blacklist") return blacklistLine(tag);
    if (action === "pin") {
      getRec().togglePin(tag);
      return void toast(named(`Pinned ${label(tag)}`, label(tag)));
    }
    if (action === "open") openArtist(tag);
    else openResults(tag);
  };
  const hold = useTagHold(act);

  const gate = ib && hiddenByE621 ? (
      <IbGate post={post} now={now} />
    ) : hiddenByE621 ? (
      <Gate post={post} now={now} icon={<Lock aria-hidden />} head="Sign in to see this post" text={signedIn ? "e621 didn't send this post's picture." : "e621 hides it from signed-out visitors."}>
        {!signedIn && (
          <button type="button" className="btn-tonal" onClick={openSignIn} data-testid="post-gate-sign-in">
            Sign in
          </button>
        )}
      </Gate>
    ) : matched && !shown ? (
      <Gate post={post} now={now} icon={<Ban aria-hidden />} head="On your blacklist" text={`It matches “${matched.line}” in your blacklist.`}>
        <button type="button" className="btn-tonal" onClick={() => {
            revealed.add(post.id);
            setShown(true);
          }} data-testid="post-show-it">
          Show it
        </button>
      </Gate>
    ) : null;

  useInFront("page", gate ? null : post);

  return (
    <div className="post-page-cols">
      <div ref={col} className="post-page-main">
        {gate ??
          (width > 0 && (
            <PostCard
              post={post}
              index={0}
              mediaHeight={mediaHeight(post, width, cap)}
              live
              still={reduced}
              now={now}
              hold={hold}
              tagless
              onOpen={(p) => getNav().push({ screen: postScreen(p.id), play: null, view: postParam(p.id) })}
              onMenu={() => getNav().openSheet(`post:${post.id}`)}
            />
          ))}
      </div>
      <div className="post-page-side">
        {!ib && <ComicGroup post={post} />}
        <TagsPanel post={post} hold={hold} />
        <Links post={post} hideOpen={blockedWell(post)} />
        {/* an Inkbunny post that is also on e621: its artist's e621 side (S3a, UX §17) */}
        {ib && post.ib?.e6Id && post.uploader_name && (
          <Suspense fallback={null}>
            <IbArtistBridge name={post.uploader_name} />
          </Suspense>
        )}
        {ib ? <ShowInkbunny /> : <MoreFrom post={post} />}
      </div>
      <TagActionsOverlay hold={hold} onAction={act} targets={tagTargets(false, true)} />
    </div>
  );
}

/**
 * An Inkbunny post that has no picture to show, and why (UX §11): a guest-blocked one wants a sign-in; a
 * friends-only one is for the artist's friends; any other says Inkbunny sent none. Each has the way out
 * to Inkbunny itself.
 */
/** A guest-blocked or friends-only Inkbunny post: its lock well carries Open on Inkbunny, so no separate row under the page. */
const blockedWell = (post: Post): boolean => !!post.ib && !post.files.original.url && (post.ib.blocked === "guest" || post.ib.blocked === "friends");

function IbGate({ post, now }: { post: Post; now: number }) {
  const why = post.ib?.blocked;
  const signedOut = useStore(getIbFlags().store, (f) => f.user === null);
  // the way out is in the well and the links row under the info panel isn't drawn for it (`blockedWell`); quiet under
  // Sign in, tonal where it stands alone (DESIGN.md "Buttons", Quiet)
  const open = (alone: boolean) => <OpenOnInkbunny sub={post.ib?.sub ?? submissionOf(post.id)} tonal={alone} />;
  if (why === "guest")
    return (
      <Gate post={post} now={now} icon={<Lock aria-hidden />} head="Sign in to Inkbunny to see this post" text="Inkbunny hides it from guests.">
        {signedOut && (
          <button type="button" className="btn-tonal" data-size="compact" onClick={openIbSignIn} data-testid="post-gate-ib-sign-in">
            Sign in
          </button>
        )}
        {open(!signedOut)}
      </Gate>
    );
  if (why === "friends")
    return (
      <Gate post={post} now={now} icon={<Lock aria-hidden />} head="Only the artist's friends can see this" text="Inkbunny shows it to their friends only.">
        {open(true)}
      </Gate>
    );
  return <Gate post={post} now={now} icon={<Ban aria-hidden />} head="This post can't be shown here" text="Inkbunny didn't send a picture for it." />;
}

/** The feed's gate in the picture's place: why it can't be shown, and a way past when there is one. */
function Gate({ post, now, icon, head, text, children }: { post: Post; now: number; icon: React.ReactNode; head: string; text: string; children?: React.ReactNode }) {
  const by = artists(post)[0];
  return (
    <article className="post post-gated" aria-label={`Post ${postRef(post)}${by ? ` by ${artistLabel(post, by)}` : ""}`} data-testid="post-gate">
      <header className="post-head">
        <div className="post-who">
          <Avatar seed={by ?? `post:${post.id}`} photo={post.ib?.icon} className="post-avatar" />
          <div className="post-idn">
            <span className="post-name">
              <span>{by ? artistLabel(post, by) : "unknown artist"}</span>
            </span>
            <span className="post-when">
              <span className="post-when-lead">
                <SiteWord post={post} />
                {ago(post.created_at, now)} ·{" "}
              </span>
              <PostIdWords post={post} mono />
            </span>
          </div>
        </div>
      </header>
      <div className="post-gate" data-site={post.ib ? "ib" : undefined}>
        {icon}
        <b>{head}</b>
        <small>{text}</small>
        {children}
      </div>
    </article>
  );
}

/** "Description" and every tag by kind, under the Post info sheet's labels; then the file line. */
function TagsPanel({ post, hold }: { post: Post; hold: ReturnType<typeof useTagHold> }) {
  const ib = post.ib;
  const text = ib ? plainDescription(ib.description) : (post.description?.trim() ?? "");
  const f = post.files;
  return (
    <section className="post-info-panel" aria-label="About this post" data-testid="post-info">
      {/* an Inkbunny post has a title (e621's have none) */}
      {ib?.title.trim() && (
        <h2 className="post-title" data-testid="post-title">
          {ib.title.trim()}
        </h2>
      )}
      {text && ib && (
        <>
          <h3 className="info-label">Description</h3>
          {/* plain text, never Inkbunny's parsed HTML, and no link made from BBCode (UX §6) */}
          <p className="post-desc post-desc-plain" data-testid="post-desc">
            {text}
          </p>
        </>
      )}
      {text && !ib && (
        <>
          <h3 className="info-label">Description</h3>
          {/* e621's DText with its formatting (src/lib/e621/dtext.tsx) */}
          <div className="post-desc" data-testid="post-desc">
            <DText
              text={text}
              onPost={(n) => {
                // "post #0" in a description is no post: nothing to open
                const id = idFrom(n);
                if (id) getNav().push({ screen: postScreen(id), play: null });
              }}
            />
          </div>
        </>
      )}
      {KINDS.map(([c, kind]) => {
        const tags = c === "artist" ? artists(post) : (post.tags[c] ?? []);
        if (!tags.length) return null;
        // Inkbunny has no tag categories: its keywords are one group, in the muted colour of "general"
        const name = ib && c === "general" ? "Keywords" : kind;
        return (
          <section key={c} className="info-kind" aria-label={name}>
            <h3 className="info-label">
              {name}
              <span>{tags.length}</span>
            </h3>
            <div className="info-tags">
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="post-tag"
                  style={{ color: `var(--color-tag-${c}, ${TAG_CATEGORY_COLORS[c]})` }}
                  data-picked={hold.held?.tag === t || undefined}
                  onPointerDown={(e) => hold.onPointerDown(e, t, c)}
                  onClick={(e) => hold.onClick(e, t, c)}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-haspopup="dialog"
                  data-testid="post-tag"
                  data-tag={t}
                >
                  {c === "artist" ? artistLabel(post, t) : label(t)}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {f.original.width > 0 &&
        (ib ? (
          <p className="post-file">
            {ib.full.width} × {ib.full.height} · {f.meta.ext.toUpperCase()}
          </p>
        ) : (
          <p className="post-file">
            {f.original.width} × {f.original.height} · {f.meta.ext.toUpperCase()} · {fileSize(f.meta.size)}
          </p>
        ))}
    </section>
  );
}

/** Source (its site) and Open on e621. */
function Links({ post, hideOpen }: { post: Post; hideOpen: boolean }) {
  const src = sourceOf(post);
  // an Inkbunny post whose file e621 has too (S3a): the e621 post, in the app
  const twin = siteOf(post.id) === "ib" ? post.ib?.e6Id : undefined;
  if (hideOpen && !src && !twin) return null;
  return (
    <div className="list-group post-links">
      {twin && (
        <button type="button" className="list-row" onClick={() => getNav().push({ screen: postScreen(twin), play: null })} data-testid="post-also-e621">
          <span className="row-well" aria-hidden>
            <ArrowRightLeft />
          </span>
          <span className="row-text">
            <b>Also on e621</b>
            <small>Post #{e6Number(twin)}</small>
          </span>
          <ChevronRight aria-hidden className="row-chev" />
        </button>
      )}
      {src && (
        <a className="list-row" href={src.url} target="_blank" rel="noopener noreferrer nofollow" data-testid="post-source">
          <span className="row-well" aria-hidden>
            <Link2 />
          </span>
          <span className="row-text">
            <b>Source</b>
            <small>{src.site}</small>
          </span>
          <ExternalLink aria-hidden className="row-chev row-ext" />
        </a>
      )}
      {!hideOpen && (
      <a className="list-row" href={sitePostUrl(post.id)} target="_blank" rel="noopener" data-testid="post-e621">
        <span className="row-well" aria-hidden>
          <ExternalLink />
        </span>
        <span className="row-text">
          <b>Open on {siteName(siteOf(post.id))}</b>
          <small>Post {postLabelParts(post).id}</small>
        </span>
        <ChevronRight aria-hidden className="row-chev" />
      </a>
      )}
    </div>
  );
}

/** "More from <artist>": six of their other posts as tiles; See all opens their page. */
/** The ratings you have on, as e621 search words ("" with all three on), as a feed asks them. */
function ratingWords(r: { s: boolean; q: boolean; e: boolean }): string {
  const on = (["s", "q", "e"] as const).filter((k) => r[k]);
  if (on.length === 1) return `rating:${on[0]}`;
  if (on.length === 2) return `-rating:${(["s", "q", "e"] as const).find((k) => !r[k])}`;
  return "";
}

/** Asked of e621 for More from: room for the blacklist to take some and still fill six. */
const MORE_ASKED = 24;

/** Each "More from" search this visit, by who asked, so Back doesn't ask again. An account's go when its sign-in ends. */
const moreAsked = new Map<string, Post[]>();
const MORE_KEPT = 40;
onAccountLeft((name) => {
  for (const k of moreAsked.keys()) if (k.startsWith(`${name}:`)) moreAsked.delete(k);
});

function MoreFrom({ post }: { post: Post }) {
  const by = artists(post)[0];
  const creds = useStore(getSession().store, (s) => s.creds);
  const username = useStore(getSession().store, (s) => s.user?.name);
  // Like every feed: only the ratings you have on, and nothing on your blacklist (a review, 2026-11-27)
  const rating = useStore(getPrefs().store, (s) => ratingWords(s.search.ratings));
  const blacklist = useStore(getPrefs().store, blacklistOf);
  const user = creds?.username ?? "";
  const query = `${by} -id:${e6Number(post.id)} ${rating}`.trim();
  const key = `${user}:${query}`;
  const [answer, setAnswer] = useState<{ key: string; posts: Post[] } | null>(null);
  const found = moreAsked.get(key) ?? (answer?.key === key ? answer.posts : null);
  const asked = found !== null;
  useEffect(() => {
    if (!by || asked) return;
    let live = true;
    searchPosts(query, 1, MORE_ASKED, creds)
      .then((ps) => {
        // (not kept if the account that asked has left since)
        if ((getSession().store.get().creds?.username ?? "") === user) moreAsked.set(key, ps);
        if (moreAsked.size > MORE_KEPT) moreAsked.delete(moreAsked.keys().next().value!);
        if (live) setAnswer({ key, posts: ps });
      })
      .catch(() => live && setAnswer({ key, posts: [] }));
    return () => {
      live = false;
    };
  }, [by, asked, query, key, user, creds]);
  const posts = useMemo(() => {
    const rules = parseBlacklist(blacklist);
    return found && found.filter((p) => p.id !== post.id && (p.files.preview.jpg || p.files.sample.jpg) && !blacklistedBy(rules, p, { username })).slice(0, MORE_SHOWN);
  }, [found, post.id, blacklist, username]);
  if (!by) return null;
  if (posts && posts.length === 0) return null;
  return (
    <section className="post-more" aria-label={`More from ${label(by)}`} data-testid="post-more-from">
      <div className="post-more-head">
        <h2>More from {label(by)}</h2>
        <button type="button" className="link-row" onClick={() => openArtist(by)} data-testid="post-see-all">
          See all
          <ChevronRight aria-hidden />
        </button>
      </div>
      <div className="post-more-grid">
        {(posts ?? Array.from({ length: MORE_SHOWN }, () => null)).map((p, i) =>
          p ? (
            <button
              key={String(p.id)}
              type="button"
              className="post-more-tile"
              aria-label={`Post ${postRef(p)}, score ${p.stats.score.total}`}
              onClick={() => getNav().push({ screen: postScreen(p.id), play: null })}
              data-testid="post-more-tile"
              data-post-id={String(p.id)}
            >
              <span className="tile-art">
                <WaitImg src={(p.files.preview.jpg ?? p.files.sample.jpg)!} />
              </span>
              <span className="tile-nums" aria-hidden>
                <span className="tile-up">
                  <ArrowUp />
                  {compact(p.stats.score.total)}
                </span>
                <span className="tile-favs">
                  <Heart />
                  {compact(p.stats.fav_count)}
                </span>
              </span>
            </button>
          ) : (
            <span key={i} className="post-more-tile sk-tile" aria-hidden />
          ),
        )}
      </div>
    </section>
  );
}
