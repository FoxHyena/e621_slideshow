/** Pred mode against plain For You on your own favorites (docs/pred-mode/GOAL.md §2 G): one list woven from both, and who is ahead. */

export type Team = "pred" | "today";

/**
 * Team-draft interleaving (Radlinski and others, 2008): in each round a coin says who picks first, then each side adds its best post not
 * in the list yet. Neither gets better places than the other, so favorites can be counted against each other. Posts left when one side
 * has run out are nobody's: they have no counterpart.
 */
export function teamDraft(pred: readonly number[], today: readonly number[], coin: (round: number) => boolean): { order: number[]; by: Map<number, Team> } {
  const by = new Map<number, Team>();
  const order: number[] = [];
  const used = new Set<number>();
  const at = { pred: 0, today: 0 };
  const lists = { pred, today };
  const pick = (t: Team): number | null => {
    const l = lists[t];
    while (at[t] < l.length && used.has(l[at[t]])) at[t]++;
    if (at[t] >= l.length) return null;
    used.add(l[at[t]]);
    order.push(l[at[t]]);
    return l[at[t]];
  };
  for (let round = 0; at.pred < pred.length || at.today < today.length; round++) {
    const teams: Team[] = coin(round) ? ["pred", "today"] : ["today", "pred"];
    const got = teams.map(pick);
    if (got[0] !== null && got[1] !== null) teams.forEach((t, i) => by.set(got[i]!, t));
  }
  return { order, by };
}

export interface Tally {
  picks: number;
  favs: number;
}
export type Ahead = "early" | "pred" | "today" | "even";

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

export function ahead(pred: Tally, today: Tally): Ahead {
  if (Math.min(pred.picks, today.picks) < MIN_PICKS || pred.favs + today.favs < MIN_FAVS) return "early";
  if (evidence(pred.favs, today.favs, pred.picks / (pred.picks + today.picks)) >= EVIDENCE) return pred.favs * today.picks > today.favs * pred.picks ? "pred" : "today";
  return Math.min(pred.picks, today.picks) >= EVEN_AT ? "even" : "early";
}

/** What was seen of each side's picks, and favorited: a post once, by whoever placed it when it was first seen. */
export function tally(looks: readonly { id: number; by?: string; did?: readonly string[] }[]): Record<Team, Tally> {
  const who = new Map<number, Team>();
  const favs = new Set<number>();
  for (const l of looks) {
    if ((l.by === "pred" || l.by === "today") && !who.has(l.id)) who.set(l.id, l.by);
    if (l.did?.includes("fav")) favs.add(l.id);
  }
  const out = { pred: { picks: 0, favs: 0 }, today: { picks: 0, favs: 0 } };
  for (const [id, t] of who) {
    out[t].picks++;
    if (favs.has(id)) out[t].favs++;
  }
  return out;
}
