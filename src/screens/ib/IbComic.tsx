"use client";

/**
 * `/ib-comic/<sub>` (docs/inkbunny/UX.md §6): a multi-page Inkbunny submission as a comic, laid out as
 * e621's comic page is (src/screens/ComicPage.tsx): Back and the tools (Share, ⋯), the name and one line,
 * the artist (no Follow pill: UX §15), the description as plain text, every page three to a row with the
 * one you stopped on ringed gold, "Open on Inkbunny", and Play, which opens the reader where you stopped.
 * A one-page submission has no comic: its post page opens instead (S1h's screen, `ibPost`). The
 * submission is its own comic source (P6): no e621 pool is asked.
 */
import { Ban, BookOpen, ChevronRight, ExternalLink, Lock, MoreHorizontal, Play, RefreshCw, Share } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { askError, autoAllowed, IbAskFailed, IbBlocked, IbMissing, ibBlockedWords, useIbMember, type IbAskError } from "@/components/IbAskPanel";
import { InlineLoader } from "@/components/Loader";
import { ibComicOf, thumbOf, usePlace } from "@/feed/comics";
import type { Post } from "@/lib/e621/types";
import { ago, artists } from "@/lib/feed/format";
import { parseBlacklist } from "@/lib/query/blacklist";
import { ibPausedUntil, isIbAbort, skipIbBackOff } from "@/lib/ib/client";
import { idNumber } from "@/lib/ib/ids";
import { ownerOf } from "@/lib/slideshow/pages";
import { plainDescription } from "@/nav/description";
import { artistScreen } from "@/nav/postLinks";
import { sitePostUrl } from "@/nav/siteLinks";
import { getNav } from "@/nav/history";
import { postParam, readOfIb } from "@/nav/routes";
import { InfoDesc } from "@/player/sheets";
import { useScreen } from "@/shell/context";
import { Sheet } from "@/shell/Sheet";
import { blacklistOf, getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { copyText } from "@/screens/actions";
import { Toolbar } from "@/screens/feedParts";
import { ibSubmission } from "@/lib/ib/submission";
import { WaitImg } from "@/feed/picWait";
import { warm } from "@/feed/picWaitWarm";
import { displayUrl } from "@/lib/slideshow/media";

/** A finger on a page (or on Play): its screen picture starts coming while the tap finishes, for the reader. */
const warmPage = (p: Post | undefined) => void (p && warm(displayUrl(p, "sample"), true));

type Found =
  | { status: "loading" }
  | { status: "ready"; post: Post }
  | { status: "missing" }
  | { status: "error"; error: IbAskError };

/**
 * The submission: what a feed already fetched shows at once, and the description (feeds don't ask for it)
 * comes after. Try again and Refresh ask Inkbunny again (`fresh`); a busy answer is asked again by itself
 * when the lane's wait is up.
 */
function useSubmission(sub: number): [Found, () => void, boolean] {
  const [got, setGot] = useState<{ sub: number; f: Found } | null>(null);
  // Try again's count is this submission's: another submission on this screen is asked from the cache again
  const [tries, setTries] = useState({ sub, n: 0 });
  const fresh = tries.sub === sub && tries.n > 0;
  // busy answers in a row (after BUSY_AUTO_MAX the screen stops asking by itself and leaves Try now)
  const [busy, setBusy] = useState({ sub, n: 0 });
  const busyRuns = busy.sub === sub ? busy.n : 0;
  const seen = ownerOf(sub);
  useEffect(() => {
    // not cancelled on leaving: the answer is kept for the next screen that wants it, and an aborted call
    // would take a guest sign-in being made with it (the effect runs twice in development)
    let live = true;
    ibSubmission(sub, { describe: true, fresh })
      .then((post) => {
        if (!live) return;
        setBusy({ sub, n: 0 });
        setGot({ sub, f: post ? { status: "ready", post } : { status: "missing" } });
      })
      .catch((e: unknown) => {
        if (!live || isIbAbort(e)) return;
        const error = askError(e, ibPausedUntil());
        setBusy((b) => ({ sub, n: error.cause === "busy" && b.sub === sub ? b.n + 1 : error.cause === "busy" ? 1 : 0 }));
        setGot({ sub, f: { status: "error", error } });
      });
    return () => {
      live = false;
    };
  }, [sub, tries]); // eslint-disable-line react-hooks/exhaustive-deps -- `fresh` is `tries`'s
  const f = got?.sub === sub ? got.f : seen ? ({ status: "ready", post: seen } as const) : ({ status: "loading" } as const);
  // an error with a post already in hand (a feed's) keeps showing the post
  return [f.status === "error" && seen ? { status: "ready", post: seen } : f, () => (setGot(null), setTries((t) => ({ sub, n: t.sub === sub ? t.n + 1 : 1 }))), autoAllowed(busyRuns)];
}

export function IbComicScreen({ sub }: { sub: number }) {
  const { entry, sheet } = useScreen();
  const [found, retry, auto] = useSubmission(sub);
  const post = found.status === "ready" ? found.post : null;
  const comic = ibComicOf(post, 0);
  const lone = !!post && !comic;
  // one page is no comic: its post page (UX §6)
  const left = useRef(false);
  useEffect(() => {
    if (!lone || left.current) return;
    left.current = true;
    getNav().replace({ screen: { kind: "ibPost", sub, page: 0 }, play: null });
  }, [lone, sub]);

  const place = usePlace(-sub);
  const pages = comic?.posts ?? [];
  const locked = pages.length > 0 && pages.every((p) => p.files.original.url === null);
  const blacklist = useStore(getPrefs().store, blacklistOf);
  const username = useStore(getSession().store, (s) => s.user?.name);
  const rules = parseBlacklist(blacklist);
  const [now] = useState(() => Date.now());

  const placeAt = place === null ? -1 : pages.findIndex((p) => idNumber(p.id) === place);
  const readable = (p: Post | undefined) => !!p && thumbOf(p, rules, username) !== null && p.files.original.url !== null;
  const firstAt = pages.findIndex(readable);
  const startAt = placeAt >= 0 && readable(pages[placeAt]) ? placeAt : firstAt;
  // the name as Inkbunny spells it (the artist tag is lowercase)
  const by = post ? (post.uploader_name ?? artists(post)[0] ?? null) : null;
  const read = (at: number) => {
    const p = pages[at];
    if (p) getNav().push({ screen: entry.route.screen, play: null, read: readOfIb(p.id) });
  };

  const share = async () => {
    const url = `${location.origin}/ib-comic/${sub}`;
    if (navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    await copyText(url, "Link copied");
  };

  return (
    <div className="screen-frame comic-page" data-testid="comic-page" data-ib-sub={sub} data-site="ib" data-locked={locked || undefined}>
      <Toolbar>
        {comic && (
          <button type="button" className="toolbar-circle" aria-label="Share comic" onClick={() => void share()} data-testid="comic-share">
            <Share aria-hidden />
          </button>
        )}
        {comic && (
          <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" onClick={() => getNav().openSheet(`ib-comic:${sub}`)} data-testid="comic-more">
            <MoreHorizontal aria-hidden />
          </button>
        )}
      </Toolbar>
      {(found.status === "loading" || lone) && (
        <div className="post-page-wait">
          <InlineLoader label={`Finding submission #${sub}`} />
        </div>
      )}
      {found.status === "missing" && <IbMissing sub={sub} testId="comic-missing" />}
      {found.status === "error" && (
        <div className="comic-state" data-testid="comic-error">
          <IbAskFailed
            sub={sub}
            error={found.error}
            auto={auto}
            onRetry={retry}
            onNow={() => {
              skipIbBackOff();
              retry();
            }}
          />
        </div>
      )}
      {post && comic && (
        <>
          <div className="comic-head">
            <h1 tabIndex={-1} className="screen-title" data-testid="comic-name">
              {comic.name}
            </h1>
            <p className="comic-sub" data-testid="comic-sub">
              {/* UX §6's words: "Comic" when Inkbunny types it so, else just the count */}
              {post.ib?.comic && "Comic · "}
              {comic.total} pages · posted {ago(post.created_at, now)} ago
            </p>
          </div>
          <div className="comic-cols">
            <div className="comic-side">
              {by && (
                <div className="list-group comic-artist">
                  <div className="list-row">
                    <button type="button" className="row-main" onClick={() => getNav().push({ screen: artistScreen("ib", by), play: null })} data-testid="comic-artist">
                      <Avatar seed={by} photo={post.ib?.icon} className="post-avatar" />
                      <span className="row-text">
                        <b>{by.replaceAll("_", " ")}</b>
                        <small>on Inkbunny</small>
                      </span>
                    </button>
                  </div>
                </div>
              )}
              {plainDescription(post.ib?.description) && (
                <section className="post-info-panel comic-desc" aria-label="Description">
                  <h3 className="info-label">Description</h3>
                  <InfoDesc text={plainDescription(post.ib?.description)} plain testId="comic-desc" />
                </section>
              )}
            </div>
            <div className="comic-main">
              {/* every page locked: say why, rather than a wall of locks (UX §11), where the pages would start */}
              {locked && <IbBlocked sub={sub} kind={post.ib?.blocked} />}
              {/* nothing is reachable when every page is locked: no header, no tiles */}
              {!locked && (
              <div className="list-label">
                <span>Pages</span>
                {placeAt >= 0 && <span data-testid="comic-place">You are on page {placeAt + 1}</span>}
              </div>
              )}
              {!locked && (
              <div className="comic-pages" data-testid="comic-pages">
                {pages.map((p, i) => (
                  <IbTile
                    key={String(p.id)}
                    n={i + 1}
                    page={p}
                    here={i === placeAt}
                    src={thumbOf(p, rules, username)}
                    onOpen={() => getNav().push({ screen: entry.route.screen, play: null, view: postParam(p.id) })}
                  />
                ))}
              </div>
              )}
            </div>
            {/* a locked comic's state block has its way out: one Open on Inkbunny, not two */}
            {!locked && (
              <div className="list-group comic-links">
                <a className="list-row" href={sitePostUrl(post.id)} target="_blank" rel="noopener" data-testid="comic-ib">
                  <span className="row-well" aria-hidden>
                    <ExternalLink />
                  </span>
                  <span className="row-text">
                    <b>Open on Inkbunny</b>
                    <small>Post #{sub}</small>
                  </span>
                  <ChevronRight aria-hidden className="row-chev" />
                </a>
              </div>
            )}
          </div>
          {startAt >= 0 && (
            <button type="button" className="play-fab" aria-label={`Read from page ${startAt + 1}`} onPointerDown={() => warmPage(pages[startAt])} onClick={() => read(startAt)} data-testid="comic-play">
              <Play aria-hidden />
            </button>
          )}
        </>
      )}
      {post && comic && sheet === `ib-comic:${sub}` && (
        <Sheet title={comic.name} testId="sheet-comic" pop>
          <div className="well-group">
            <button
              type="button"
              className="well-row"
              onClick={async () => {
                await getNav().back();
                retry();
              }}
              data-testid="comic-refresh"
            >
              <RefreshCw aria-hidden />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              className="well-row"
              disabled={firstAt < 0}
              onClick={async () => {
                await getNav().back();
                read(firstAt);
              }}
              data-testid="comic-read-first"
            >
              <BookOpen aria-hidden />
              <span>Read from page 1</span>
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** One page: its thumb, not cropped, its number under it. A page Inkbunny doesn't show a guest is a lock; one on your blacklist the gate's mark. */
function IbTile({ n, page, here, src, onOpen }: { n: number; page: Post; here: boolean; src: string | null; onOpen: () => void }) {
  const member = useIbMember();
  const locked = page.files.original.url === null;
  const hidden = !locked && !src;
  const f = page.files.preview;
  const ratio = f.width > 0 && f.height > 0 ? `${f.width} / ${f.height}` : undefined;
  return (
    <button
      type="button"
      className="comic-tile"
      aria-label={locked ? `Page ${n}, ${ibBlockedWords(page.ib?.blocked, "page", member)}` : hidden ? `Page ${n}, on your blacklist` : `Page ${n}`}
      aria-current={here ? "page" : undefined}
      disabled={locked}
      onClick={onOpen}
      onPointerDown={src ? () => warmPage(page) : undefined}
      data-testid="comic-tile"
      data-missing={locked || undefined}
    >
      <span className="comic-pic" data-empty={!src || undefined} style={src ? (ratio ? { aspectRatio: ratio } : undefined) : { aspectRatio: ratio ?? "4 / 3" }}>
        {src ? (
          <WaitImg src={src} />
        ) : locked ? (
          <Lock aria-hidden />
        ) : hidden ? (
          <Ban aria-hidden />
        ) : null}
      </span>
      {n}
    </button>
  );
}
