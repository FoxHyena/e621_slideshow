"use client";

/**
 * Search on Inkbunny (docs/inkbunny/UX.md §5), under the site switch: the keyword field with
 * autocomplete, the footnote, "Recent on Inkbunny", and Popular as the empty state (by favorites, with
 * the span chip Today · Week · Month). Lazily loaded with Inkbunny's other screens.
 */
import { ChevronLeft, ChevronRight, Heart } from "lucide-react";
import { useState } from "react";
import { StateBlock } from "@/components/State";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { getFeeds } from "@/state/feeds";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { FeedBody, PlayFab, PostMenu, postSheet } from "@/screens/feedParts";
import { IbChips } from "./IbChips";
import { IbSearchField } from "./IbSearchField";
import { openIbArtist, openIbResults, replaceScreen } from "./nav";
import { daysOfSpan, ibNoMatch, POPULAR_HEAD, spanParams, type Media } from "./params";
import { onIbTag } from "./tags";
import { useIbFeed } from "./useIbFeed";

const ALL_MEDIA: Media = { image: true, gif: true, video: true };

export function IbSearchPane() {
  const history = useStore(getPrefs().store, (p) => p.ib.history);
  const signedIn = useStore(getIbFlags().store, (f) => f.user !== null);
  const [text, setText] = useState("");
  const typing = text.trim() !== "";
  const search = (t: string) => openIbResults(t);
  return (
    <>
      <form
        className="search-form"
        data-ib
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(text);
        }}
      >
        <div className="head-row">
          <button type="button" className="toolbar-circle" aria-label="Back" onClick={() => void getNav().back()}>
            <ChevronLeft aria-hidden />
          </button>
          <div className="grow">
            <IbSearchField value={text} onChange={setText} onSubmit={search} onArtist={(name, favorites) => openIbArtist(name, favorites ? "favs" : "gallery")} autoFocus />
          </div>
          {typing && (
            <button type="submit" className="btn-gold" data-size="compact" data-testid="search-submit">
              Search
            </button>
          )}
        </div>
      </form>
      <p className="ib-note" data-testid="ib-search-note">
        Inkbunny matches keywords loosely.
      </p>

      {history.length > 0 && (
        <section aria-labelledby="ib-recent-h">
          <div className="list-label">
            <h2 id="ib-recent-h">Recent on Inkbunny</h2>
            <button type="button" onClick={() => getPrefs().clearIbHistory()}>
              Clear
            </button>
          </div>
          <div className="chips search-recent">
            {history.map((h) => (
              <button key={h.tags} type="button" className="chip" onClick={() => search(h.tags)} data-testid="ib-recent-search">
                {h.tags}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* as on e621's side: the way to your favorites, here Inkbunny's (the Favorites screen's chip set to it) */}
      {signedIn && !typing && (
        <ul className="list-group">
          <li>
            <a
              href="/favorites"
              className="list-row"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                getPrefs().setFeedChip("favorites", "ib");
                getNav().push({ screen: { kind: "favorites", params: "" }, play: null });
              }}
              data-testid="ib-open-favorites"
            >
              <span className="row-well" data-tone="pink" aria-hidden>
                <Heart />
              </span>
              <span className="row-text">
                <b>Your Inkbunny favorites</b>
              </span>
              <ChevronRight aria-hidden className="row-chev" />
            </a>
          </li>
        </ul>
      )}

      {!typing && <Popular />}
    </>
  );
}

/** "Popular this week": by favorites over the span; its feed is tied to the Search screen, so Play finds it. */
function Popular() {
  const { entry, sheet } = useScreen();
  // the span is in the address (`/search?span=day`), so a reload and a shared link keep it
  const screen = entry.route.screen;
  const days = daysOfSpan(screen.kind === "search" ? screen.params : undefined);
  const setDays = (d: number) => {
    const params = spanParams(d);
    void replaceScreen({ screen: { kind: "search", ...(params ? { params } : {}) }, play: null }, sheet !== null, true);
  };
  const feed = useIbFeed({ kind: "popular", days }, ALL_MEDIA);
  const reg = getFeeds();
  useStore(feed?.version ?? reg.generation, (v) => v);
  const more = days === 1 ? 7 : days === 7 ? 30 : null;
  return (
    <section aria-labelledby="ib-popular-h" data-testid="ib-popular">
      <div className="list-label">
        <h2 id="ib-popular-h">Popular {POPULAR_HEAD[days] ?? "this week"}</h2>
      </div>
      <IbChips
        days={days}
        onDays={setDays}
      />
      <FeedBody
        feed={feed}
        grid={false}
        route={entry.route}
        onTag={onIbTag}
        empty={(stats) => (
          <StateBlock
            mood="snooze"
            head={`Nothing popular ${days === 1 ? "today" : POPULAR_HEAD[days] ?? "this week"} yet`}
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
      <PlayFab feed={feed} route={entry.route} />
      {postSheet(sheet) !== null && <PostMenu feed={feed} id={postSheet(sheet)!} />}
    </section>
  );
}
