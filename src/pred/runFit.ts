/** What the worker does. Apart from fits.ts, which makes the worker: a worker that imports its own maker hangs the production build (Turbopack, Next 16.4.6). */
import type { FavFeatures, Learned, Negatives } from "@/lib/recommend/model";
import type { Kept } from "@/lib/recommend/pred/memory";
import { cleanProfile, fitFavorites, fitLooks, type LooksFit } from "@/lib/recommend/pred/model";
import type { Profile } from "@/lib/recommend/profile";

export type Ask =
  | { what: "favs"; profile: Profile; favs: FavFeatures; neg: Negatives; yes?: Kept["yes"] }
  | { what: "looks"; kept: Pick<Kept, "looks" | "feats" | "no"> };
export type Got<A extends Ask> = A extends { what: "favs" } ? { profile: Profile; fit: Learned } : LooksFit;

export function runFit(ask: Ask): { profile: Profile; fit: Learned } | LooksFit {
  if (ask.what === "looks") return fitLooks(ask.kept);
  const profile = cleanProfile(ask.profile, ask.favs);
  return { profile, fit: fitFavorites(profile, ask.favs, ask.neg, ask.yes) };
}
