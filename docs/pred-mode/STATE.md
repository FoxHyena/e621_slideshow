# State
Phase: done          Updated: 2026-12-22
Branch: claude/pred-mode (from origin/main 97667ef)          PR: draft, https://github.com/FoxHyena/e621_slideshow/pull/102

## Next step
The owner tries it (MORNING.md) and decides. Nothing is merged or deployed.

## Checklist
- [x] Phase 1: baseline, noise and split · [x] Phase 2: design
- [x] Phase 3: A view log · B memory and control · C looks · D twins · E tonight's mood · F the mix · G the scoreboard, each with 2 or more review rounds
- [x] Every look at people nothing was tuned on, once each; verdicts at the end of LAB.md
- [x] Phase 4: walked at 375 and 1280, code reviews, feed review, every check
- [x] Phase 5: draft PR, app on 3640, MORNING.md

## Good to know
- Browser tests: `E6_PORT=3674 SHARD_NAME=x pnpm exec playwright test -c .lab-cache/pw.config.ts …`; the dev server is launch.json's `pred`. Nine tests fail on this
  Mac without any of this (LAB.md).
- The Mac is short of memory from other apps: 2 browser workers a part at most.
- Collection: `node scripts/pred/run.mjs collect [--fresh]`, restartable, about 4 minutes an account, one at a time.

## Blocked on
Nothing. `.env.backtest` is missing, so the owner isn't in the lab. The pane isn't signed in, so Pred mode hasn't been run on a real account.
