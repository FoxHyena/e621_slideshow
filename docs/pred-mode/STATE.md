# State
Phase: 4 — whole-feature pass          Updated: 2026-12-22 06:15
Branch: claude/pred-mode (from origin/main 97667ef)          PR: none

## Next step
When the 10 fresh accounts are read (`.lab-cache/collect-fresh.log` ends "collected"), look once: `node scripts/pred/run.mjs score --fresh "D: …" --arms twins,pred`. LAB.md says what decides.

## Checklist
- [x] Phase 1: baseline, noise and split · [x] Phase 2: design
- [x] Phase 3: A view log · B memory and control · C looks · D twins · E tonight's mood · F the mix · G the scoreboard, each with 2 or more review rounds
- [x] D on the held-out accounts: failed. Changed on the tuning accounts, waiting for the fresh ones
- [ ] F and C on the held-out accounts · [ ] the last look
- [x] Phase 4: walked at 375 and 1280; what it found is fixed · [ ] final code review · [ ] feed review · [ ] every check
- [ ] Phase 5: hand over

## Good to know
- Browser tests: `E6_PORT=3674 SHARD_NAME=x pnpm exec playwright test -c .lab-cache/pw.config.ts …`; the dev server is launch.json's `pred`. Nine tests fail on this
  Mac without any of this (LAB.md).
- The Mac is short of memory from other apps: 2 browser workers a part at most.
- Collection: `node scripts/pred/run.mjs collect [--fresh]`, restartable, about 4 minutes an account, one at a time.
- The owner is asleep and said to go on. A macOS pop-up is open on the Mac; only they can answer it.

## Blocked on
Nothing. `.env.backtest` is missing, so the owner isn't in the lab. The pane isn't signed in, so Pred mode hasn't been run on a real account.
