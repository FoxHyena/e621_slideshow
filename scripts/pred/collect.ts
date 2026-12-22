// Pred mode's lab, step 1: read what scoring needs from e621, into .lab-cache/ (gitignored).
//   node scripts/pred/run.mjs collect [--fresh|--fresh2]
//   BACKTEST_USERS=a,b node scripts/pred/run.mjs collect --named    these people, and others with their taste; reads only them
// Safe to stop and start again: every answer is kept. Accounts are numbers in everything it prints.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { e6Number } from "../../src/lib/ib/ids";
import { pickSeeds, pickTwins, type Favoriter } from "../../src/lib/recommend/pred/twins";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { DAY, NEG_POPULAR, NEG_RANDOM, NEG_RANDOM_PAGES, candidates, prepare, seedsBefore, windowsOf, type Account } from "./data";
import { CACHE, favoriters, findUser, getFavorites, net, searchPosts } from "./net";

const PRIVATE = "docs/pred-mode/private";
mkdirSync(PRIVATE, { recursive: true });
const FILE = join(PRIVATE, "accounts.json");
const WANT = 24;
const TUNE = 14;
const FRESH = 10;
/** for each person named */
const SIMILAR = 7;
const log = (m: string) => process.stderr.write(`${new Date().toTimeString().slice(0, 8)} ${m} (${net.sent} sent)\n`);

const shuffle = <T>(xs: T[]): T[] => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
};

/** People who favorited last week's lesser-known posts, with 500 to 10,000 favorites: active, and not only fans of what's popular. */
async function people(seed: number): Promise<number[]> {
  const pool = new Map<number, number>();
  for (let page = 1; page <= 2; page++) {
    const posts = await searchPosts(`date:7_days_ago..2_days_ago favcount:20..100 order:random randseed:${seed}`, page, 40);
    for (const p of posts.slice(0, 12)) for (const f of await favoriters(e6Number(p.id))) pool.set(f.id, f.favorites);
  }
  const able = shuffle([...pool].filter(([, n]) => n >= 500 && n <= 10_000).map(([id]) => id));
  log(`${pool.size} people seen, ${able.length} with 500 to 10,000 favorites`);
  return able;
}

/** The first `want` of them with ten uploads of the last `days` among their newest favorites, none of them in `not`. */
async function active(from: number[], at: number, want: number, not: ReadonlySet<number>, days = 7): Promise<number[]> {
  const out: number[] = [];
  for (const id of from) {
    if (out.length >= want) break;
    if (not.has(id)) continue;
    const first = await getFavorites(id, 1).catch(() => []);
    if (first.filter((p) => !isExcluded(p) && Date.parse(p.created_at) >= at - days * DAY).length >= 10) out.push(id);
  }
  return out;
}

async function chooseAccounts(): Promise<{ at: number; accounts: Account[] }> {
  if (existsSync(FILE)) return JSON.parse(readFileSync(FILE, "utf8"));
  if (existsSync(".env.backtest")) process.loadEnvFile(".env.backtest");
  const at = Date.now();
  const ids: number[] = [];
  for (const name of (process.env.BACKTEST_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const id = await findUser(name);
    if (id) ids.push(id);
    else log("one name in BACKTEST_USERS wasn't found");
  }
  const invited = ids.length;
  ids.push(...(await active(await people(21), at, WANT - ids.length, new Set(ids))));
  // the owner (first in BACKTEST_USERS) is always tuned on; the rest are split by chance
  const owner = invited ? ids.slice(0, 1) : [];
  const rest = shuffle(ids.slice(owner.length));
  const accounts = [...owner, ...rest].map((id, i): Account => ({ n: i + 1, id, set: i < TUNE ? "tune" : "held" }));
  const out = { at, accounts };
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  return out;
}

/** `--fresh`, `--fresh2`: ten more people each, found the same way among other posts, for what was changed since the last were looked at. */
async function chooseFresh(kept: { at: number; accounts: Account[] }, set: "fresh" | "fresh2"): Promise<{ at: number; accounts: Account[] }> {
  if (kept.accounts.some((a) => a.set === set)) return kept;
  const known = new Set(kept.accounts.map((a) => a.id));
  const ids = await active(await people(set === "fresh" ? 22 : 23), kept.at, FRESH, known);
  const out = { ...kept, accounts: [...kept.accounts, ...ids.map((id, i): Account => ({ n: kept.accounts.length + i + 1, id, set }))] };
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  return out;
}

/**
 * `--named`: the people in BACKTEST_USERS, who said yes, and SIMILAR more each with their taste: found as twins are, by who favorited the same
 * lesser-known posts, with ten favorites from the last month (ten from the last week, as the rest have, left one of 83). Nothing is ever tuned on either. Someone in the lab already keeps their number.
 */
async function chooseNamed(kept: { at: number; accounts: Account[] }): Promise<{ at: number; accounts: Account[] }> {
  if (existsSync(".env.backtest")) process.loadEnvFile(".env.backtest");
  const accounts = [...kept.accounts];
  const add = (id: number, set: Account["set"]) => accounts.push({ n: accounts.length + 1, id, set });
  for (const name of (process.env.BACKTEST_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const id = await findUser(name);
    if (!id) log("one name in BACKTEST_USERS wasn't found");
    else if (accounts.some((a) => a.id === id)) log(`one of them is account ${accounts.find((a) => a.id === id)!.n} already`);
    else add(id, "named");
  }
  const want = SIMILAR * accounts.filter((a) => a.set === "named").length - accounts.filter((a) => a.set === "similar").length;
  if (want > 0) {
    const like = new Map<number, number>();
    for (const a of accounts.filter((x) => x.set === "named")) {
      const x = await prepare(a, kept.at);
      const by: { favCount: number; by: Favoriter[] }[] = [];
      for (const s of pickSeeds(x.favs.filter((p) => Date.parse(p.created_at) < kept.at - 30 * DAY))) by.push({ favCount: s.stats.fav_count, by: await favoriters(e6Number(s.id)) });
      const size = new Map(by.flatMap((s) => s.by.map((f) => [f.id, f.favorites] as const)));
      for (const t of pickTwins(by, a.id, 200)) if (size.get(t.id)! >= 500 && size.get(t.id)! <= 10_000) like.set(t.id, Math.max(like.get(t.id) ?? 0, t.sim));
    }
    const near = [...like].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    log(`${near.length} people with their taste and 500 to 10,000 favorites`);
    for (const id of await active(near, kept.at, want, new Set(accounts.map((a) => a.id)), 30)) add(id, "similar");
  }
  const out = { ...kept, accounts };
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  return out;
}

const named = process.argv.includes("--named");
const fresh2 = process.argv.includes("--fresh2");
const chosen = await chooseAccounts();
const { at, accounts: everyone } = named ? await chooseNamed(chosen) : fresh2 ? await chooseFresh(chosen, "fresh2") : process.argv.includes("--fresh") ? await chooseFresh(chosen, "fresh") : chosen;
const accounts = named ? [...everyone.filter((a) => a.set === "named"), ...everyone.filter((a) => a.set === "similar")] : fresh2 ? everyone.filter((a) => a.set === "fresh2") : everyone;
if (named) log(`${accounts.filter((a) => a.set === "named").length} named, ${accounts.filter((a) => a.set === "similar").length} with their taste`);
else log(`${accounts.length} accounts: ${accounts.filter((a) => a.set === "tune").length} to tune on, ${accounts.filter((a) => a.set === "held").length} held out, ${accounts.filter((a) => a.set === "fresh").length} fresh`);

for (let p = 1; p <= NEG_RANDOM_PAGES; p++) await searchPosts(NEG_RANDOM, p, 320);
for (let p = 1; p <= 5; p++) await searchPosts(NEG_POPULAR, p, 320);
log("comparison posts read");

/** who is wholly in, kept account by account so a stop loses none: only they can be scored where a look counts */
const DONE = join(CACHE, "collected");
const isIn = (n: number, yes: boolean) => {
  const had = existsSync(DONE) ? (JSON.parse(readFileSync(DONE, "utf8")) as number[]) : [];
  writeFileSync(DONE, JSON.stringify([...had.filter((x) => x !== n), ...(yes ? [n] : [])]));
};
for (const a of accounts) {
  isIn(a.n, false);
  try {
    const x = await prepare(a, at);
    const windows = windowsOf(a);
    for (const days of windows) await candidates(x, days);
    let [nSeeds, nTwins, read] = [0, 0, 0];
    for (const before of new Set(windows.map((days) => seedsBefore(at, days)))) {
      const seeds = pickSeeds(x.favs.filter((p) => Date.parse(p.created_at) < before && !isExcluded(p)));
      const by: { favCount: number; by: Favoriter[] }[] = [];
      for (const s of seeds) by.push({ favCount: s.stats.fav_count, by: await favoriters(e6Number(s.id)) });
      const twins = pickTwins(by, a.id);
      for (const t of twins) if ((await getFavorites(t.id, 1).catch(() => [])).length) read++;
      nSeeds += seeds.length;
      nTwins += twins.length;
    }
    log(`account ${a.n} (${a.set}): ${x.favs.length} favorites, ${nSeeds} seeds, ${nTwins} twins, ${read} readable`);
    isIn(a.n, true);
  } catch (e) {
    log(`account ${a.n}: failed, ${e instanceof Error ? e.message : "unknown"}`);
  }
}
log("collected");
