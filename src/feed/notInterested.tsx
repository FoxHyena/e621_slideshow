import { EyeOff } from "lucide-react";
import type { Post } from "@/lib/e621/types";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { toast } from "@/shell/toast";
import { ACTION_MS, act } from "@/shell/toastLook";
import { predStore } from "@/state/pred";

/** Pred mode's "Not interested": the post leaves the list, and Undo puts it back where it was. */
export function notInterested(post: Post, queue: SlideQueue): void {
  const undo = predStore.get().pred?.notInterested(post, queue);
  if (undo) toast("Hidden. Less like this", { icon: <EyeOff />, duration: ACTION_MS, action: act("Undo", undo) });
}
