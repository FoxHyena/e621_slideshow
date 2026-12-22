// Pred mode's lab, step 1: read what scoring needs from e621, into .lab-cache/ (gitignored).
//   node scripts/pred/run.mjs collect [--fresh]
// Safe to stop and start again: every answer is kept. Accounts are numbers in everything it prints.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Post } from "../../src/lib/e621/types";
import { e6Number } from "../../src/lib/ib/ids";
import { pickSeeds, pickTwins, type Favoriter } from "../../src/lib/recommend/pred/twins";
import { isExcluded } from "../../src/lib/recommend/pred/young";
import { DAY, WINDOWS, NEG_POPULAR, NEG_RANDOM, NEG_RANDOM_PAGES, candidates, prepare, type Account } from "./data";
import { CACHE, favoriters, findUser, getFavorites, net, searchPosts } from "./net";

const PRIVATE = "docs/pred-mode/private";
mkdirSync(PRIVATE, { recursive: true });
const FILE = join(PRIVATE, "accounts.json");
const WANT = 24;
const TUNE = 14;
const FRESH = 10;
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

/** The first `want` of them with ten of last week's uploads among their newest favorites, none of them in `not`. */
async function active(from: number[], at: number, want: number, not: ReadonlySet<number>): Promise<number[]> {
  const out: number[] = [];
  for (const id of from) {
    if (out.length >= want) break;
    if (not.has(id)) continue;
    const first = await getFavorites(id, 1).catch(() => []);
    if (first.filter((p) => !isExcluded(p) && Date.parse(p.created_at) >= at - 7 * DAY).length >= 10) out.push(id);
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

/** `--fresh`: ten more people, found the same way among other posts, for what failed on the held-out ones and was changed since. */
async function chooseFresh(kept: { at: number; accounts: Account[] }): Promise<{ at: number; accounts: Account[] }> {
  if (kept.accounts.some((a) => a.set === "fresh")) return kept;
  const known = new Set(kept.accounts.map((a) => a.id));
  const ids = await active(await people(22), kept.at, FRESH, known);
  const out = { ...kept, accounts: [...kept.accounts, ...ids.map((id, i): Account => ({ n: kept.accounts.length + i + 1, id, set: "fresh" }))] };
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  return out;
}

const chosen = await chooseAccounts();
const { at, accounts } = process.argv.includes("--fresh") ? await chooseFresh(chosen) : chosen;
log(`${accounts.length} accounts: ${accounts.filter((a) => a.set === "tune").length} to tune on, ${accounts.filter((a) => a.set === "held").length} held out, ${accounts.filter((a) => a.set === "fresh").length} fresh`);

for (let p = 1; p <= NEG_RANDOM_PAGES; p++) await searchPosts(NEG_RANDOM, p, 320);
for (let p = 1; p <= 5; p++) await searchPosts(NEG_POPULAR, p, 320);
log("comparison posts read");

/** who is wholly in: only they can be scored where a look counts */
const whole: number[] = [];
rmSync(join(CACHE, "collected"), { force: true });
for (const a of accounts) {
  try {
    const x = await prepare(a, at);
    for (const days of WINDOWS) await candidates(x, days);
    // seeds come from before the longer window, so they suit both
    const seeds = pickSeeds(x.favs.filter((p) => Date.parse(p.created_at) < at - 30 * DAY && !isExcluded(p)));
    const by: { favCount: number; by: Favoriter[] }[] = [];
    for (const s of seeds) by.push({ favCount: s.stats.fav_count, by: await favoriters(e6Number(s.id)) });
    const twins = pickTwins(by, a.id);
    let read = 0;
    for (const t of twins) {
      const posts: Post[] = await getFavorites(t.id, 1).catch(() => []);
      if (posts.length) read++;
    }
    log(`account ${a.n} (${a.set}): ${x.favs.length} favorites, ${seeds.length} seeds, ${twins.length} twins, ${read} readable`);
    whole.push(a.n);
  } catch (e) {
    log(`account ${a.n}: failed, ${e instanceof Error ? e.message : "unknown"}`);
  }
}
writeFileSync(join(CACHE, "collected"), JSON.stringify(whole));
log("collected");
