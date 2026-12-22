"use client";

/**
 * The tag search form: the field with autocomplete, the tag counter, and Search. Shared by the Search
 * screen and the Results edit sheet; apart from the Search screen so the first load (which has Results'
 * code through the feed screens) doesn't carry the rest of Search.
 */
import { ChevronLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import TagInput from "@/components/TagInput";
import { normTags } from "@/lib/feed/filters";
import { buildQuery, DEFAULT_TAG_LIMIT } from "@/lib/query/build";
import { readPasted } from "@/lib/query/pasted";
import { getNav } from "@/nav/history";
import { DEFAULT_SEARCH } from "@/lib/settings";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";

/** Show the tag counter once a search uses this many. */
const COUNT_FROM = 30;

/** Open an e621 post's own page, over the current screen. */
export function openPost(id: number): void {
  getNav().push({ screen: { kind: "post", id }, play: null });
}

export function SearchForm({
  initial,
  onText,
  onSubmit,
  onPost = openPost,
  onBack,
  icon,
}: {
  initial: string;
  /** every change of the field: Search keeps it for the other sides of the switch */
  onText?: (text: string) => void;
  onSubmit: (tags: string) => void;
  /** a pasted post link or number (`readPasted`): its page opens instead of a search for it */
  onPost?: (id: number) => void;
  /** the Search screen's top row: back, the field, and Search once there's something to search */
  onBack?: () => void;
  /** what leads the field in place of the magnifier: the site's mark, while Inkbunny is on (S6) */
  icon?: ReactNode;
}) {
  const [tags, set] = useState(initial);
  const setTags = (t: string) => {
    set(t);
    onText?.(t);
  };
  const { creds, user } = useStore(getSession().store, (s) => s);
  const limit = user?.tag_query_limit ?? DEFAULT_TAG_LIMIT;
  const used = buildQuery({ ...DEFAULT_SEARCH, tags }, limit).tagCount;
  const over = used > limit;
  const submit = () => {
    // a pasted e621 link or a post number isn't a tag: e621 would find nothing for it
    const pasted = readPasted(tags);
    if (pasted?.kind === "post") return onPost(pasted.id);
    if (pasted) {
      // a search link's tags: past your tag limit they stay in the box, where the counter says so
      const t = normTags(pasted.tags);
      if (buildQuery({ ...DEFAULT_SEARCH, tags: t }, limit).tagCount > limit) return setTags(t);
      return onSubmit(t);
    }
    if (!over) onSubmit(normTags(tags));
  };
  const go = (
    <button type="submit" className="btn-gold" data-size="compact" disabled={over} data-testid="search-submit">
      Search
    </button>
  );
  const field = (
    <TagInput
      value={tags}
      onChange={setTags}
      creds={creds}
      label="Search tags"
      placeholder="Search tags"
      onSubmit={submit}
      testId="search-tags"
      autoFocus={!!onBack}
      icon={icon}
    />
  );
  return (
    <form
      className="search-form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {onBack ? (
        <div className="head-row">
          <button type="button" className="toolbar-circle" aria-label="Back" onClick={onBack}>
            <ChevronLeft aria-hidden />
          </button>
          <div className="grow">{field}</div>
          {tags.trim() && go}
        </div>
      ) : (
        field
      )}
      {used > COUNT_FROM && (
        <p className="search-count" data-over={over || undefined} aria-live="polite">
          {used} / {limit} tags{over && ": take some out to search"}
        </p>
      )}
      {!onBack && <div className="search-go">{go}</div>}
    </form>
  );
}
