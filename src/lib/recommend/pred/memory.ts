/** What pred mode keeps about your looks, as one plain record, and how a tab's news is added to it. */
import { lengthOf, longLimits, type Look } from "./looks";

export const LOOKS_MAX = 5000;
export const LOOKS_DAYS = 180;
export const SEEN_MAX = 20_000;
export const NO_MAX = 1000;
const DAY = 24 * 3600_000;

/** When a post was last seen, how many times, and its longest look over what counts as long (1 and up: a long one). */
export type SeenRow = [at: number, times: number, best: number];
/** A "Not interested": when, and the post's features to learn from. */
export interface No {
  at: number;
  feats: string[];
}
export interface Kept {
  v: 1;
  /** a random id, new when the log starts afresh and on Clear: news from another one is dropped */
  epoch: string;
  /** the first look, for "Since December 22" */
  since: number | null;
  looks: Look[];
  /** features of the posts looked at (looks name ids only), for the fit */
  feats: Record<string, string[]>;
  seen: Record<string, SeenRow>;
  no: Record<string, No>;
}
/** What came since `Kept` was last put together: a tab's own, and (summed) the small record tabs add theirs to. */
export interface News {
  epoch: string;
  looks: Look[];
  feats: Record<string, string[]>;
  /** ids said no to; null takes it back */
  no: Record<string, No | null>;
}

export const emptyKept = (epoch = ""): Kept => ({ v: 1, epoch, since: null, looks: [], feats: {}, seen: {}, no: {} });
export const emptyNews = (epoch: string): News => ({ epoch, looks: [], feats: {}, no: {} });
export const hasNews = (n: News) => n.looks.length > 0 || Object.keys(n.no).length > 0;

/** A stored record, or an empty one when it's missing or not of this shape. */
export function readKept(x: unknown): Kept {
  const k = x as Partial<Kept> | null | undefined;
  const obj = (o: unknown): o is object => !!o && typeof o === "object" && !Array.isArray(o);
  if (!obj(k) || k.v !== 1 || !Array.isArray(k.looks) || !obj(k.seen) || !obj(k.no) || !obj(k.feats)) return emptyKept();
  return { v: 1, epoch: typeof k.epoch === "string" ? k.epoch : "", since: typeof k.since === "number" ? k.since : null, looks: k.looks, feats: k.feats, seen: k.seen, no: k.no };
}

/** The stored news, or null when there is none of this shape (never started, or purged). */
export function readNews(x: unknown): News | null {
  const n = x as Partial<News> | null | undefined;
  return n && typeof n === "object" && typeof n.epoch === "string" && Array.isArray(n.looks) && !!n.feats && !!n.no ? (n as News) : null;
}

/** Two lots of news as one, `b` the later. */
export const joinNews = (a: News, b: News): News => ({ epoch: a.epoch, looks: [...a.looks, ...b.looks], feats: { ...a.feats, ...b.feats }, no: { ...a.no, ...b.no } });

const newest = <T>(rows: Record<string, T>, at: (t: T) => number, max: number): Record<string, T> => {
  const all = Object.entries(rows);
  if (all.length <= max) return rows;
  return Object.fromEntries(all.sort((a, b) => at(b[1]) - at(a[1])).slice(0, max));
};

/** `kept` with a tab's news added, inside the limits. News from before a Clear changes nothing. */
export function addNews(kept: Kept, news: News, now: number): Kept {
  if (news.epoch !== kept.epoch) return kept;
  const from = now - LOOKS_DAYS * DAY;
  // a look told so far, and then again when it went on, is one: the later telling
  const keyOf = (l: Look) => `${l.id}:${l.at}:${l.s}`;
  const told = new Map(news.looks.map((l) => [keyOf(l), l]));
  const again = new Set<string>();
  const old = kept.looks.filter((l) => {
    if (l.at < from) return false;
    const k = keyOf(l);
    if (told.has(k)) again.add(k);
    return !told.has(k);
  });
  const fresh = [...told.values()].filter((l) => l.at >= from);
  const looks = [...old, ...fresh].sort((a, b) => a.at - b.at).slice(-LOOKS_MAX);
  const limit = longLimits(looks);
  const seen = { ...kept.seen };
  for (const [k, l] of told) {
    const old = seen[l.id];
    const share = Math.round(((lengthOf(l) ?? 0) / limit(l)) * 100) / 100;
    seen[l.id] = [Math.max(l.at, old?.[0] ?? 0), (old?.[1] ?? 0) + (again.has(k) ? 0 : 1), Math.max(share, old?.[2] ?? 0)];
  }
  const no = { ...kept.no };
  for (const [id, n] of Object.entries(news.no)) {
    if (n) no[id] = n;
    else delete no[id];
  }
  const used = new Set(looks.map((l) => String(l.id)));
  const feats = Object.fromEntries(Object.entries({ ...kept.feats, ...news.feats }).filter(([id]) => used.has(id)));
  return {
    ...kept,
    since: kept.since ?? news.looks[0]?.at ?? null,
    looks,
    feats,
    seen: newest(seen, (s) => s[0], SEEN_MAX),
    no: newest(no, (n) => n.at, NO_MAX),
  };
}

/** One short glimpse: the post may come back once. */
export const GLIMPSE = 0.15;
/** Whether pred mode leaves this post out: said no to, or seen, unless all it had was one glimpse. */
export function isDone(kept: Kept, id: number): boolean {
  if (kept.no[id]) return true;
  const s = kept.seen[id];
  return !!s && !(s[1] === 1 && s[2] > 0 && s[2] < GLIMPSE);
}
