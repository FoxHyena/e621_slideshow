/**
 * Two rankings against each other on your own favorites (docs/pred-mode/GOAL.md §2 G): one list woven from both, and who is ahead.
 * Pred mode against plain For You (`pred`, `today`), or against itself without what your looks taught (`looks`, `blind`).
 */

export type Team = "pred" | "today" | "looks" | "blind";
export type Sides = readonly [Team, Team];
export const FOR_YOU: Sides = ["pred", "today"];
export const LOOKS: Sides = ["looks", "blind"];

/**
 * Team-draft interleaving (Radlinski and others, 2008): in each round a coin says who picks first, then each side adds its best post not
 * in the list yet. Neither gets better places than the other, so favorites can be counted against each other. Posts left when one side
 * has run out are nobody's: they have no counterpart. `apart`: a post both would add next is nobody's either. Two orders that are nearly
 * the same are then judged only where they differ, instead of on the coin.
 */
export function teamDraft(
  a: readonly number[],
  b: readonly number[],
  coin: (round: number) => boolean,
  [first, second]: Sides = FOR_YOU,
  apart = false,
): { order: number[]; by: Map<number, Team> } {
  const by = new Map<number, Team>();
  const order: number[] = [];
  const used = new Set<number>();
  const sides = { a: { team: first, list: a, at: 0 }, b: { team: second, list: b, at: 0 } };
  type Side = (typeof sides)["a"];
  const next = (s: Side): number | null => {
    while (s.at < s.list.length && used.has(s.list[s.at])) s.at++;
    return s.list[s.at] ?? null;
  };
  const pick = (s: Side): number | null => {
    const id = next(s);
    if (id === null) return null;
    used.add(id);
    order.push(id);
    return id;
  };
  for (let round = 0; next(sides.a) !== null || next(sides.b) !== null; round++) {
    if (apart && next(sides.a) === next(sides.b)) {
      pick(sides.a);
      continue;
    }
    const turn = coin(round) ? [sides.a, sides.b] : [sides.b, sides.a];
    const got = turn.map(pick);
    if (got[0] !== null && got[1] !== null) turn.forEach((s, i) => by.set(got[i]!, s.team));
  }
  return { order, by };
}

export interface Tally {
  picks: number;
  favs: number;
}
/** `a`: the first side; `b`: the second. */
export type Ahead = "early" | "a" | "b" | "even";

/** Picks each side needs, and favorites both together, before anything is said. */
export const MIN_PICKS = 100;
export const MIN_FAVS = 12;
/** Picks each after which no clear difference means there isn't much of one. */
export const EVEN_AT = 1000;
/** How many times likelier the favorites must be under "one is ahead" than under "they're alike". */
const EVIDENCE = 20;

/**
 * Both sides had as many places, so if they were alike each favorite would be a coin's toss whose it was. The evidence against that is a
 * running one (a beta-binomial Bayes factor): it stays honest however often it is looked at, and a wrong "ahead" comes at most 1 time in
 * EVIDENCE, ever. `p`: the first side's share of the places seen, so one seen a little more isn't favored for it.
 */
export function evidence(a: number, b: number, p = 0.5): number {
  let log = -a * Math.log(p) - b * Math.log(1 - p) - Math.log(a + b + 1);
  // ÷ C(a + b, a)
  for (let i = 1; i <= Math.min(a, b); i++) log -= Math.log(a + b - i + 1) - Math.log(i);
  return Math.exp(log);
}

export function ahead(a: Tally, b: Tally): Ahead {
  if (Math.min(a.picks, b.picks) < MIN_PICKS || a.favs + b.favs < MIN_FAVS) return "early";
  if (evidence(a.favs, b.favs, a.picks / (a.picks + b.picks)) >= EVIDENCE) return a.favs * b.picks > b.favs * a.picks ? "a" : "b";
  return Math.min(a.picks, b.picks) >= EVEN_AT ? "even" : "early";
}

/** What was seen of each side's picks, and favorited: a post once, by whoever placed it when it was first seen. `looks`: oldest first. */
export function tally(looks: readonly { id: number; by?: string; did?: readonly string[] }[], [first, second]: Sides = FOR_YOU): [Tally, Tally] {
  const who = new Map<number, 0 | 1>();
  const favs = new Set<number>();
  for (const l of looks) {
    if ((l.by === first || l.by === second) && !who.has(l.id)) who.set(l.id, l.by === first ? 0 : 1);
    // (a favorite from before either placed it says nothing of them)
    if (who.has(l.id) && l.did?.includes("fav")) favs.add(l.id);
  }
  const out: [Tally, Tally] = [{ picks: 0, favs: 0 }, { picks: 0, favs: 0 }];
  for (const [id, t] of who) {
    out[t].picks++;
    if (favs.has(id)) out[t].favs++;
  }
  return out;
}
