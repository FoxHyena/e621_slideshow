/** Pred mode against plain For You on your own favorites (docs/pred-mode/GOAL.md §2 G): one list woven from both, and who is ahead. */

export type Team = "pred" | "today";

/**
 * Team-draft interleaving (Radlinski and others, 2008): in each round a coin says who picks first, then each side adds its best post not
 * in the list yet. Neither gets better places than the other, so favorites can be counted against each other.
 */
export function teamDraft(pred: readonly number[], today: readonly number[], coin: (round: number) => boolean): { order: number[]; by: Map<number, Team> } {
  const by = new Map<number, Team>();
  const order: number[] = [];
  const at = { pred: 0, today: 0 };
  const lists = { pred, today };
  const pick = (t: Team) => {
    const l = lists[t];
    while (at[t] < l.length && by.has(l[at[t]])) at[t]++;
    if (at[t] >= l.length) return;
    by.set(l[at[t]], t);
    order.push(l[at[t]]);
  };
  for (let round = 0; at.pred < pred.length || at.today < today.length; round++) {
    const first = coin(round);
    pick(first ? "pred" : "today");
    pick(first ? "today" : "pred");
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
/** (stricter than the usual 1.96: it is looked at again and again, and one of the looks would cross that by luck) */
const Z = 2.58;

export function ahead(pred: Tally, today: Tally): Ahead {
  const favs = pred.favs + today.favs;
  if (Math.min(pred.picks, today.picks) < MIN_PICKS || favs < MIN_FAVS) return "early";
  const p = favs / (pred.picks + today.picks);
  const z = (pred.favs / pred.picks - today.favs / today.picks) / Math.sqrt(p * (1 - p) * (1 / pred.picks + 1 / today.picks) || 1);
  if (Math.abs(z) >= Z) return z > 0 ? "pred" : "today";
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
