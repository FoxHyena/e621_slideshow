"use client";

/**
 * The field of Search on Both (docs/inkbunny/UX.md §5, §18), under the site switch: Back, the one field with the Both mark where
 * the magnifier was and "Search both" in it, and Search once there is text. Recent, Saved and the Favorites row are Search's own
 * (`SearchScreen`), which has this in place of e621's tag form. Lazily loaded with Inkbunny's other screens.
 */
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { warmIbGuest } from "@/lib/ib/client";
import { getNav } from "@/nav/history";
import { BothSearchField } from "./BothSearchField";
import { openBothResults, openIbArtist } from "./nav";

export function BothSearchForm({ initial = "", onText }: { initial?: string; onText?: (text: string) => void }) {
  const [text, set] = useState(initial);
  const setText = (t: string) => {
    set(t);
    onText?.(t);
  };
  // Inkbunny's guest session takes a login and a rating on its lane: start it as the screen opens, not at the first autosuggest
  useEffect(() => warmIbGuest(), []);
  return (
    <form
      className="search-form"
      data-ib
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        openBothResults(text);
      }}
    >
      <div className="head-row">
        <button type="button" className="toolbar-circle" aria-label="Back" onClick={() => void getNav().back()}>
          <ChevronLeft aria-hidden />
        </button>
        <div className="grow">
          <BothSearchField value={text} onChange={setText} onSubmit={openBothResults} onArtist={(name) => openIbArtist(name)} autoFocus mark />
        </div>
        {text.trim() && (
          <button type="submit" className="btn-gold" data-size="compact" data-testid="search-submit">
            Search
          </button>
        )}
      </div>
    </form>
  );
}
