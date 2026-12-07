"use client";

/**
 * The Inkbunny search field (UX §5): keywords with spaces, autocomplete under it from
 * `search_autosuggest` (the keyword and its count) and, for one word, `username_autosuggest` (artist rows
 * with their avatars, and "Favorites of <name>"). The markup is TagInput's (`.field6`, `.suggest`); the
 * calls go through the Inkbunny lane (a request a second at most), after 250 ms of quiet, from 3
 * characters, once per term, and are cancelled the moment the text changes.
 */
import { Heart, Search, X } from "lucide-react";
import { SiteMark } from "@/components/SiteMark";
import { useEffect, useId, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { formatCount } from "@/components/TagInput";
import { mayBeArtist, SUGGEST_DEBOUNCE_MS, SUGGEST_MIN, suggestArtists, suggestKeywords, type ArtistSuggestion, type KeywordSuggestion } from "@/lib/ib/suggest";
import { useNavAutofocus } from "@/nav/focus";

interface Found {
  term: string;
  keywords: KeywordSuggestion[];
  artists: ArtistSuggestion[];
}
type Row = { kind: "keyword"; keyword: KeywordSuggestion } | { kind: "artist"; artist: ArtistSuggestion } | { kind: "favs"; artist: ArtistSuggestion };

/** Answers already in, by lower-cased term: typing back over a word asks nothing. The newest 100 are kept. */
const cache = new Map<string, Found>();
export const CACHE_MAX = 100;
export const cacheSize = () => cache.size;
export function remember(term: string, found: Found) {
  cache.delete(term);
  cache.set(term, found);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/** The word being typed: Inkbunny's autosuggest completes a keyword, not a phrase. */
export const lastWord = (term: string) => /\S*$/.exec(term.trimEnd())![0];

/** The text with a picked keyword in place of the word being typed (whatever space follows is dropped). */
export function pickKeyword(value: string, keyword: string): string {
  const t = value.trimEnd();
  return `${t.slice(0, t.length - lastWord(t).length)}${keyword}`;
}

/** The rows for what came back: keywords, then artists, then "Favorites of" the first artist. */
export function suggestionRows(found: Pick<Found, "keywords" | "artists">): Row[] {
  const rows: Row[] = found.keywords.map((keyword) => ({ kind: "keyword", keyword }));
  for (const artist of found.artists) rows.push({ kind: "artist", artist });
  if (found.artists[0]) rows.push({ kind: "favs", artist: found.artists[0] });
  return rows;
}

export function IbSearchField({
  value,
  onChange,
  onSubmit,
  onArtist,
  autoFocus,
  mark,
  testId = "ib-search-text",
}: {
  value: string;
  onChange: (v: string) => void;
  /** a keyword search for this text (what was typed, or a keyword picked) */
  onSubmit: (text: string) => void;
  /** an artist picked: their page, or their Favorites */
  onArtist: (name: string, favorites: boolean) => void;
  autoFocus?: boolean;
  /** stInkBunny's mark where the magnifier was: Search's own screen, not Results' edit sheet (S6) */
  mark?: boolean;
  testId?: string;
}) {
  const listId = useId();
  const ref = useRef<HTMLInputElement>(null);
  // after the push's slide, not during it (src/nav/focus.ts)
  useNavAutofocus(ref, autoFocus);
  const [found, setFound] = useState<Found | null>(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const blur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(blur.current), []);

  const term = value.trim().replace(/\s+/g, " ").toLowerCase();
  const word = lastWord(term);
  const searchable = word.length >= SUGGEST_MIN;

  useEffect(() => {
    if (!searchable) return;
    const hit = cache.get(term);
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        const opts = { signal: ctrl.signal };
        try {
          if (hit) {
            setFound(hit);
            setActive(-1);
            return;
          }
          const keywords = await suggestKeywords(word, opts);
          setFound({ term, keywords, artists: [] });
          setActive(-1);
          // only one word can be a name: a second request a second later, when it can
          const artists = mayBeArtist(term) ? await suggestArtists(term, opts) : [];
          const all = { term, keywords, artists };
          remember(term, all);
          setFound(all);
        } catch {
          // cancelled, or failed: the old rows stay; a search still works from what was typed
        }
      },
      hit ? 0 : SUGGEST_DEBOUNCE_MS,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [term, word, searchable]);

  // only the rows for what is typed now, never stale ones
  const rows = found && found.term === term && searchable ? suggestionRows(found) : [];
  const showList = open && rows.length > 0;

  const choose = (row: Row) => {
    setOpen(false);
    if (row.kind === "keyword") {
      // the picked keyword takes the place of the word being typed
      const text = pickKeyword(value, row.keyword.keyword);
      onChange(text);
      onSubmit(text);
    } else onArtist(row.artist.name, row.kind === "favs");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // an IME confirming a word sends Enter too; that Enter is the IME's
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (showList) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => (a + 1) % rows.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a <= 0 ? rows.length - 1 : a - 1));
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
      {mark ? <SiteMark site="ib" className="field-mark" /> : <Search aria-hidden />}
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        role="combobox"
        aria-controls={listId}
        aria-expanded={showList}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="Search Inkbunny"
        placeholder="Search keywords"
        value={value}
        data-testid={testId}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        onKeyDown={onKeyDown}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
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
        <ul id={listId} role="listbox" data-testid="ib-suggest" className="suggest">
          {rows.map((row, i) => (
            <li
              key={`${row.kind}:${row.kind === "keyword" ? row.keyword.keyword : row.artist.name}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-kind={row.kind}
              data-testid={`ib-suggest-${row.kind}`}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(row);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {row.kind === "keyword" ? (
                <>
                  <span className="suggest-tag" style={{ color: "var(--color-tag-general)" }}>
                    {row.keyword.keyword}
                  </span>
                  {row.keyword.count !== null && <span className="row-value">{formatCount(row.keyword.count)}</span>}
                </>
              ) : row.kind === "artist" ? (
                <>
                  <span className="suggest-artist">
                    <Avatar seed={row.artist.name} photo={row.artist.icon} className="suggest-mark" />
                    <span className="suggest-tag">{row.artist.name.replaceAll("_", " ")}</span>
                  </span>
                  <span className="row-value">Artist</span>
                </>
              ) : (
                <>
                  <span className="suggest-artist">
                    <Heart aria-hidden className="suggest-heart" />
                    <span className="suggest-tag">Favorites of {row.artist.name.replaceAll("_", " ")}</span>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
