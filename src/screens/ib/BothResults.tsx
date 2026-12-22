"use client";

/**
 * Results of Search on Both (`/search?site=both&text=…`, docs/inkbunny/UX.md §5, §18; owner-locked 2026-12-01): one feed from
 * both sites, each post naming its site. The usual Results layout: the pill with your words (tap to edit), the Media and Order
 * chips (Newest · Most favorited: no score order), one line under them that names the words only e621 understands, the feed or
 * grid, Play. A site that fails is S4's one row above the other's posts. In the Inkbunny chunk: reached only through `lazy.ts`.
 */
import { Info, Link2, MoreHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { StateBlock } from "@/components/State";
import { TagText, tagText } from "@/components/TagText";
import { mediaLabel } from "@/lib/feed/filters";
import { MergedQueue } from "@/lib/ib/merge";
import { mixedNote } from "@/lib/ib/mixed";
import { splitMixed } from "@/lib/query/mixed";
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
import { BothRow } from "./BothRow";
import { BothSearchField } from "./BothSearchField";
import { IbChips } from "./IbChips";
import { openIbArtist, replaceScreen } from "./nav";
import { BOTH_ORDER_LABEL, decodeIbResults, encodeBothResults, type IbResultsView } from "./params";
import { onSiteTag } from "./tags";
import { useBothSearch } from "./useBothFeed";

export function BothResultsScreen({ params }: { params: string }) {
  const { entry, sheet } = useScreen();
  const r = useMemo(() => decodeIbResults(params), [params]);
  const feed = useBothSearch(r.text, r.order, r.media);
  const reg = getFeeds();
  useStore(feed?.version ?? reg.generation, (v) => v);
  const [grid, setGrid] = useGrid();
  const route = entry.route;
  const q = feed?.queue instanceof MergedQueue ? feed.queue : null;
  const note = useMemo(() => mixedNote(splitMixed(r.text)), [r.text]);

  const go = (next: IbResultsView) => void replaceScreen({ screen: { kind: "results", params: encodeBothResults(next) }, play: null }, sheet !== null);
  const search = (text: string) => {
    const t = text.trim().replace(/\s+/g, " ");
    if (!t) return;
    getPrefs().addBothHistory(t);
    go({ ...r, text: t });
  };

  const empty = (stats: { blacklisted: number; hidden: number; rated?: number }) => (
    <StateBlock
      mood="look"
      screen
      head="No posts match"
      text={
        stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 || mediaLabel(r.media) !== null
          ? "Your filters, ratings or blacklist hide everything that matched."
          : `Neither site has anything for “${tagText(r.text)}”.`
      }
      testId="both-results-empty"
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
              <button type="button" className="field6" onClick={() => getNav().openSheet("edit")} aria-label={`Search: ${tagText(r.text)}. Edit`} data-testid="query-pill">
                <Search aria-hidden />
                <span><TagText tags={r.text} /></span>
              </button>
            </h1>
          }
        >
          <GridToggle grid={grid} setGrid={setGrid} />
          <button data-pop-end type="button" className="toolbar-circle" aria-label="More" aria-haspopup="dialog" data-menu="menu" onClick={() => getNav().openSheet("menu")}>
            <MoreHorizontal aria-hidden />
          </button>
        </Toolbar>
        <IbChips media={r.media} onMedia={(media) => go({ ...r, media })} order={r.order} onOrder={(order) => go({ ...r, order })} orderLabels={BOTH_ORDER_LABEL} />
        {note && (
          <p className="ib-note ib-note-info" data-testid="both-note">
            <Info aria-hidden />
            <span>{note}</span>
          </p>
        )}
        {q && q.error === null && <BothRow failures={q.failures} retry={() => q.retry()} lift={() => q.lift("ib")} />}
        <FeedBody feed={feed} grid={grid} route={route} empty={empty} onTag={onSiteTag} />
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
      <BothSearchField value={text} onChange={setText} onSubmit={onSubmit} onArtist={(name) => openIbArtist(name)} autoFocus testId="both-edit-text" />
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
