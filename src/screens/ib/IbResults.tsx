"use client";

/**
 * Inkbunny's Results (`/search?site=ib&text=…`, docs/inkbunny/UX.md §5): the usual Results layout, a pill
 * with the keywords (tap to edit), the Media and order chips (Newest · Popular: Inkbunny has no score
 * order), the feed or grid, Play. "No submissions match" when it matched nothing.
 */
import { Link2, MoreHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { StateBlock } from "@/components/State";
import { mediaLabel } from "@/lib/feed/filters";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { Dropdown } from "@/shell/Dropdown";
import { Sheet, SheetAction } from "@/shell/Sheet";
import { getFeeds } from "@/state/feeds";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { shareUrlFor } from "@/player/share";
import { copyText } from "@/screens/actions";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, Toolbar, useGrid } from "@/screens/feedParts";
import { IbChips } from "./IbChips";
import { IbSearchField } from "./IbSearchField";
import { openIbArtist, replaceScreen } from "./nav";
import { decodeIbResults, encodeIbResults, ibNoMatch, type IbResultsView } from "./params";
import { onIbTag } from "./tags";
import { useIbFeed } from "./useIbFeed";

export function IbResultsScreen({ params }: { params: string }) {
  const { entry, sheet } = useScreen();
  const r = useMemo(() => decodeIbResults(params), [params]);
  const feed = useIbFeed(useMemo(() => ({ kind: "search" as const, text: r.text, order: r.order }), [r.text, r.order]), r.media);
  const reg = getFeeds();
  useStore(feed?.version ?? reg.generation, (v) => v);
  const [grid, setGrid] = useGrid();
  const route = entry.route;

  const go = (next: IbResultsView) => void replaceScreen({ screen: { kind: "results", params: encodeIbResults(next) }, play: null }, sheet !== null);
  const search = (text: string) => {
    const t = text.trim();
    if (!t) return;
    getPrefs().addIbHistory(t);
    go({ ...r, text: t });
  };

  const empty = (stats: { blacklisted: number; hidden: number; rated?: number }) => (
    <StateBlock
      mood="look"
      screen
      head="No submissions match"
      text={stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 || mediaLabel(r.media) !== null ? ibNoMatch(mediaLabel(r.media) !== null ? 1 : 0, stats) : `Inkbunny matched no keywords for “${r.text}”.`}
      testId="ib-results-empty"
      actions={
        <button type="button" className="btn-tonal" onClick={() => getNav().openSheet("edit")}>
          Edit search
        </button>
      }
    />
  );

  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined}>
        <Toolbar
          middle={
            <h1 tabIndex={-1} className="results-title">
              <button type="button" className="field6" onClick={() => getNav().openSheet("edit")} aria-label={`Search: ${r.text}. Edit`} data-testid="query-pill">
                <Search aria-hidden />
                <span>{r.text}</span>
              </button>
            </h1>
          }
        >
          <GridToggle grid={grid} setGrid={setGrid} />
          <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" data-menu="menu" onClick={() => getNav().openSheet("menu")}>
            <MoreHorizontal aria-hidden />
          </button>
        </Toolbar>
        <IbChips media={r.media} onMedia={(media) => go({ ...r, media })} order={r.order} onOrder={(order) => go({ ...r, order })} />
        <FeedBody feed={feed} grid={grid} route={route} empty={empty} onTag={onIbTag} />
        <PlayFab feed={feed} route={route} />
        {sheet === "edit" && (
          <Sheet title="Search" full testId="sheet-edit">
            <EditForm initial={r.text} onSubmit={search} />
          </Sheet>
        )}
        {sheet === "menu" && <ResultsMenu />}
        {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
      </div>
    </GridSet>
  );
}

function EditForm({ initial, onSubmit }: { initial: string; onSubmit: (text: string) => void }) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="search-form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(text);
      }}
    >
      <IbSearchField
        value={text}
        onChange={setText}
        onSubmit={onSubmit}
        onArtist={(name, favorites) => openIbArtist(name, favorites ? "favs" : "gallery")}
        autoFocus
        testId="ib-edit-text"
      />
      <div className="search-go">
        <button type="submit" className="btn-gold" data-size="compact" disabled={!text.trim()} data-testid="search-submit">
          Search
        </button>
      </div>
    </form>
  );
}

function ResultsMenu() {
  const { entry } = useScreen();
  const url = shareUrlFor(entry);
  const copy = () => {
    // Write while the tap still counts as a user gesture (Safari), then close.
    if (url) void copyText(url.href, "Share link copied");
    void getNav().back();
  };
  return (
    <Dropdown anchor="menu" label="Results" width={260} testId="sheet-results-menu">
      <div className="sheet-rows" data-wells>
        <SheetAction icon={Link2} label="Copy share link" onClick={copy} data-testid="copy-share-link" />
      </div>
    </Dropdown>
  );
}
