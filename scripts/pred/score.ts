// Pred mode's lab, step 2: rank each account's window with every arm and count the hidden favorites found.
//   node scripts/pred/run.mjs score                     the tuning accounts
//   node scripts/pred/run.mjs score --arms a,b          only these arms (today's For You always runs)
//   node scripts/pred/run.mjs score --against twins     gains over that arm instead of over today's For You
//   node scripts/pred/run.mjs score --saved             from .lab-cache/one-<n>.jsonl, made with `score --one <n>`
//   node scripts/pred/run.mjs score --held "D: ship?"   the held-out accounts; every look is written down
//   node scripts/pred/run.mjs score --fresh "D: ship?"  the people added after D failed (collect --fresh), under the same rule
//   node scripts/pred/run.mjs score --similar "N: …"    people with the taste of those named (collect --named), under the same rule
//   node scripts/pred/run.mjs score --named "N: …"      the people named, each on their own line
// Reads .lab-cache/ only. Prints totals and "account N", never a name or an id.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bootstrap90, mean, sd, verdict, type Gain } from "../../src/lib/recommend/pred/stats";
import { ARMS, BASELINE } from "./arms";
import { load, SAMPLES } from "./load";
import { windowsOf, type Account, type Days } from "./data";

process.env.LAB_OFFLINE = "1";
const PRIVATE = "docs/pred-mode/private";
const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const names = [BASELINE, ...(arg("--arms")?.split(",") ?? Object.keys(ARMS)).filter((a) => a !== BASELINE)];
const against = arg("--against") ?? BASELINE;
/** never tuned on: opened by a question, once each */
const CLOSED = ["held", "fresh", "fresh2", "similar", "named"] as const;
const flag = CLOSED.find((s) => process.argv.includes(`--${s}`));
if (flag && !arg(`--${flag}`)) throw new Error(`Say which part this decides, and what: --${flag} "D: does it ship?"`);
const set = CLOSED.find((s) => arg(`--${s}`)) ?? "tune";
const why = set === "tune" ? undefined : arg(`--${set}`);
if (!names.includes(against)) names.splice(1, 0, against);
for (const n of names) if (!ARMS[n]) throw new Error(`No arm called ${n}`);

export interface Row {
  n: number;
  days: Days;
  arm: string;
  sample: number;
  hidden: number;
  top20: number;
  top200: number;
  found: number;
  artist: number;
}

/** One account in its own process: a line of JSON per result. */
async function one(n: number) {
  const { accounts, at } = JSON.parse(readFileSync(join(PRIVATE, "accounts.json"), "utf8")) as { accounts: Account[]; at: number };
  const account = accounts.find((a) => a.n === n)!;
  if (account.set !== "tune" && !process.env.LAB_HELD) throw new Error("A held-out account: only through a question, as in --held");
  for (const days of windowsOf(account)) {
    const x = await load(account, at, days);
    if (x.pool.hidden.size < 5) continue;
    for (let sample = 0; sample < SAMPLES; sample++) {
      for (const arm of names) {
        const order = await ARMS[arm](x, sample);
        const hit = (k: number) => order.slice(0, k).filter((p) => x.pool.hidden.has(x.idOf(p))).length;
        const by = new Map<string, number>();
        for (const p of order.slice(0, 20)) for (const a of p.tags.artist ?? []) if (x.isArtist(a)) by.set(a, (by.get(a) ?? 0) + 1);
        const row: Row = { n, days, arm, sample, hidden: x.pool.hidden.size, top20: hit(20), top200: hit(200), found: hit(Infinity), artist: Math.max(0, ...by.values()) };
        process.stdout.write(JSON.stringify(row) + "\n");
      }
    }
  }
}

function child(n: number): Promise<Row[]> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["scripts/pred/run.mjs", "score", "--one", String(n), "--arms", names.join(",")], { env: { ...process.env, ...(why && { LAB_HELD: "1" }) }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("exit", (code) => {
      if (code) process.stderr.write(`account ${n}: ${/Not collected yet/.test(err) ? "not collected yet" : `failed\n${err.slice(0, 600)}`}\n`);
      resolve(code ? [] : out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    });
  });
}

async function all() {
  const { accounts } = JSON.parse(readFileSync(join(PRIVATE, "accounts.json"), "utf8")) as { accounts: Account[] };
  const mine = accounts.filter((a) => a.set === set);
  if (why) {
    const part = /^(\w+): .{5,}/.exec(why)?.[1];
    if (!part) throw new Error('Say which part this decides, and what: "D: does it ship?"');
    const looks = join(PRIVATE, "looks.md");
    if (existsSync(looks) && new RegExp(`Z ${set === "held" ? "" : `${set} `}${part}: `).test(readFileSync(looks, "utf8"))) throw new Error(`${part} has had its one look`);
    const whole = existsSync(".lab-cache/collected") ? (JSON.parse(readFileSync(".lab-cache/collected", "utf8")) as number[]) : [];
    const missing = mine.filter((a) => !whole.includes(a.n));
    if (!mine.length || missing.length) throw new Error(`Not all in yet, and a look can't be taken twice: ${missing.length} of ${mine.length} missing`);
    appendFileSync(join(PRIVATE, "looks.md"), `- ${new Date().toISOString()} ${set === "held" ? "" : `${set} `}${why} (${names.join(", ")})\n`);
  }
  const t = Date.now();
  const todo = [...mine];
  const rows: Row[] = [];
  if (process.argv.includes("--saved")) {
    for (const a of todo.splice(0)) rows.push(...readFileSync(`.lab-cache/one-${a.n}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row));
  }
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let a = todo.shift(); a; a = todo.shift()) rows.push(...(await child(a.n)));
  }));
  mkdirSync(PRIVATE, { recursive: true });
  writeFileSync(join(PRIVATE, `last-${set}.json`), JSON.stringify(rows));

  type Key = "top20" | "top200" | "found" | "artist";
  const value = (r: Row, k: Key) => (k === "top200" || k === "found" ? (100 * r[k]) / r.hidden : r[k]);
  const each = (arm: string, days: Days, k: Key) =>
    new Map(mine.flatMap((a) => {
      const rs = rows.filter((r) => r.n === a.n && r.arm === arm && r.days === days);
      return rs.length ? [[a.n, mean(rs.map((r) => value(r, k)))] as const] : [];
    }));
  const per = (arm: string, days: Days, k: Key) => [...each(arm, days, k).values()];
  /** the spread of today's For You between comparison samples, averaged over the accounts as every score is */
  const noise = (days: Days, k: Key) =>
    sd(Array.from({ length: SAMPLES }, (_, s) => mean(rows.filter((r) => r.arm === BASELINE && r.days === days && r.sample === s).map((r) => value(r, k)))));
  const gain = (arm: string, days: Days, k: Key): Gain => {
    const b = each(against, days, k);
    return { gains: [...each(arm, days, k)].filter(([n]) => b.has(n)).map(([n, v]) => v - b.get(n)!), noise: noise(days, k) };
  };
  const f = (x: number, d = 2) => x.toFixed(d);
  for (const days of set === "named" ? [] : ([30, 7] as const)) {
    const n = per(BASELINE, days, "top20").length;
    const hidden = mean([...new Map(rows.filter((r) => r.days === days).map((r) => [r.n, r.hidden])).values()]);
    console.log(`\n${days} days, ${n} ${{ tune: "tuning", held: "held-out", fresh: "fresh", fresh2: "newly found", similar: "similar", named: "named" }[set]} accounts, ${f(hidden, 0)} hidden favorites each. Noise: ${f(noise(days, "top20"))} in the top 20, ${f(noise(days, "top200"))} points in the top 200.`);
    console.table(Object.fromEntries(names.map((arm) => {
      const g = gain(arm, days, "top20").gains;
      const [lo, hi] = bootstrap90(g);
      return [arm, {
        "hits in top 20": f(mean(per(arm, days, "top20"))),
        gain: arm === against ? "" : `${f(mean(g))} (${f(lo)} to ${f(hi)})`,
        median: arm === against ? "" : f([...g].sort((a, b) => a - b)[g.length >> 1] ?? 0),
        "better/worse": arm === against ? "" : `${g.filter((x) => x > 0).length}/${g.filter((x) => x < 0).length}`,
        "top 200 %": f(mean(per(arm, days, "top200")), 1),
        "gain 200": arm === against ? "" : `${f(mean(gain(arm, days, "top200").gains), 1)} (${bootstrap90(gain(arm, days, "top200").gains).map((x) => f(x, 1)).join(" to ")})`,
        "found %": f(mean(per(arm, days, "found")), 1),
        "one artist": f(mean(per(arm, days, "artist")), 1),
      }];
    })));
  }
  if (set === "named") {
    // (what holds for one person is theirs: no average, no verdict)
    for (const a of mine)
      for (const days of windowsOf(a)) {
        const hidden = rows.find((r) => r.n === a.n && r.days === days)?.hidden;
        console.log(`account ${a.n}, ${days} days, ${hidden ?? "too few"} hidden: ${names.map((arm) => `${arm} ${f(each(arm, days, "top20").get(a.n) ?? NaN)} in 20, ${f(each(arm, days, "top200").get(a.n) ?? NaN, 1)}% in 200`).join("; ")}`);
      }
  } else for (const arm of names.filter((a) => a !== against)) console.log(`${arm} against ${against}: ${verdict(gain(arm, 30, "top20"), [gain(arm, 7, "top20"), gain(arm, 30, "top200"), gain(arm, 7, "top200")])}${why ? "" : " on the accounts it was tuned on, which decides nothing"}`);
  console.log(`${((Date.now() - t) / 1000).toFixed(0)} s`);
}

const n = arg("--one");
await (n ? one(Number(n)) : all());
