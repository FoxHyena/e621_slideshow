"use client";

/**
 * `/ib-artist/<name>` (docs/inkbunny/UX.md §3, §4): the e621 artist page's layout with the artist's own
 * avatar, the name, "Inkbunny · 1.2k submissions", Gallery · Scraps · Favorites, the chips, then the
 * posts as a feed or a grid. Segment and chips are in the URL. A guest reads; there's no Watch pill until
 * S2. A name Inkbunny doesn't know is its own state, decided by one `username_autosuggest` check, made
 * only when a feed comes back empty.
 */
import { Link2, MoreHorizontal, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import { Seg } from "@/components/v6";
import { OnE621, SheetContext } from "@/components/SheetParts";
import { noMatchSentence, StateBlock } from "@/components/State";
import { ibCall } from "@/lib/ib/client";
import { IbQueue } from "@/lib/ib/queue";
import { mediaLabel } from "@/lib/feed/filters";
import { siteArtistUrl } from "@/nav/postLinks";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { Sheet } from "@/shell/Sheet";
import { getFeeds } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { copyText } from "@/screens/actions";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, Toolbar } from "@/screens/feedParts";
import { IbChips } from "./IbChips";
import { replaceScreen } from "./nav";
import { artistSpec, countLine, decodeArtist, encodeArtist, SEGMENT_LABEL, type IbArtistView, type Segment } from "./params";
import { onIbTag } from "./tags";
import { useIbFeed } from "./useIbFeed";

const MENU = "ib-artist-menu";
const SEGMENTS: Segment[] = ["gallery", "scraps", "favs"];
const NAME = /^[\w-]{1,64}$/;

/** What a visit has learned about a name: its spelling and its avatar, from the artist's own posts. */
const learned = new Map<string, { name: string; icon: string | null }>();

/** Whether Inkbunny has this user: one lookup per name a visit, only asked when a feed came back empty. */
const asked = new Map<string, Promise<boolean>>();
function userExists(name: string): Promise<boolean> {
  const key = name.toLowerCase();
  let p = asked.get(key);
  if (!p) {
    p = ibCall<{ results?: { value?: unknown }[] } & Record<string, unknown>>("username_autosuggest", { username: name }, { lane: "user" }).then((r) =>
      (r.results ?? []).some((u) => typeof u.value === "string" && u.value.toLowerCase() === key),
    );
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
  const [grid, setGrid] = useState(false);
  const route = entry.route;
  const q = feed?.queue;
  const posts = q?.posts ?? [];
  const key = name.toLowerCase();

  // the artist's own posts name them and carry their avatar (a Favorites feed holds other people's)
  const own = view.segment !== "favs" ? posts.find((p) => p.tags.artist?.includes(key)) : undefined;
  if (own) learned.set(key, { name: own.uploader_name ?? name, icon: own.ib?.icon ?? null });
  const who = learned.get(key);
  const shown = who?.name ?? name;

  // an empty feed: is it a quiet artist, or no such artist?
  const empty = !!q && q.exhausted && posts.length === 0 && !q.error && q.stats.hidden + q.stats.blacklisted === 0;
  const [missing, setMissing] = useState<{ name: string; missing: boolean } | null>(null);
  useEffect(() => {
    if (!NAME.test(name)) return;
    if (!empty) return;
    let live = true;
    userExists(name).then(
      (ok) => live && setMissing({ name: key, missing: !ok }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [empty, name, key]);
  const notFound = !NAME.test(name) || (empty && missing?.name === key && missing.missing);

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
          head={`No Inkbunny artist called ‘${name}’`}
          text="Check the spelling, or search Inkbunny."
          actions={
            <button
              type="button"
              className="btn-tonal"
              onClick={() => {
                getPrefs().setSearchSite("ib");
                getNav().push({ screen: { kind: "search" }, play: null });
              }}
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
  const line = countLine(total, view.segment);
  const emptyState = (stats: { blacklisted: number; hidden: number }) =>
    stats.blacklisted + stats.hidden > 0 || mediaLabel(view.media) !== null ? (
      <StateBlock mood="look" screen head="No posts match" text={noMatchSentence(mediaLabel(view.media) !== null ? 1 : 0, stats)} testId="ib-artist-empty" />
    ) : (
      <StateBlock
        mood="look"
        screen
        head="Nothing here yet"
        text={view.segment === "favs" ? `${shown} hasn’t favorited anything.` : `${shown} hasn’t posted any ${view.segment === "scraps" ? "Scraps" : "submissions"}.`}
        testId="ib-artist-empty"
      />
    );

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
          <Avatar seed={key} photo={who?.icon} className="hero-mark hero-mark-72" />
          <h1 tabIndex={-1} className="screen-title hero-title" data-long={shown.length > 24 || undefined}>
            {shown.replaceAll("_", " ")}
          </h1>
          <span className="hero-handle ib-hero-line" data-testid="ib-artist-count">
            {line ? `Inkbunny · ${line}` : "Inkbunny"}
          </span>
        </div>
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
        <IbChips
          media={view.media}
          onMedia={(media) => go({ ...view, media })}
          order={view.segment === "favs" ? undefined : view.order}
          onOrder={(order) => go({ ...view, order })}
        />
        <FeedBody feed={feed} grid={grid} route={route} empty={emptyState} onTag={onIbTag} />
        <PlayFab feed={feed} route={route} />
        {sheet === MENU && <ArtistMenu name={name} shown={shown} icon={who?.icon ?? null} />}
        {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
      </div>
    </GridSet>
  );
}

function ArtistMenu({ name, shown, icon }: { name: string; shown: string; icon: string | null }) {
  const close = () => getNav().back();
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
      </div>
    </Sheet>
  );
}
