import { EyeOff } from "lucide-react";
import type { Post } from "@/lib/e621/types";
import { toast } from "@/shell/toast";
import { ACTION_MS, act } from "@/shell/toastLook";
import { predStore } from "@/state/pred";

/** Pred mode's "Not interested": the post leaves its lists, and Undo puts it back where it was. */
export function notInterested(post: Post): void {
  const undo = predStore.get().pred?.notInterested(post);
  if (undo) toast("Hidden. Less like this", { icon: <EyeOff />, duration: ACTION_MS, action: act("Undo", undo) });
}
