import { EyeOff } from "lucide-react";
import type { Post } from "@/lib/e621/types";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { toast } from "@/shell/toast";
import { ACTION_MS, act } from "@/shell/toastLook";
import { predStore } from "@/state/pred";
import { useStore } from "@/state/store";

/** Pred mode's "Not interested": the post leaves its lists, and Undo puts it back where it was. */
function notInterested(post: Post): void {
  const undo = predStore.get().pred?.notInterested(post);
  if (undo) toast("Hidden. Less like this", { icon: <EyeOff />, duration: ACTION_MS, action: act("Undo", undo) });
}

/** Its row, in a post's ⋯ and in Post info: only for a post of Pred mode's For You (docs/pred-mode/UX.md "In For You"). `close` shuts what it is in. */
export function NotInterested({ post, queue, close }: { post: Post; queue: SlideQueue | null | undefined; close: () => Promise<unknown> }) {
  const pred = useStore(predStore, (s) => s.pred);
  if (!pred || !queue?.dismiss) return null;
  return (
    <button type="button" className="well-row" onClick={() => void close().then(() => notInterested(post))} data-testid="not-interested">
      <EyeOff aria-hidden />
      <span className="row-text">
        <b>Not interested</b>
        <small>Hide this post, show less like it</small>
      </span>
    </button>
  );
}
