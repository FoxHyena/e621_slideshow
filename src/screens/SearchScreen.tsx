"use client";

/**
 * Search (`/search`, UX §5): the tag box with autocomplete, recent and saved searches, and a way to
 * your favorites. Submitting opens Results.
 */
import { ChevronRight, ExternalLink, Flame, Heart, Star, Trash2 } from "lucide-react";
import { Suspense, useState } from "react";
import { SiteMark } from "@/components/SiteMark";
import { bothResultsScreen } from "@/nav/siteLinks";
import { BothSearchForm, IbSearchPane } from "@/shell/lazy";
import { bothFavLine, ibFavCount } from "@/state/favTotals";
import { getIbFlags } from "@/state/ibFlags";
import { useSwitch } from "@/state/site";
import { TagText, tagText } from "@/components/TagText";
import { SORT_LABEL } from "@/lib/feed/filters";
import { carryWords, leftBehind } from "@/lib/query/carry";
import type { Order } from "@/lib/settings";
import { getNav } from "@/nav/history";
import { getArtists } from "@/state/artists";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import type { FeedSite } from "@/state/sources";
import { useStore } from "@/state/store";
import { useScreen } from "@/shell/context";
import { defaultFilters, openResults } from "./actions";
import { SearchForm } from "./SearchForm";

/** A saved search's line: its tags and whatever it sorts or limits by. */
function savedLine(s: { name: string; tags: string; order: Order; date: { enabled: boolean } }) {
  const bits = [s.order !== "newest" ? SORT_LABEL[s.order] : null, s.date.enabled ? "Dated" : null].filter((b): b is string => !!b);
  // a search named after its tags already shows them as its name
  const tags = s.name !== s.tags;
  if (!tags && bits.length === 0) return null;
  return (
    <small>
      {tags && <TagText tags={s.tags} />}
      {bits.map((b, i) => (
        <span key={b}>
          {(tags || i > 0) && <span className="tag-dot"> · </span>}
          {b}
        </span>
      ))}
    </small>
  );
}

const plain = (e: React.MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);

/** What was last typed on a Search screen, by its history entry: kept when the switch turns `/search?site=ib` into `/search`. */
let kept: { key: string; draft: { text: string; site: FeedSite } } | null = null;

/** `site`: Inkbunny's Search opened from one of its pages, whatever side is picked. */
export function SearchScreen({ site }: { site?: "ib" }) {
  const nav = getNav();
  const { key } = useScreen().entry;
  const history = useStore(getPrefs().store, (p) => p.history);
  const saved = useStore(getPrefs().store, (p) => p.saved);
  // known once your favorites have been read (Artists › Suggested, For You), as on Settings' account row
  const me = useStore(getSession().store, (x) => x.user?.name ?? null);
  const favCount = useStore(getArtists().store, (a) => (me && a.user === me ? a.favorites : 0));
  // Search follows the app-wide switch (S5): eLicks21 is e621's tags, stInkBunny Inkbunny's keywords, and Both (S6) one box for both sites.
  // With Inkbunny off the switch is e621's alone (UX §1, §5), and the field has no mark.
  const { choice: picked, shown: ibOn } = useSwitch();
  const choice = site ?? picked;
  const bothHistory = useStore(getPrefs().store, (p) => p.ib.bothHistory);
  const both = choice === "both";
  // what you typed comes along when you change sides, and is as you left it when you come back: only typing makes a new draft (DECISIONS 2026-12-21)
  const [draft, setDraft] = useState(() => (kept?.key === key ? kept.draft : { text: "", site: choice }));
  const onText = (text: string) => {
    const now = { text, site: choice };
    kept = { key, draft: now };
    setDraft(now);
  };
  const field = { initial: carryWords(draft.text, draft.site, choice), onText };
  const recent = both ? bothHistory : history;
  const ibUserNow = useStore(getIbFlags().store, (f) => f.user);
  // only the signed-in account's own count
  const ibFavs = useStore(ibFavCount, (c) => (c.user !== null && c.user === ibUserNow ? c.n : null));
  // a recent Both search again: it moves to the top, as e621's does
  const openBoth = (t: string) => {
    getPrefs().addBothHistory(t);
    nav.push({ screen: bothResultsScreen(t), play: null });
  };
  if (choice === "ib")
    return (
      <div className="screen-frame">
        <h1 tabIndex={-1} className="sr-only">
          Search
        </h1>
        <Suspense fallback={null}>
          <IbSearchPane {...field} left={leftBehind(draft.text, draft.site, choice)} />
        </Suspense>
      </div>
    );
  return (
    <div className="screen-frame">
      <h1 tabIndex={-1} className="sr-only">
        Search
      </h1>
      {both ? (
        <Suspense fallback={null}>
          <BothSearchForm {...field} />
        </Suspense>
      ) : (
        <SearchForm key="e6" {...field} onSubmit={(t) => openResults(t)} onBack={() => void nav.back()} icon={ibOn ? <SiteMark site="e6" className="field-mark" /> : undefined} />
      )}

      {recent.length > 0 && (
        <section aria-labelledby="recent-h">
          <div className="list-label">
            <h2 id="recent-h">{both ? "Recent on Both" : "Recent"}</h2>
            <button type="button" onClick={() => (both ? getPrefs().clearBothHistory() : getPrefs().clearHistory())}>
              Clear
            </button>
          </div>
          <div className="chips search-recent">
            {recent.map((h) => (
              <button key={h.tags} type="button" className="chip" onClick={() => (both ? openBoth(h.tags) : openResults(h.tags))} data-testid={both ? "both-recent-search" : "recent-search"}>
                <TagText tags={h.tags} />
              </button>
            ))}
          </div>
        </section>
      )}

      {saved.length > 0 && (
        <section aria-labelledby="saved-h">
          <h2 id="saved-h" className="list-label">
            Saved
          </h2>
          <ul className="list-group">
            {saved.map((s) => (
              <li key={s.id} className="list-row saved-row">
                <button
                  type="button"
                  className="saved-open"
                  onClick={() => openResults(s.tags, { ...defaultFilters(), order: s.order, date: s.date })}
                  data-testid="saved-search"
                >
                  <span className="row-well" aria-hidden>
                    <Star />
                  </span>
                  <span className="row-text">
                    <b>{s.name === s.tags ? tagText(s.tags) : s.name}</b>
                    {savedLine(s)}
                  </span>
                </button>
                <button
                  type="button"
                  className="row-more"
                  aria-label={`Delete ${s.name}`}
                  onClick={() => getPrefs().setSaved(saved.filter((x) => x.id !== s.id))}
                >
                  <Trash2 aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className={`list-group${recent.length || saved.length ? "" : " search-first"}`}>
        <li>
          <a
            href="/favorites"
            className="list-row"
            onClick={(e) => {
              if (!plain(e)) return;
              e.preventDefault();
              nav.push({ screen: { kind: "favorites", params: "" }, play: null });
            }}
            data-testid="open-favorites"
          >
            <span className="row-well" data-tone="pink" aria-hidden>
              <Heart />
            </span>
            <span className="row-text">
              <b>Your favorites</b>
              {choice === "both" ? (
                bothFavLine(favCount, ibFavs) && <small data-testid="favorites-count">{bothFavLine(favCount, ibFavs)}</small>
              ) : (
                favCount > 0 && <small data-testid="favorites-count">{`${favCount.toLocaleString("en-US")} post${favCount === 1 ? "" : "s"}`}</small>
              )}
            </span>
            <ChevronRight aria-hidden className="row-chev" />
          </a>
        </li>
        {both && (
          <li>
            <a
              href="/popular"
              className="list-row"
              onClick={(e) => {
                if (!plain(e)) return;
                e.preventDefault();
                nav.push({ screen: { kind: "popular" }, play: null });
              }}
              data-testid="ib-open-popular"
            >
              <span className="row-well" aria-hidden>
                <Flame />
              </span>
              <span className="row-text">
                <b>Popular on Inkbunny</b>
              </span>
              <ChevronRight aria-hidden className="row-chev" />
            </a>
          </li>
        )}
      </ul>
      <a href="https://e621.net/help/cheatsheet" target="_blank" rel="noopener" className="link-row">
        {both ? "e621 search cheatsheet" : "Search cheatsheet"} <ExternalLink aria-hidden />
      </a>
    </div>
  );
}
