import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { favKey, type Learned } from "@/lib/recommend/model";
import type { Profile, Seed } from "@/lib/recommend/profile";
import { withSeeds } from "@/lib/recommend/seeds";
import type { TagCache } from "@/lib/recommend/sync";
import { learnedScore } from "@/lib/recommend/learn";
import { pickedFor, NO_OVERRIDES } from "@/lib/recommend/weights";

/**
 * Review of adda3d0 (For You: Update ranking says why; marks name specific tags). Each test here
 * fails on adda3d0 and shows a user-visible fault.
 */
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ remember: false }) } }) }));
vi.mock("@/shell/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/bigStorage", () => ({ bigStorage: { available: async () => false, get: async () => undefined, set: async () => true, del: async () => {} } }));
vi.mock("@/lib/e621/client", () => ({}));

const { inputsOf, reasonsOf, staleOf, staleWords } = await import("../rec");
type RecState = Parameters<typeof inputsOf>[0];
type Why = Exclude<ReturnType<typeof staleOf>, "quiet" | null>;

const SITE = 5_000_000;
const cache: TagCache = {
  counts: {
    pawpads: { c: 20_000, at: 0 },
    plushies: { c: 20_000, at: 0 },
    otter: { c: 15_000, at: 0 },
    mustelid: { c: 40_000, at: 0 },
    fox: { c: 15_000, at: 0 },
    cozy: { c: 15_000, at: 0 },
  },
  site: { n: SITE, at: 0 },
  implied: { otter: { to: ["mustelid", "mammal"], at: 0 } },
};

const e621Profile = (favIds: number[]): Profile => ({
  username: "pup",
  tags: { pawpads: { n: favIds.length, cat: "general" } },
  favIds,
  reported: favIds.length,
  syncedAt: 0,
});

const state = (p: Profile | null, extra: Partial<RecState> = {}): RecState => ({
  name: "pup",
  profile: p,
  cache,
  fit: null,
  overrides: NO_OVERRIDES,
  syncing: false,
  step: null,
  error: null,
  loaded: true,
  ...extra,
});

const seed = (id: number) => ({ id, tags: { general: ["plushies"] } }) as unknown as Seed;

describe("review: Update ranking's words for Inkbunny favorites", () => {
  // The profile For You ranks is always withSeeds(e621's, seeds) (rec.ts sync and setSeeds): the
  // seeds are appended to favIds, so `favs` changes before `ibKey` is ever compared.
  const e6 = e621Profile([5, 4, 3]);
  const was = inputsOf(state(withSeeds(e6, [seed(901)])), [15, 1]);

  it("a new Inkbunny favorite is named as one, not as an e621 favorite", () => {
    const now = inputsOf(state(withSeeds(e6, [seed(901), seed(902)])), [15, 1]);
    const s = staleOf(was, now) as Why;
    expect(staleWords(s)).toBe("1 new Inkbunny favorite");
  });

  it("Inkbunny favorites leaving (signed out of Inkbunny) are named as Inkbunny's", () => {
    const now = inputsOf(state(e6), [15, 1]);
    const s = staleOf(was, now) as Why;
    expect(staleWords(s)).toBe("Inkbunny favorites changed");
  });
});

describe("review: favorites both added and removed", () => {
  it("two new favorites with one unfavorited isn't '1 new favorite'", () => {
    const was = inputsOf(state(e621Profile([5, 4, 3])), [15, 1]);
    // 7 and 6 favorited, 3 unfavorited
    const now = inputsOf(state(e621Profile([7, 6, 5, 4])), [15, 1]);
    const s = staleOf(was, now) as Why;
    expect(staleWords(s)).not.toBe("1 new favorite");
  });
});

describe("review: a ranking restored in the old (one string) format", () => {
  it("a pin made after it still offers Update ranking (the pin toast says to tap it)", () => {
    const p = e621Profile([5, 4, 3]);
    const old = JSON.stringify([JSON.stringify([3, 5, NO_OVERRIDES, null]), 15]);
    const now = inputsOf(state(p, { overrides: { pinned: ["otter"], muted: [] } }), [15, 1]);
    // ForYou.tsx: stale needs changed !== "quiet"
    expect(staleOf(old, now)).not.toBe("quiet");
  });
});

describe("review: the implied filter on learned marks", () => {
  // otter implies mustelid. The learned ranking counts every tag in full (learn.ts learnedScore).
  const p: Profile = {
    ...e621Profile([5, 4, 3]),
    tags: { otter: { n: 3, cat: "species" }, mustelid: { n: 3, cat: "species" }, fox: { n: 3, cat: "species" }, cozy: { n: 3, cat: "general" } },
  };
  const fit: Learned = { favKey: favKey(p), negAt: 1, weights: [["mustelid", 3], ["fox", 1], ["cozy", 1], ["otter", 0.01]] };
  const post = makePost({ tagList: ["otter", "mustelid", "fox", "cozy"] });

  it("doesn't hide the broader tag that counted most when its narrower tag isn't marked", () => {
    const s = state(p, { fit });
    // mustelid is 3 of this post's learned score (+ rating feature 0); otter is 0.01 of it
    expect(learnedScore(post, new Map(fit.weights))).toBeCloseTo(5.01);
    const { weights, implied } = reasonsOf(s);
    const marked = pickedFor(post, weights, 2, implied);
    // commit message: "skip a broader tag implied by a narrower *marked* one"
    expect(marked.includes("otter") || marked.includes("mustelid")).toBe(true);
  });
});
