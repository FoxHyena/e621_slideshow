import { describe, expect, it } from "vitest";
import { isExcluded, isExcludedFeatures, YOUNG_TAGS } from "./young";
import { features } from "../learn";
import type { Post } from "../../e621/types";

const post = (rating: Post["rating"], ...general: string[]) => ({ rating, tags: { general } });

describe("pred mode's one content rule", () => {
  it("leaves out every tag in the family unless the post is rated safe", () => {
    for (const t of YOUNG_TAGS) {
      expect(isExcluded(post("e", "wolf", t)), t).toBe(true);
      expect(isExcluded(post("q", "wolf", t)), t).toBe(true);
      expect(isExcluded(post("s", "wolf", t)), t).toBe(false);
    }
  });
  it("adds no other content rule", () => {
    for (const t of ["gore", "feral", "watersports", "vore", "scat", "young_adult"]) expect(isExcluded(post("e", t)), t).toBe(false);
  });
  it("finds the tag in any category, and says the same of stored features", () => {
    const p = { rating: "e" as const, tags: { species: ["wolf"], lore: ["young"] } };
    expect(isExcluded(p)).toBe(true);
    expect(isExcludedFeatures(features(p))).toBe(true);
    expect(isExcludedFeatures(features({ ...p, rating: "s" }))).toBe(false);
    expect(isExcludedFeatures(features(post("e", "wolf")))).toBe(false);
  });
});
