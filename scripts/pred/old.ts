// Where older posts worth showing come from (LAB.md Y): searches of what is over 30 days old, for one account.
//   node scripts/pred/run.mjs old collect [n]    reads them, at the lab's pace
//   node scripts/pred/run.mjs old one <n>        a line of JSON per source: how much of what it shows first is a favorite
//   … --strict                                   of the artists' posts only those by ones the teaching half would have picked, and each find counts once
//   … --new                                      only what was picked (artists and best), for the people it wasn't picked on; one look, written down
// Half of the favorites teach, the other half are looked for, and the other way round: everyone's favorites are all looked for once.
import { readFileSync } from "node:fs";
import type { Post } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import { features, learnedScore, learnWeights } from "../../src/lib/recommend/learn";
import { isUpload, TELLING } from "../../src/lib/recommend/model";
import { BLEND, blendParts, POPULAR } from "../../src/lib/recommend/pred/blend";
import { mix } from "../../src/lib/recommend/pred/mix";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { topArtists } from "../../src/lib/recommend/pred/old";
import { NO_OVERRIDES, notTaste } from "../../src/lib/recommend/weights";
import { candidates, NEG_POPULAR, NEG_RANDOM, prepare, type Account, type Pool } from "./data";
import { net, searchPosts } from "./net";

const OLD = "date:<30_days_ago";
const or = (tags: string[]) => (tags.length === 1 ? tags[0] : tags.map((t) => `~${t}`).join(" "));
/** Each source's search and pages of 320. */
export function sources(pool: Pool): Record<string, { query: string; pages: number }> {
  const site = pool.tags;
  const artists = topArtists(pool.profile, NO_OVERRIDES);
  return {
    best: { query: `${or(site)} ${OLD} order:score`, pages: 2 },
    random100: { query: `${or(site)} ${OLD} score:>=100 order:random`, pages: 3 },
    random300: { query: `${or(site)} ${OLD} score:>=300 order:random`, pages: 2 },
    artists: { query: `${or(artists)} ${OLD} score:>=50 order:random`, pages: 2 },
    popular: { query: `${OLD} score:>=300 order:random`, pages: 2 },
  };
}

const { accounts, at } = JSON.parse(readFileSync("docs/pred-mode/private/accounts.json", "utf8")) as { accounts: Account[]; at: number };
const read = async (query: string, pages: number) => {
  const out = new Map<number, Post>();
  for (let p = 1; p <= pages; p++) {
    const batch = await searchPosts(query, p, 320);
    for (const x of batch) if (!isExcluded(x)) out.set(e6Number(x.id), x);
    if (batch.length < 320) break;
  }
  return [...out.values()];
};
const which = Number(process.argv.at(-1));
const fresh = process.argv.includes("--new");
const strict = process.argv.includes("--strict");
const asked = (pool: Pool) => Object.entries(sources(pool)).filter(([k]) => !fresh || k === "artists" || k === "best");
if (process.argv.includes("collect")) {
  for (const a of accounts.filter((x) => (which ? x.n === which : fresh ? x.set !== "tune" && x.set !== "named" : x.set === "tune"))) {
    const pool = await candidates(await prepare(a, at), 30);
    for (const [, s] of asked(pool)) await read(s.query, s.pages);
    console.log(`account ${a.n}: ${net.sent} asked so far`);
  }
} else {
  const a = accounts.find((x) => x.n === which)!;
  const x = await prepare(a, at);
  const pool = await candidates(x, 30);
  const id = (p: Post) => e6Number(p.id);
  const negs = [...(await read(NEG_RANDOM, 5)), ...(await read(NEG_POPULAR, 5))];
  const found: Record<string, Post[]> = { new: pool.ranked.map((r) => r.post) };
  if (a.set !== "tune" && !fresh) throw new Error("Not a tuning account: --new");
  for (const [k, s] of asked(pool)) found[k] = await read(s.query, s.pages);
  const favs = new Set(x.favs.map(id));
  const join = (...of: string[]) => [...new Map(of.flatMap((k) => found[k]).map((p) => [id(p), p])).values()];
  if (!fresh) Object.assign(found, { "artists+random100": join("artists", "random100"), "artists+random300": join("artists", "random300") });
  found["artists+best"] = join("artists", "best");
  const week = await candidates(x, 7);
  found.week = week.ranked.map((r) => r.post);
  for (const half of [0, 1]) {
    // (the window's own favorites never teach: they are what `new` is asked for)
    const teach = pool.train.filter((_, i) => i % 2 === half);
    const mine = new Set(teach.map(id));
    const w = new Map([...learnWeights(teach.map(features), negs.filter((p) => !mine.has(id(p))).map(features), TELLING)].filter(([t]) => !isUpload(t) && !notTaste(t)));
    const sums = new Map<string, number[]>();
    // (the search itself was made from all of the favorites, the looked-for half too: with --strict, only what this half alone would have asked for)
    const drew = new Map<string, number>();
    for (const p of teach) for (const t of p.tags.artist ?? []) drew.set(t, (drew.get(t) ?? 0) + 1);
    const half30 = new Set(topArtists({ tags: Object.fromEntries([...drew].map(([t, n]) => [t, { n, cat: "artist" }])) } as unknown as Pool["profile"], NO_OVERRIDES));
    const byArtists = new Set(strict ? found.artists.filter((p) => !p.tags.artist?.some((t) => half30.has(t))).map(id) : []);
    const alsoBest = new Set(found.best.map(id));
    for (const [k, posts] of Object.entries(found)) {
      const list = posts.filter((p) => !mine.has(id(p)) && (k === "best" || !byArtists.has(id(p)) || (k !== "artists" && alsoBest.has(id(p)))));
      const parts = blendParts(list, (p) => learnedScore(p, w), new Map(), { ...BLEND, quality: k === "week" ? POPULAR.week : POPULAR.older });
      const order = mix(list.map((p, i) => ({ p, v: parts[i].value })).sort((m, n) => n.v - m.v).map((m) => m.p)).posts;
      // half of the older favorites were taken out as teachers: each one found stands for two
      const each = strict || k === "new" || k === "week" ? 1 : 2;
      const rate = (from: number, to: number) => {
        const h = order.slice(from, to).filter((p) => favs.has(id(p))).length;
        return (each * h) / (Math.min(to, order.length) - from + (each - 1) * h || 1);
      };
      // how many favorites the first k hold, k up to 200, for the shares below
      const upTo = Array.from({ length: 201 }, (_, i) => (i ? rate(0, i) * i : 0));
      sums.set(k, upTo);
      console.log(JSON.stringify({ n: a.n, half, source: k, found: list.length, r20: rate(0, 20), r50: rate(20, 50), r100: rate(50, 100), r200: rate(100, 200), all: rate(0, order.length) }));
    }
    for (const [k, old] of sums)
      for (const base of k === "new" || k === "week" ? [] : ["new", "week"])
        for (const share of [0, 0.1, 0.2, 0.3, 0.4, 0.5]) {
          const at = (n: number) => sums.get(base)![n - Math.floor(n * share)] + old[Math.floor(n * share)];
          console.log(JSON.stringify({ n: a.n, half, mix: k, base, share, hidden: base === "week" ? week.hidden.size : pool.hidden.size, m20: at(20), m50: at(50), m100: at(100), m200: at(200) }));
        }
  }
}
