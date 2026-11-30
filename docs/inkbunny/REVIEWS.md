# Reviews

## 2026-11-29 — Goal script review (before any build)

Reviewer: fresh general agent, given GOAL.md, PLAN.md, docs/path-a/GOAL.md, the code and e6-sync. All
findings were checked against the code before changing the text; all 12 accepted.

| # | Finding | Change |
|---|---|---|
| 1 | `worker/` would break `pnpm typecheck`, lint and `next build` (`tsconfig.json` includes `**/*.ts`) | Gate 0 step 1 excludes it; the Worker has its own tsconfig, vitest and scripts |
| 2 | Preview `dev` on 3630 collides with Playwright's dev server; `prod` launch has no build | `E6_PORT=3630` rule; `pnpm build` with the Worker env before `prod` |
| 3 | How the app learns the Worker URL was unspecified; CSP blocks it; `form-action 'self'` blocks a form post; dev page would ship | `NEXT_PUBLIC_IB_WORKER` feeds the CSP; sign-in by `fetch`; dev page `notFound()` outside dev |
| 4 | Origin allowlist missed the LAN phone test and previews; no rule for `<img>` (Referer, no Origin) | `ALLOWED_ORIGINS` env, Origin-then-Referer rule, CORS on images for Save |
| 5 | Owner-check stalls: a day-long P3 check, round-4 dead end, serial Phase 2/3, a question PLAN already answered | Pending owner checks; blocked-slice rule; Phase 3 runs during Gate 0 waits; question replaced |
| 6 | P6 gaps: favorites are per submission but ids per page; `play=` missing; new routes need page files; wrong storage lines | All added to P6 with tests |
| 7 | 0.5 KB headroom can't hold P6's first-load parts | Make room first in S1; raising the budget is the owner's call |
| 8 | Worker security: stateless counter, login oracle, header leaks, redirects, cap exhaustion, cookie handling | Rate Limiting binding, header hygiene, manual redirects, 429/1015 = resting, cookie in POST body, principle 4 wording |
| 9 | Agent could see secrets in the pane via network/console/JS reads | Rule: none of those on the sign-in tab; page shows nothing secret |
| 10 | Built UI never got a design/UX review; Worker redeploys unreviewed; "CI green" undefined | UX + design rounds at end of S1/S2/S4; Worker diff rule; CI = local build + Vercel preview |
| 11 | P7's inbox time field never verified | Gate 0 dev page shows field names and format; fallback key defined |
| 12 | Missing must-not-regress items | Save/zoom, userscript, link preview, blacklist import, `favs.reset()`, Remember without e621 |
