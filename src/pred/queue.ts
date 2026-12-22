/** Pred mode's For You: today's search and filters, less what you've seen or said no to (docs/pred-mode/ENGINEERING.md "Ranking"). */
import type { Post } from "@/lib/e621/types";
import { e6Number, type PostId } from "@/lib/ib/ids";
import { Hidden } from "@/lib/recommend/pred/hidden";
import { isDone, type Kept } from "@/lib/recommend/pred/memory";
import { isExcluded } from "@/lib/recommend/pred/young";
import { IdListQueue } from "@/lib/recommend/restore";
import { RecommendedQueue } from "@/lib/recommend/stream";

export type QueueArgs = ConstructorParameters<typeof RecommendedQueue>;

export class PredQueue extends RecommendedQueue {
  private hidden = new Hidden<PredQueue["ranked"][number]>((r) => r.post.id);

  constructor(
    /** what was kept when this ranking began: posts seen while you read it stay in it */
    private kept: Kept,
    ...args: QueueArgs
  ) {
    super(...args);
  }

  // (not the filter's `skip`: that counts as snoozed, and a snooze changing would drop the whole ranking)
  protected override add(batch: Post[]) {
    super.add(batch.filter((p) => !isExcluded(p) && !isDone(this.kept, e6Number(p.id))));
  }

  dismiss(id: PostId) {
    this.ranked = this.hidden.take(this.ranked, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.ranked = this.hidden.back(this.ranked, id);
    this.changed();
  }
}

/** A Pred ranking played back from its ids after a reload: in its order, without what was said no to since. */
export class PredListQueue extends IdListQueue {
  private hidden = new Hidden<Post>((p) => p.id);

  constructor(kept: Kept, ids: readonly number[], ...rest: ConstructorParameters<typeof IdListQueue> extends [unknown, ...infer R] ? R : never) {
    super(
      ids.filter((id) => !kept.no[id]),
      ...rest,
    );
  }

  dismiss(id: PostId) {
    this.posts = this.hidden.take(this.posts, id);
    this.changed();
  }

  undismiss(id: PostId) {
    this.posts = this.hidden.back(this.posts, id);
    this.changed();
  }
}
