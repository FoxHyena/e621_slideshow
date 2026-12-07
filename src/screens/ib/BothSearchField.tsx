"use client";

/**
 * The search field on Both (docs/inkbunny/UX.md §5, §18; owner-locked 2026-12-01): plain words for both sites, one list of
 * suggestions. For the word at the caret it asks e621 (`tags/autocomplete`) and Inkbunny (`search_autosuggest`, and for a field
 * that holds one word, `username_autosuggest`); a word both sites have is one row with both counts, an artist's row ends "artist on
 * e621" / "artist on Inkbunny". The markup is TagInput's (`.field6`, `.suggest`). Inkbunny's calls go through its lane (a request a
 * second at most), after 250 ms of quiet, from 3 characters, once per word, and are cancelled the moment the word changes.
 */
import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { SiteMark } from "@/components/SiteMark";
import { formatCount, tokenAt } from "@/components/TagInput";
import { autocompleteTags } from "@/lib/e621/client";
import { TAG_CATEGORY_COLORS } from "@/lib/e621/types";
import { mergeSuggestions, type MixedRow } from "@/lib/ib/mixed";
import { mayBeArtist, SUGGEST_DEBOUNCE_MS, suggestArtists, suggestKeywords, type ArtistSuggestion, type KeywordSuggestion } from "@/lib/ib/suggest";
import type { AutocompleteTag } from "@/lib/e621/types";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { useNavAutofocus } from "@/nav/focus";

interface Found {
  term: string;
  rows: MixedRow[];
}

/** Answers already in, by word and what was asked: typing back over a word asks nothing. The newest 100 are kept. */
const cache = new Map<string, MixedRow[]>();
const CACHE_MAX = 100;
function remember(key: string, rows: MixedRow[]) {
  cache.delete(key);
  cache.set(key, rows);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/** A row's identity: what it is, not its place (the keyboard highlight is held by it). */
const rowKey = (r: MixedRow) => (r.kind === "artist" ? `artist:${r.site}:${r.name}` : `word:${r.name}`);

/** The words only e621 reads are not asked of Inkbunny: a `~` word, and the words with a colon, a bracket or a star (e621's own syntax). */
const searchable = (term: string) => term.length >= 3 && !/[:(*]/.test(term);

export function BothSearchField({
  value,
  onChange,
  onSubmit,
  onArtist,
  autoFocus,
  mark,
  testId = "both-search-text",
}: {
  value: string;
  onChange: (v: string) => void;
  /** a search for this text, on both sites */
  onSubmit: (text: string) => void;
  /** an Inkbunny artist picked: their page (an e621 artist is a tag, and goes into the field like any other) */
  onArtist: (name: string) => void;
  autoFocus?: boolean;
  /** the Both mark where the magnifier was: Search's own screen, where the tab bar is under the keyboard (not Results' edit sheet) */
  mark?: boolean;
  testId?: string;
}) {
  const listId = useId();
  const ref = useRef<HTMLInputElement>(null);
  // after the push's slide, not during it (src/nav/focus.ts)
  useNavAutofocus(ref, autoFocus);
  const creds = useStore(getSession().store, (s) => s.creds);
  const [query, setQuery] = useState<ReturnType<typeof tokenAt> | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  // the row you moved to is held by what it is, not by its place: a later site's answer re-ranks the rows
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const blur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(blur.current), []);

  // an emptied field has no word at the caret, whatever was last remembered
  const term = value ? (query?.text.toLowerCase() ?? "") : "";
  const ready = searchable(term);
  // a `~` word is e621's alone; names are asked only while the field holds just that one word
  const askIb = query?.prefix !== "~";
  const askArtists = !!query && askIb && query.prefix === "" && mayBeArtist(term) && value.trim() === query.text;

  useEffect(() => {
    if (!ready) return;
    const key = `${term}|${askIb ? (askArtists ? 2 : 1) : 0}`;
    const hit = cache.get(key);
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        if (hit) {
          setFound({ term, rows: hit });
          setActiveKey(null);
          return;
        }
        let e6: AutocompleteTag[] = [];
        let words: KeywordSuggestion[] = [];
        let artists: ArtistSuggestion[] = [];
        let failed = false;
        const show = () => {
          setFound({ term, rows: mergeSuggestions(e6, words, artists) });
        };
        setActiveKey(null);
        const opts = { signal: ctrl.signal };
        // each site's answer is shown as it comes; one that fails leaves the other's rows
        await Promise.all([
          autocompleteTags(term, creds, ctrl.signal)
            .then((r) => {
              e6 = r;
              show();
            })
            .catch(() => {
              failed = true;
            }),
          askIb
            ? (async () => {
                // Inkbunny's autosuggest completes a keyword: `red_f` is "red f" there
                words = await suggestKeywords(term.replaceAll("_", " "), opts);
                show();
                // a second request a second later, only when the field can be a name
                if (askArtists) {
                  artists = await suggestArtists(term, opts);
                  show();
                }
              })().catch(() => {
                failed = true;
              })
            : Promise.resolve(),
        ]);
        if (!ctrl.signal.aborted && !failed) {
          const rows = mergeSuggestions(e6, words, artists);
          remember(key, rows);
        }
      },
      hit ? 0 : SUGGEST_DEBOUNCE_MS,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [term, ready, askIb, askArtists, creds]);

  // only the rows for the word being typed, never stale ones
  const rows = found && found.term === term && ready ? found.rows : [];
  const showList = open && rows.length > 0;
  const active = activeKey === null ? -1 : rows.findIndex((r) => rowKey(r) === activeKey);

  const update = (el: HTMLInputElement) => {
    setQuery(tokenAt(el.value, el.selectionStart ?? el.value.length));
    setOpen(true);
  };

  const choose = (row: MixedRow) => {
    if (row.kind === "artist" && row.site === "ib") {
      setOpen(false);
      onArtist(row.name);
      return;
    }
    if (!query) return;
    // the picked word takes the place of the word being typed, with its `-` or `~` kept
    const before = value.slice(0, query.start);
    const after = value.slice(query.end);
    const insert = `${query.prefix}${row.name}`;
    const spacer = after.startsWith(" ") ? "" : " ";
    onChange(before + insert + spacer + after);
    setOpen(false);
    setQuery(null);
    const caret = before.length + insert.length + 1;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(caret, caret);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // an IME confirming a word sends Enter too; that Enter is the IME's
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (showList) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveKey(rowKey(rows[(active + 1) % rows.length]));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveKey(rowKey(rows[active <= 0 ? rows.length - 1 : active - 1]));
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        return;
      }
      // Enter takes the row you moved to; with none, what you typed is the search
      if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        choose(rows[active]);
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (value.trim()) onSubmit(value);
    }
  };

  return (
    <div className="field6" data-has={value ? "" : undefined}>
      {mark ? <SiteMark site="both" className="field-mark" /> : <Search aria-hidden />}
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        role="combobox"
        aria-controls={listId}
        aria-expanded={showList}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="Search both"
        placeholder="Search both"
        value={value}
        data-testid={testId}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        onKeyDown={onKeyDown}
        onChange={(e) => {
          onChange(e.target.value);
          update(e.target);
        }}
        onClick={(e) => update(e.currentTarget)}
        onFocus={() => clearTimeout(blur.current)}
        onBlur={() => {
          clearTimeout(blur.current);
          blur.current = setTimeout(() => setOpen(false), 150);
        }}
      />
      {value && (
        <button
          type="button"
          className="field-clear"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
        >
          <X aria-hidden strokeWidth={2.6} />
        </button>
      )}
      {showList && (
        <ul id={listId} role="listbox" data-testid="both-suggest" className="suggest">
          {rows.map((row, i) => (
            <li
              key={rowKey(row)}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-kind={row.kind === "artist" ? `artist-${row.site}` : "word"}
              data-testid={row.kind === "artist" ? `both-suggest-artist-${row.site}` : "both-suggest-word"}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(row);
              }}
              onMouseEnter={() => setActiveKey(rowKey(row))}
            >
              {row.kind === "word" ? (
                <>
                  <span className="suggest-tag" style={{ color: `var(--color-tag-${row.e6?.category ?? "general"}, ${TAG_CATEGORY_COLORS[row.e6?.category ?? "general"]})` }}>
                    {row.e6?.was && <span className="suggest-was">{row.e6.was.replaceAll("_", " ")} → </span>}
                    {row.name.replaceAll("_", " ")}
                  </span>
                  <span className="row-value suggest-counts">
                    {row.e6 && (
                      <span data-site="e6">
                        e621 <b>{formatCount(row.e6.count)}</b>
                      </span>
                    )}
                    {row.ib && (
                      <span data-site="ib">
                        Inkbunny{row.ib.count !== null && <> <b>{formatCount(row.ib.count)}</b></>}
                      </span>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <span className="suggest-artist">
                    <Avatar seed={row.name} photo={row.icon} className="suggest-mark" />
                    <span className="suggest-tag">{row.name.replaceAll("_", " ")}</span>
                  </span>
                  <span className="row-value">{row.site === "e6" ? "artist on e621" : "artist on Inkbunny"}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
