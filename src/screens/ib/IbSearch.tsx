"use client";

/**
 * Search on Inkbunny (docs/inkbunny/UX.md §5), under the site switch: the keyword field with
 * autocomplete, the footnote, "Recent on Inkbunny", and the ways to Popular (IbPopular, `/popular`) and your favorites. Lazily loaded with Inkbunny's other screens.
 */
import { ChevronLeft, ChevronRight, Flame, Heart } from "lucide-react";
import { useState } from "react";
import { getNav } from "@/nav/history";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { IbSearchField } from "./IbSearchField";
import { openIbArtist, openIbResults } from "./nav";

/** `left`: words of a search typed on another side that Inkbunny can't read, said while the field is as it came. */
export function IbSearchPane({ initial = "", onText, left = [] }: { initial?: string; onText?: (text: string) => void; left?: string[] }) {
  const history = useStore(getPrefs().store, (p) => p.ib.history);
  const signedIn = useStore(getIbFlags().store, (f) => f.user !== null);
  const [text, set] = useState(initial);
  const setText = (t: string) => {
    set(t);
    onText?.(t);
  };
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
            <IbSearchField value={text} onChange={setText} onSubmit={search} onArtist={(name, favorites) => openIbArtist(name, favorites ? "favs" : "gallery")} autoFocus mark />
          </div>
          {typing && (
            <button type="submit" className="btn-gold" data-size="compact" data-testid="search-submit">
              Search
            </button>
          )}
        </div>
      </form>
      <p className="ib-note" data-testid="ib-search-note">
        {left.length ? `Left out on Inkbunny: ${left.join(", ")}` : "Inkbunny matches keywords loosely."}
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

      {/* as on e621's side: the way to your favorites (Inkbunny's; Both's Search is its own, BothSearch.tsx) */}
      {!typing && (
        <ul className="list-group">
          <li>
            <a
              href="/popular"
              className="list-row"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                getNav().push({ screen: { kind: "popular" }, play: null });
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
          {signedIn && (
            <li>
              <a
                href="/favorites"
                className="list-row"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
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
          )}
        </ul>
      )}
    </>
  );
}

