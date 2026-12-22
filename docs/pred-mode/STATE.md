# State
Phase: 3 — build          Updated: 2026-12-22 04:42
Branch: claude/pred-mode (from origin/main 97667ef)          PR: none

## Next step
Take in the code review of slices A and B. When all 14 tuning accounts are collected, `node scripts/pred/run.mjs score` and decide D's weight.

## Checklist
- [x] Phase 1: baseline checks and split in LAB.md; noise waits for the collection
- [x] Phase 2: design, one engineering and one UX round (REVIEWS.md)
- [x] A view log · [x] B memory and control (built, 6 of 6 browser tests; review running) · [ ] D taste twins · [ ] C three predictions
- [ ] F a good mix (core done) · [ ] E tonight's mood · [ ] G the scoreboard
- [ ] Phase 4: whole-feature pass · [ ] Phase 5: hand over

## Good to know
- Browser tests: `E6_PORT=3674 SHARD_NAME=x pnpm exec playwright test -c .lab-cache/pw.config.ts …`; the dev server is launch.json's `pred`. Nine tests fail on this
  Mac without any of this (LAB.md).
- The Mac is short of memory from other apps: 2 browser workers and one lab job at most.
- Collection: `node scripts/pred/run.mjs collect`, restartable, about 3 minutes an account.
- The owner is asleep and said to go on. A macOS pop-up is open on the Mac; only they can answer it.

## Blocked on
Nothing. `.env.backtest` is missing: public accounts only until it appears.
