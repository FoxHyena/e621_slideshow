// A production build made WITHOUT NEXT_PUBLIC_IB_ANNOUNCE=1 must carry none of the "Inkbunny is here" sheet: not in the first
// load, and not as a chunk waiting to be fetched (docs/inkbunny/DECISIONS.md, 2026-12-01). Run after `pnpm build`:
//   pnpm build && pnpm check:gate-off
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? ".next/static/chunks";
const NEEDLES = ["Turn on Inkbunny", "sheet-ib-announce", "Inkbunny is here"];

function* files(d) {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

let scanned = 0;
const found = [];
try {
  for (const f of files(dir)) {
    scanned++;
    const text = readFileSync(f, "utf8");
    for (const n of NEEDLES) if (text.includes(n)) found.push(`${f}: "${n}"`);
  }
} catch (e) {
  console.error(`cannot read ${dir} (run pnpm build first): ${e.message}`);
  process.exit(2);
}
if (scanned === 0) {
  console.error(`no files under ${dir}: nothing was checked`);
  process.exit(2);
}
if (found.length) {
  console.error(`the announcement's code is in a gate-off build:\n  ${found.join("\n  ")}`);
  process.exit(1);
}
console.log(`ok: none of ${NEEDLES.map((n) => `"${n}"`).join(", ")} in ${scanned} files under ${dir}`);
