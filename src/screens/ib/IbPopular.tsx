"use client";

/**
 * Popular, the second tab on stInkBunny (S5, docs/inkbunny/UX.md §13): Inkbunny's most favorited, Today · Week · Month,
 * in place of For You. It was Search's empty state until the switch; the feed is the same (`{ kind: "popular", days }`),
 * so Play finds it the same way. The span and the Media chip are kept while the app is open, not in the address (a tab's
 * address has no parameters). Lazily loaded with Inkbunny's other screens.
 */
import { Search } from "lucide-react";
import { useState } from "react";
import { StateBlock } from "@/components/State";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";
import { getNav, openSheetName } from "@/nav/history";
import { isLocked, setLockedY } from "@/nav/scroll";
import { FeedBody, GridSet, GridToggle, PlayFab, PostMenu, postSheet, useGrid } from "@/screens/feedParts";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { getFeeds } from "@/state/feeds";
import { useStore } from "@/state/store";
import { IbChips } from "./IbChips";
import { ibNoMatch, POPULAR_HEAD, type Media } from "./params";
import { onIbTag } from "./tags";
import { useIbFeed } from "./useIbFeed";

/** What was picked, for as long as the app stays open. */
const view: { days: number; media: Media } = { days: 7, media: DEFAULT_FILTERS.media };

export function IbPopularScreen() {
  const { entry, sheet } = useScreen();
  const [days, setDaysState] = useState(view.days);
  const [media, setMediaState] = useState(view.media);
  const [grid, setGrid] = useGrid();
  // a new span or filter starts the feed from the top (as e621's chips do), after the open menu has closed
  const change = async (apply: () => void) => {
    if (sheet !== null && openSheetName()) {
      setLockedY(0);
      await getNav().back();
    }
    apply();
    if (isLocked()) setLockedY(0);
    else window.scrollTo(0, 0);
  };
  const setDays = (d: number) => void change(() => setDaysState((view.days = d)));
  const setMedia = (m: Media) => void change(() => setMediaState((view.media = m)));
  const feed = useIbFeed({ kind: "popular", days }, media);
  const reg = getFeeds();
  useStore(feed?.version ?? reg.generation, (v) => v);
  const route = entry.route;
  const more = days === 1 ? 7 : days === 7 ? 30 : null;
  return (
    <GridSet value={setGrid}>
      <div className="screen-frame" data-grid={grid || undefined} data-testid="ib-popular">
        <TitleRow title="Popular">
          <div className="tools">
            <button type="button" className="toolbar-circle tool-search" aria-label="Search" onClick={() => getNav().push({ screen: { kind: "search" }, play: null }, { from: "for-you" })}>
              <Search aria-hidden />
            </button>
            <GridToggle grid={grid} setGrid={setGrid} />
          </div>
        </TitleRow>
        <p className="ib-note" data-testid="ib-popular-note">
          Most favorited on Inkbunny {POPULAR_HEAD[days] ?? "this week"}.
        </p>
        <IbChips media={media} onMedia={setMedia} days={days} onDays={setDays} />
        <FeedBody
          feed={feed}
          grid={grid}
          route={route}
          anchorKey="for-you:popular"
          onTag={onIbTag}
          empty={(stats) => (
            <StateBlock
              mood="snooze"
              head={`Nothing popular ${days === 1 ? "today" : (POPULAR_HEAD[days] ?? "this week")} yet`}
              text={stats.blacklisted + stats.hidden + (stats.rated ?? 0) > 0 ? ibNoMatch(0, stats) : "Popular goes by favorites."}
              testId="ib-popular-empty"
              actions={
                more && (
                  <button type="button" className="btn-tonal" onClick={() => setDays(more)} data-testid="ib-popular-wider">
                    Show {POPULAR_HEAD[more]}
                  </button>
                )
              }
            />
          )}
        />
        <PlayFab feed={feed} route={route} />
        {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
      </div>
    </GridSet>
  );
}
