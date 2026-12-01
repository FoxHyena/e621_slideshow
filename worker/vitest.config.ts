import { defineConfig } from "vitest/config";

// Plain Node: the handler takes a Request and an injected upstream fetch, so no Workers runtime is
// needed (DECISIONS 2026-11-29). Live behaviour is Gate 0's checks (TESTING.md).
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
