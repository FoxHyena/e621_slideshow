/** What Pred mode mixes in from any time before For You's window: where it comes from (docs/pred-mode/LAB.md, Y). */
import { DEFAULT_DATE_FILTER } from "../../query/date";
import { buildQuery } from "../../query/build";
import type { SearchSettings } from "../../settings";
import type { Profile } from "../profile";
import { notTaste, type Overrides } from "../weights";

/** The artists searched, and the score a post of theirs needs: some of what they made is a sketch nobody looked at. */
export const OLD_ARTISTS = 30;
export const OLD_ARTIST_SCORE = 50;
/** Pages of each search; further ones, up to `OLD_DEEP`, while most of what it finds you know already. */
export const OLD_PAGES = 2;
export const OLD_DEEP = 6;
export const OLD_ENOUGH = 150;
/** An artist needs this many of your favorites. */
const ARTIST_MIN = 3;

/** The artists you favorite most; with Tune's "Filter artists" only the pinned ones, and never a muted one. */
export function topArtists(profile: Pick<Profile, "tags">, { pinned, muted, noArtists }: Overrides): string[] {
  const pin = new Set(pinned);
  return Object.entries(profile.tags)
    .filter(([t, s]) => s.cat === "artist" && !notTaste(t) && !muted.includes(t) && (pin.has(t) || (!noArtists && s.n >= ARTIST_MIN)))
    .sort((a, b) => Number(pin.has(b[0])) - Number(pin.has(a[0])) || b[1].n - a[1].n)
    .slice(0, OLD_ARTISTS)
    .map(([t]) => t);
}

/** The best with the tags For You searches, and good ones by the artists you favorite most, others for each `seed`. From more than a week ago: For You's own window. */
export function oldQueries(s: SearchSettings, tags: readonly string[], artists: readonly string[], tagLimit: number, now: number, seed: number): string[] {
  const date = { ...DEFAULT_DATE_FILTER, enabled: true, mode: "before" as const, date: new Date(now - 7 * 86_400_000).toISOString().slice(0, 10) };
  const ask = (of: readonly string[], how: Partial<SearchSettings>) => {
    const base: SearchSettings = { ...s, date, tags: "", ...how };
    const some = of.slice(0, Math.max(0, tagLimit - buildQuery(base, tagLimit).tagCount));
    return some.length ? [buildQuery({ ...base, tags: some.length === 1 ? some[0] : some.map((t) => `~${t}`).join(" ") }, tagLimit).query] : [];
  };
  return [...ask(tags, { order: "score" }), ...ask(artists, { order: "random", seed, minScore: Math.max(s.minScore ?? 0, OLD_ARTIST_SCORE) })];
}
