import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { favKey, type Learned } from "@/lib/recommend/model";
import type { Profile } from "@/lib/recommend/profile";
import type { TagCache } from "@/lib/recommend/sync";
import { pickedFor, reasonWeights, NO_OVERRIDES, SITE_HALF } from "@/lib/recommend/weights";

/**
 * For You's ranking inputs in two parts (rec.ts `inputsOf`, `staleOf`), and the reasons it names a post by
 * (`reasonsOf`, weights.ts `reasonWeights`). Owner, 2026-12-07: the Update ranking pill turned up without saying
 * why, and cards were marked with "male/male" and "male".
 */
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ remember: false }) } }) }));
vi.mock("@/shell/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/bigStorage", () => ({ bigStorage: { available: async () => false, get: async () => undefined, set: async () => true, del: async () => {} } }));
vi.mock("@/lib/e621/client", () => ({}));

const { inputsOf, lookingUp, reasonsOf, staleOf, staleWords } = await import("../rec");
type RecState = Parameters<typeof inputsOf>[0];

const profile = (favIds: number[], ib?: number[]): Profile => ({
  username: "pup",
  tags: {
    male: { n: 90, cat: "general" },
    "male/male": { n: 80, cat: "general" },
    otter: { n: 30, cat: "species" },
    mustelid: { n: 32, cat: "species" },
  },
  favIds,
  reported: favIds.length,
  syncedAt: 0,
  ...(ib ? { ib } : {}),
});

const SITE = 5_000_000;
const cache: TagCache = {
  counts: {
    male: { c: 3_000_000, at: 0 },
    "male/male": { c: 1_000_000, at: 0 },
    otter: { c: 15_000, at: 0 },
    mustelid: { c: 40_000, at: 0 },
  },
  site: { n: SITE, at: 0 },
  implied: { otter: { to: ["mustelid", "mammal"], at: 0 } },
};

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

describe("inputsOf and staleOf", () => {
  const base = state(profile([5, 4, 3]));
  const was = inputsOf(base, [6, 1]);

  it("reads the same inputs as not stale", () => {
    expect(staleOf(was, inputsOf(state(profile([5, 4, 3])), [6, 1]))).toBeNull();
  });

  it("names new favorites, with how many", () => {
    const s = staleOf(was, inputsOf(state(profile([7, 6, 5, 4, 3])), [6, 1]));
    expect(s).toEqual({ why: "favs", n: 2 });
    expect(staleWords(s as Exclude<typeof s, "quiet" | null>)).toBe("2 new favorites");
    expect(staleWords({ why: "favs", n: 1 })).toBe("1 new favorite");
    expect(staleWords({ why: "favs", n: -1 })).toBe("Favorites changed");
  });

  it("names Inkbunny favorites joining", () => {
    expect(staleOf(was, inputsOf(state(profile([5, 4, 3], [9])), [6, 1]))).toEqual({ why: "ib", n: 1 });
  });

  it("names pins, mutes and Tune's settings", () => {
    expect(staleOf(was, inputsOf(state(profile([5, 4, 3]), { overrides: { pinned: ["otter"], muted: [] } }), [6, 1]))).toEqual({ why: "pins" });
    expect(staleOf(was, inputsOf(state(profile([5, 4, 3]), { overrides: { pinned: [], muted: ["male"] } }), [6, 1]))).toEqual({ why: "mutes" });
    expect(staleOf(was, inputsOf(state(profile([5, 4, 3]), { overrides: { pinned: [], muted: [], noArtists: true } }), [6, 1]))).toEqual({ why: "tune" });
    expect(staleOf(was, inputsOf(base, [8, 1]))).toEqual({ why: "tune" });
  });

  it("keeps what only the model changed quiet: a fit arriving, implications looked up again", () => {
    const p = profile([5, 4, 3]);
    const fit: Learned = { favKey: favKey(p), negAt: 123, weights: [["otter", 1]] };
    expect(staleOf(was, inputsOf(state(p, { fit }), [6, 1]))).toBe("quiet");
    const more: TagCache = { ...cache, implied: { ...cache.implied, "male/male": { to: ["male"], at: 0 } } };
    expect(staleOf(was, inputsOf(state(p, { cache: more }), [6, 1]))).toBe("quiet");
  });

  it("offers a ranking made before new favorites' tags were looked up again once they are", () => {
    const p = profile([5, 4, 3]);
    p.tags.plushies = { n: 5, cat: "general" };
    const before = state(p);
    expect(lookingUp(before)).toBe(1);
    const after = state(p, { cache: { ...cache, counts: { ...cache.counts, plushies: { c: 900, at: 0 } } } });
    expect(lookingUp(after)).toBe(0);
    const s = staleOf(inputsOf(before, [6, 1]), inputsOf(after, [6, 1]));
    expect(s).toEqual({ why: "learned" });
    expect(staleWords({ why: "learned" })).toBe("Taste updated");
  });

  it("reads a ranking saved before the inputs had parts as quietly stale", () => {
    expect(staleOf(JSON.stringify([JSON.stringify([3, 5, NO_OVERRIDES, null]), 6]), was)).toBe("quiet");
  });
});

describe("reasonsOf", () => {
  const post = makePost({ tagList: ["male", "male/male", "otter", "mustelid", "mammal"] });
  const p = profile([5, 4, 3]);
  // the learned ranking weighs the everyday tags most: the favorites are compared with all of e621
  const fit: Learned = { favKey: favKey(p), negAt: 1, weights: [["male/male", 3], ["male", 2.5], ["otter", 1.2], ["mustelid", 1]] };

  it("names the specific tags that counted, not the everyday ones", () => {
    const { weights, implied } = reasonsOf(state(p, { fit }));
    expect(pickedFor(post, weights, 2, implied)).toEqual(["otter", "male/male"]);
  });

  it("doesn't name a broader tag beside the narrower one that implies it", () => {
    const { weights, implied } = reasonsOf(state(p, { fit }));
    expect(pickedFor(post, weights, 3, implied)).not.toContain("mustelid");
  });

  it("names a pin as it weighs, however broad", () => {
    const { weights, implied } = reasonsOf(state(p, { fit, overrides: { pinned: ["male"], muted: [] } }));
    expect(pickedFor(post, weights, 1, implied)).toEqual(["male"]);
  });

  it("uses tag match's own weights before a fit", () => {
    const { weights } = reasonsOf(state(p));
    expect(weights.has("otter")).toBe(true);
    expect(weights.get("male") ?? 0).toBeLessThan(weights.get("otter") ?? 0);
  });
});

describe("reasonWeights", () => {
  it("damps each learned weight by the tag's share of e621, as tag match does", () => {
    const w = reasonWeights(new Map([["a", 1], ["b", 1], ["c", -1]]), { a: SITE * SITE_HALF }, SITE);
    expect(w.get("a")).toBeCloseTo(0.5);
    expect(w.get("b")).toBeCloseTo(0.5); // unknown breadth: halved
    expect(w.has("c")).toBe(false);
  });
});
