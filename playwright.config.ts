import { defineConfig, devices } from "@playwright/test";

// E6_PORT: reuse a dev server already running in this folder (Next allows one per folder)
const PORT = Number(process.env.E6_PORT ?? 3621);
// The release gate's own server (docs/inkbunny/TESTING.md "The announcement's gate"): the same app built with
// NEXT_PUBLIC_IB_ANNOUNCE=1, on its own port (E6_PORT + 100, or E6_ANNOUNCE_PORT) and its own build folder, for
// e2e/ib-announce.spec.ts only. It, and that spec's project, exist only when the run asks for them (E6_ANNOUNCE=1, or
// "announce" in the command line: `--project announce`, `e2e/ib-announce.spec.ts`, `pnpm e2e:announce`), so an ordinary
// `pnpm playwright test e2e/settings.spec.ts` starts one server, with the gate off exactly as production is without the variable.
const ANNOUNCE_PORT = Number(process.env.E6_ANNOUNCE_PORT ?? PORT + 100);
const ANNOUNCE = process.env.E6_ANNOUNCE === "1" || process.argv.slice(2).some((a) => a.includes("announce"));
// the workers read this file again with their own command line: tell them
if (ANNOUNCE) process.env.E6_ANNOUNCE = "1";

// The Inkbunny side runs against e2e mocks: a fake Worker origin, and the app's /ib routes off, so
// a call a mock misses answers "off" instead of reaching Inkbunny (docs/inkbunny/ENGINEERING.md §9).
// A reused server keeps its own env: e2e/ib-theme.spec.ts checks the origin first.
const env = { NEXT_PUBLIC_IB_WORKER: "https://ib-worker.test", IB_OFF: "1" };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    // page.route mocks must see every request; the one worker test (e2e/pwa.spec.ts) allows it
    serviceWorkers: "block",
  },
  projects: [
    { name: "app", testIgnore: /ib-announce\.spec\.ts$/ },
    // E6_BASE: a production build made with the gate on, instead of the dev server below
    ...(ANNOUNCE ? [{ name: "announce", testMatch: /ib-announce\.spec\.ts$/, use: { baseURL: process.env.E6_BASE ?? `http://localhost:${ANNOUNCE_PORT}` } }] : []),
  ],
  webServer: [
    {
      command: `pnpm dev --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env,
    },
    ...(ANNOUNCE && !process.env.E6_BASE
      ? [
          {
            command: `pnpm dev --port ${ANNOUNCE_PORT}`,
            url: `http://localhost:${ANNOUNCE_PORT}`,
            reuseExistingServer: true,
            timeout: 120_000,
            env: { ...env, NEXT_PUBLIC_IB_ANNOUNCE: "1", E6_DIST_DIR: ".next-announce", E6_TSCONFIG: "tsconfig.announce.json" },
          },
        ]
      : []),
  ],
});
