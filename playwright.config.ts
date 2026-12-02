import { defineConfig, devices } from "@playwright/test";

// E6_PORT: reuse a dev server already running in this folder (Next allows one per folder)
const PORT = Number(process.env.E6_PORT ?? 3621);
// The release gate's own server (docs/inkbunny/TESTING.md "The announcement's gate"): the same app built with
// NEXT_PUBLIC_IB_ANNOUNCE=1, on its own port and its own build folder, for e2e/ib-announce.spec.ts only. Every other spec
// runs on the server above, where the gate is off, exactly as production is without the variable.
const ANNOUNCE_PORT = Number(process.env.E6_ANNOUNCE_PORT ?? PORT + 100);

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
    { name: "announce", testMatch: /ib-announce\.spec\.ts$/, use: { baseURL: `http://localhost:${ANNOUNCE_PORT}` } },
  ],
  webServer: [
    {
      command: `pnpm dev --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env,
    },
    // not for a run against a production build (E6_BASE), which is only measuring
    ...(process.env.E6_BASE
      ? []
      : [
          {
            command: `pnpm dev --port ${ANNOUNCE_PORT}`,
            url: `http://localhost:${ANNOUNCE_PORT}`,
            reuseExistingServer: true,
            timeout: 120_000,
            env: { ...env, NEXT_PUBLIC_IB_ANNOUNCE: "1", E6_DIST_DIR: ".next-announce" },
          },
        ]),
  ],
});
