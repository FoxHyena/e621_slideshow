// Runs a lab script (TypeScript, with the app's "@/" paths): node scripts/pred/run.mjs collect|score [options]
// jiti comes with the dev dependencies but pnpm doesn't put it in node_modules/.bin, so find it here.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const [name, ...rest] = process.argv.slice(2);
const cli = ["node_modules/jiti", "node_modules/.pnpm/node_modules/jiti"].map((d) => `${d}/lib/jiti-cli.mjs`).find(existsSync);
const file = `scripts/pred/${name}.ts`;
if (!cli || !name || !existsSync(file)) {
  console.error(cli ? "Which lab script? collect or score" : "jiti isn't installed: run pnpm install");
  process.exit(1);
}
spawn(process.execPath, [cli, file, ...rest], { stdio: "inherit", env: { ...process.env, JITI_TSCONFIG_PATHS: "true" } }).on("exit", (code) => process.exit(code ?? 1));
