import { useEffect, useRef } from "react";
import type { SlideQueue } from "@/lib/slideshow/queue";

/** Times a feed is asked again in a row after a load that brought nothing (then it waits for the reader to move). */
export const ASK_AGAIN_MAX = 3;

/**
 * A load that stopped while the end is still in reach asks again (P7, DECISIONS 2026-12-07). The screen's own ask runs when
 * its inputs change (the feed, the posts, the scroll), so a load that ended with nothing new and no error (cancelled because
 * nobody held the feed for a moment, #88; a chip tapped away and back) left the same screen on skeletons for good: nothing
 * it watches moved. This watches `loading` fall: then, if the feed is neither over nor failed and the end is in reach, it asks
 * again, at most `ASK_AGAIN_MAX` times for the same count of posts (a queue that keeps ending with nothing never loops).
 */
export function useAskAgain(q: SlideQueue, inReach: boolean) {
  const last = useRef<{ q: SlideQueue; loading: boolean; n: number; tries: number } | null>(null);
  const n = q.posts.length;
  const { loading, exhausted, error } = q;
  useEffect(() => {
    const was = last.current;
    const same = was !== null && was.q === q;
    const fell = same && was.loading && !loading;
    const tries = same && was.n === n ? was.tries : 0;
    last.current = { q, loading, n, tries };
    if (!fell || exhausted || error !== null || !inReach || tries >= ASK_AGAIN_MAX) return;
    last.current.tries = tries + 1;
    void q.ensure(n - 1);
  }, [q, loading, n, exhausted, error, inReach]);
}
