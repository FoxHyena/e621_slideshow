import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Inkbunny stays in its lazy chunk (docs/inkbunny/ENGINEERING.md §3): outside it, only the first-load
  // parts may be imported, or a static import would ship Inkbunny code in e621's chunks. It matches the
  // `@/` aliases, which is how this codebase imports across folders.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/ib/**", "src/screens/ib/**", "src/state/ib*.ts", "src/shell/lazy.ts", "src/server/ib/**", "src/app/ib/**", "src/app/dev/ib-check/**", "src/**/__tests__/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/ib", message: "The Inkbunny chunk loads through src/shell/lazy.ts (ENGINEERING §3)." },
            { name: "@/screens/ib", message: "The Inkbunny screens load through src/shell/lazy.ts (ENGINEERING §3)." },
          ],
          patterns: [
            {
              group: ["@/lib/ib/*", "!@/lib/ib/ids", "!@/lib/ib/worker", "@/state/ib*", "!@/state/ibFlags", "@/server/ib/*", "@/screens/ib/*"],
              message: "Inkbunny code loads through src/shell/lazy.ts; only ids, worker and ibFlags are first load (ENGINEERING §3).",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The Inkbunny Worker has its own tooling (worker/package.json).
    "worker/**",
  ]),
]);

export default eslintConfig;
