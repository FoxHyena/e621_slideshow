import { allTags, type Post } from "../../e621/types";

/**
 * Pred mode never learns from, recommends or counts a post tagged `young` unless it's rated safe
 * (docs/pred-mode/GOAL.md §3; agreed with the owner 2026-12-22). It is the feature's one content rule:
 * everything else follows the person's own blacklist, ratings and mutes.
 *
 * e621 puts a tag's implications on every post that has it, so `young` alone should do; the tags that imply
 * it (tag_implications.json, active, read 2026-12-22) are listed for a post tagged before its implication.
 */
export const YOUNG_TAGS: ReadonlySet<string> = new Set([
  "young", "adolescent", "adult_focus", "adult_on_young", "child", "dominant_young", "larger_young", "loli",
  "muscular_young", "neonate", "shota", "submissive_young", "toddler", "underage_pregnancy", "young_ambiguous",
  "young_anthro", "young_female", "young_feral", "young_human", "young_humanoid", "young_intersex", "young_male",
  "young_on_young", "young_penetrated", "young_penetrating", "young_pred", "young_prey", "young_raped",
  "young_raping", "young_taur",
]);

export function isExcluded(post: Pick<Post, "tags" | "rating">): boolean {
  return post.rating !== "s" && allTags(post).some((t) => YOUNG_TAGS.has(t));
}

/** The same rule over learn.ts `features` (tags plus `rating:x`), which is all the stored favorites keep. */
export function isExcludedFeatures(feats: readonly string[]): boolean {
  return !feats.includes("rating:s") && feats.some((t) => YOUNG_TAGS.has(t));
}
