"use client";

/**
 * `/ib-artist/<name>` (docs/inkbunny/UX.md §3, §4): the e621 artist page's layout with the artist's own
 * avatar, the name, "Inkbunny · 1.2k submissions", Gallery · Scraps · Favorites, the chips, then the
 * posts as a feed or a grid. Segment and chips are in the URL. A guest reads; a member with a website session
 * gets Watch (IbWatch.tsx), anyone else the small "Watch on Inkbunny ↗". A name Inkbunny doesn't know is its own state, decided by one `username_autosuggest` check, made
 * only when a feed comes back empty.
 */
import { Link2, MoreHorizontal, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import { Seg } from "@/components/v6";
import { OpenOnInkbunny } from "@/components/IbAskPanel";
import { ensureInkbunnyOn } from "@/screens/ibTurnOn";
import { OnE621, SheetContext } from "@/components/SheetParts";
import { StateBlock } from "@/components/State";
import type { QueueStats } from "@/lib/slideshow/queue";
import { ibCall } from "@/lib/ib/client";
import { SUGGEST_MIN } from "@/lib/ib/suggest";
import { IbQueue } from "@/lib/ib/queue";
import { mediaLabel } from "@/lib/feed/filters";
import { siteArtistUrl } from "@/nav/siteLinks";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { Sheet } from "@/shell/Sheet";
import { getFeeds } from "@/state/feeds";
import { useStore } from "@/state/store";
import { copyText, openIbSignIn } from "@/screens/actions";
import { getIbFlags } from "@/state/ibFlags";
import { ibArtistUrl } from "@/lib/ib/ids";
import { SnoozeNote, SnoozeRow, useSnoozedUntil } from "@/screens/snooze";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, Toolbar, useGrid } from "@/screens/feedParts";
import { IbArtistBridge } from "./ArtistBridge";
import { IbChips } from "./IbChips";
import { IbSuggests, knownIcon, unwatchSheetOf, UnwatchSheet, useCanWatch, useWatching, WatchButton } from "./IbWatch";
import type { WebMember } from "@/lib/ib/web";
import { openIbSearch, replaceScreen } from "./nav";
import { artistSpec, countLine, decodeArtist, emptyKind, ibNoMatch, encodeArtist, SEGMENT_LABEL, type IbArtistView, type Segment } from "./params";
import { onIbTag } from "./tags";
import { useIbFeed } from "./useIbFeed";

const MENU = "ib-artist-menu";
const SEGMENTS: Segment[] = ["gallery", "scraps", "favs"];
const NAME = /^[\w-]{1,64}$/;

/** What a visit has learned about a name: its spelling and its avatar, from the artist's own posts. */
const learned = new Map<string, { name: string; icon: string | null }>();
/** An artist's avatar, if this visit has seen a post of theirs (the watchlist carries none). */
export const learnedIcon = (name: string): string | null => learned.get(name.toLowerCase())?.icon ?? null;

/**
 * Whether Inkbunny has this user: one lookup per name a visit, only asked when the Gallery came back empty.
 * "yes": the exact name is there. "no": nothing at all starts with it. "unsure": other names came back but
 * not this one (the list can be cut short), so it doesn't call the artist missing. A search by `username`
 * can't tell a missing user from an empty gallery (both are an empty list), so there's no cheaper check.
 */
type Known = "yes" | "no" | "unsure";
const asked = new Map<string, Promise<Known>>();
export function userKnown(name: string, call: typeof ibCall = ibCall): Promise<Known> {
  const key = name.toLowerCase();
  // the lookup completes from SUGGEST_MIN characters: a shorter name can't be settled by it
  if (name.length < SUGGEST_MIN) return Promise.resolve("unsure");
  let p = asked.get(key);
  if (!p) {
    p = call<{ results?: { value?: unknown }[] } & Record<string, unknown>>("username_autosuggest", { username: name }, { lane: "user" }).then((r): Known => {
      // only a list that is there and empty is "nothing starts with it"
      if (!Array.isArray(r.results)) return "unsure";
      const rows = r.results;
      if (rows.some((u) => typeof u?.value === "string" && u.value.toLowerCase() === key)) return "yes";
      return rows.length === 0 ? "no" : "unsure";
    });
    // a failed lookup is asked again next time
    p.catch(() => asked.delete(key));
    asked.set(key, p);
  }
  return p;
}

export function IbArtistScreen({ name, params }: { name: string; params: string }) {
  const { entry, sheet } = useScreen();
  const view = useMemo(() => decodeArtist(params), [params]);
  const spec = useMemo(() => artistSpec(name, view), [name, view]);
  const feed = useIbFeed(NAME.test(name) ? spec : null, view.media);
  const reg = getFeeds();
  useStore(feed?.version ?? reg.generation, (v) => v);
  const signedOut = useStore(getIbFlags().store, (f) => f.user === null);
  const watching = useWatching(name);
  // Watch writes with a website session; without one (signed out, Reading only) the small pill opens Inkbunny
  const canWatch = useCanWatch();
  // "Inkbunny suggests", after a watch made with the button on this visit to the page; Hide or Undo closes it
  const [suggestedFor, setSuggestedFor] = useState<{ name: string; members: WebMember[] } | null>(null);
  // kept with the artist they came for, so a screen reused for another artist shows none of them
  const suggested = suggestedFor?.name === name.toLowerCase() ? suggestedFor.members : null;
  const setSuggested = (members: WebMember[] | null) => setSuggestedFor(members ? { name: name.toLowerCase(), members } : null);
  const [grid, setGrid] = useGrid();
  const route = entry.route;
  const q = feed?.queue;
  const posts = q?.posts ?? [];
  const key = name.toLowerCase();

  // the artist's own posts name them and carry their avatar (a Favorites feed holds other people's)
  const own = view.segment !== "favs" ? posts.find((p) => p.tags.artist?.includes(key)) : undefined;
  if (own) learned.set(key, { name: own.uploader_name ?? name, icon: own.ib?.icon ?? null });
  const who = learned.get(key);
  const shown = who?.name ?? name;

  // an empty Gallery with nothing counted against it: a quiet artist, or no such artist? Asked once, never
  // for a name this visit has seen posts or an avatar for, nor after the per-visit cap
  const stats = q?.stats;
  const nothingCounted = !!stats && stats.hidden + stats.blacklisted + (stats.rated ?? 0) === 0 && !(q instanceof IbQueue && q.unavailable > 0);
  const empty = (view.segment === "gallery" || view.segment === "favs") && !!q && q.exhausted && posts.length === 0 && !q.error && q.cause !== "cap" && nothingCounted && !learned.has(key);
  const [missing, setMissing] = useState<{ name: string; known: Known } | null>(null);
  useEffect(() => {
    if (!NAME.test(name) || !empty) return;
    let live = true;
    userKnown(name).then(
      (known) => live && setMissing({ name: key, known }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [empty, name, key]);
  const notFound = !NAME.test(name) || (empty && missing?.name === key && missing.known === "no");

  const go = (next: IbArtistView) => {
    const p = encodeArtist(next);
    void replaceScreen({ screen: { kind: "ibArtist", name, ...(p ? { params: p } : {}) }, play: null }, sheet !== null);
  };

  if (notFound)
    return (
      <div className="screen-frame">
        <Toolbar />
        <StateBlock
          mood="look"
          screen
          head={`No Inkbunny artist called “${name}”`}
          text="Check the spelling, or search Inkbunny."
          actions={
            <button
              type="button"
              className="btn-tonal"
              onClick={() =>
                // with Inkbunny off (a cold link) this turns it on first, with its toast (UX §13); Search then opens on Inkbunny
                void ensureInkbunnyOn().then((on) => {
                  if (!on) return;
                  openIbSearch();
                })
              }
            >
              <Search aria-hidden className="state-icon" />
              Search
            </button>
          }
          testId="ib-artist-missing"
        />
      </div>
    );

  const total = q instanceof IbQueue ? q.total : null;
  const siteHref = siteArtistUrl("ib", name);
  const line = countLine(total, view.segment);
  const unavailable = q instanceof IbQueue ? q.unavailable : 0;
  const mediaOn = mediaLabel(view.media) !== null;
  // Favorites of a name the lookup hasn't confirmed can't say "hasn't favorited anything"
  const favsSettled = learned.has(key) || (missing?.name === key && missing.known === "yes");
  const guestsOnly = !!q && !!stats && q.exhausted && posts.length === 0 && !q.error && emptyKind(view.segment, stats, unavailable, mediaOn) === "guests";
  const emptyState = (stats: QueueStats) => {
    const display = shown.replaceAll("_", " ");
    switch (emptyKind(view.segment, stats, unavailable, mediaOn)) {
      case "guests":
        // everything they have is for signed-in members: say so, and leave the way out (UX §3, §11)
        return (
          <StateBlock
            mood="look"
            screen
            head="This artist hides their work from guests"
            text="Their submissions are for signed‑in members."
            testId="ib-artist-guests"
            actions={
              // Sign in (gold) while signed out, the way out quiet under it; tonal where it stands alone
              <>
                {signedOut && (
                  <button type="button" className="btn-gold" onClick={openIbSignIn} data-testid="ib-artist-sign-in">
                    Sign in
                  </button>
                )}
                {siteHref && <OpenOnInkbunny href={siteHref} tonal={!signedOut} />}
              </>
            }
          />
        );
      case "match":
        return <StateBlock mood="look" screen head="No posts match" text={ibNoMatch(mediaOn ? 1 : 0, stats)} testId="ib-artist-empty" />;
      case "friends":
        return (
          <StateBlock mood="look" screen head="Nothing to show" text={`${display} has ${unavailable === 1 ? "a submission" : "submissions"} only friends can see.`} testId="ib-artist-empty" />
        );
      default:
        return (
          <StateBlock
            mood="snooze"
            screen
            head="Nothing here yet"
            text={view.segment === "favs" ? (favsSettled ? `${display} hasn’t favorited anything.` : "Inkbunny showed no favorites for this name.") : `${display} hasn’t posted any ${view.segment === "scraps" ? "scraps" : "submissions"}.`}
            testId="ib-artist-empty"
          />
        );
    }
  };

  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        <Toolbar>
          <GridToggle grid={grid} setGrid={setGrid} />
          <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" onClick={() => getNav().openSheet(MENU)} data-testid="artist-menu">
            <MoreHorizontal aria-hidden />
          </button>
        </Toolbar>
        <div className="artist-hero" data-testid="artist-hero">
          <Avatar seed={key} photo={who?.icon} waiting={!who && !!q && posts.length === 0 && !q.exhausted && !q.error} className="hero-mark hero-mark-72" />
          <h1 tabIndex={-1} className="screen-title hero-title" data-long={shown.length > 24 || undefined}>
            {shown.replaceAll("_", " ")}
          </h1>
          <span className="hero-handle ib-hero-line" data-testid="ib-artist-count">
            {(line ? `Inkbunny · ${line}` : "Inkbunny") + (watching && !canWatch ? " · You watch them" : "")}
          </span>
          {canWatch && watching !== null && <WatchButton name={name} icon={who?.icon ?? null} watching={watching} onWatched={setSuggested} onUndo={() => setSuggested(null)} />}
          {/* signed out or Reading only: the pill opens their page on Inkbunny (UX §3) */}
          {!canWatch && watching === false && ibArtistUrl(name) && (
            <a className="follow-pill ib-watch" href={ibArtistUrl(name)!} target="_blank" rel="noopener noreferrer" data-testid="ib-watch">
              Watch on Inkbunny ↗
            </a>
          )}
          {/* asleep: until when, and Wake (the watch stays; only Following leaves their posts out) */}
          <SnoozeNote site="ib" name={key} label={shown.replaceAll("_", " ")} photo={who?.icon ?? null} />
        </div>
        {suggested && suggested.length > 0 && <IbSuggests members={suggested} onHide={() => setSuggested(null)} />}
        <IbArtistBridge name={name} />
        <div className="ib-segs">
          <Seg<Segment>
            label="Show"
            testId="ib-artist-segments"
            hug={16}
            value={view.segment}
            options={SEGMENTS.map((s) => ({ value: s, label: SEGMENT_LABEL[s] }))}
            onChange={(segment) => go({ ...view, segment, order: segment === "favs" ? "new" : view.order })}
          />
        </div>
        {/* nothing to filter when everything they have is for members; every other empty state keeps the chips, as e621's artist page does (a filter may be what emptied it) */}
        {!guestsOnly && (
          <IbChips
            media={view.media}
            onMedia={(media) => go({ ...view, media })}
            order={view.segment === "favs" ? undefined : view.order}
            onOrder={(order) => go({ ...view, order })}
          />
        )}
        <FeedBody feed={feed} grid={grid} route={route} empty={emptyState} onTag={onIbTag} siteOut={siteHref ? (lone: boolean) => <OpenOnInkbunny href={siteHref} tonal={lone} /> : undefined} />
        <PlayFab feed={feed} route={route} />
        {sheet === MENU && <ArtistMenu name={name} shown={shown} icon={who?.icon ?? null} watching={watching === true} />}
        {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
        {unwatchSheetOf(sheet) && <UnwatchSheet name={unwatchSheetOf(sheet)!} icon={unwatchSheetOf(sheet)!.toLowerCase() === key ? (who?.icon ?? null) : knownIcon(unwatchSheetOf(sheet)!)} />}
      </div>
    </GridSet>
  );
}

function ArtistMenu({ name, shown, icon, watching }: { name: string; shown: string; icon: string | null; watching: boolean }) {
  const close = () => getNav().back();
  const asleep = useSnoozedUntil("ib", name) !== null;
  const href = siteArtistUrl("ib", name);
  return (
    <Sheet title={shown} testId="sheet-artist-menu" pop head={<SheetContext seed={name.toLowerCase()} title={shown.replaceAll("_", " ")} line="Inkbunny" photo={icon} />}>
      <div className="well-group">
        <button
          type="button"
          className="well-row"
          onClick={() => {
            // write while the tap still counts as a user gesture (Safari), then close
            void copyText(`${location.origin}/ib-artist/${encodeURIComponent(name)}`, "Link copied");
            void close();
          }}
          data-testid="artist-copy-link"
        >
          <Link2 aria-hidden />
          <span>Copy link</span>
        </button>
        {href && <OnE621 href={href} close={close} testId="artist-ib" site="ib" />}
        {(watching || asleep) && <SnoozeRow site="ib" name={name} label={shown.replaceAll("_", " ")} photo={icon} close={close} />}
      </div>
    </Sheet>
  );
}
