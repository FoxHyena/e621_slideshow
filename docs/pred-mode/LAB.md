# Lab
Totals only. Accounts are numbers; who they are stays in `private/`.

## Set-up, 2026-12-22
- 24 public accounts, 14 to tune on and 10 held out, split at random before any tuning. `.env.backtest` was missing, so the
  owner isn't among them.
- Picked from people who favorited lesser-known posts (20 to 100 favorites) of the last week, with 500 to 10,000 favorites and
  at least 10 of last week's uploads among their newest 320. So: active people, who favorite more than what's popular.
- Baseline: the app's own `RecommendedQueue`, queries and defaults (breadth 15, one round, even blend), against 6 random comparison
  samples that share no request.
- §3's rule is applied to every arm and to the hidden favorites.

## Known limits
- Twins' favorites are read today, so they include favorites made after the hidden ones. e621 gives no time for a favorite. In use the app
  has the same view (everything up to now), but a twin may have found a post after the account did, so the gain may read high.
- People favorite what they saw, and popular posts are seen more.

## Baseline checks before any app change, 2026-12-22
- Typecheck, lint: pass. Unit: 1,558 of 1,558.
- Browser suite (3 shards, 2 workers each): 902 pass, 14 fail, 124 skipped. Alone, 5 of the 14 pass (slow under load). **9 fail every time on this Mac**, because its
  Chromium (build 1248) isn't the one Playwright 1.63 pins (1243) and nothing was downloaded; most are a 15 px scrollbar:
  `back-to-top:14`, `comics:149`, `comics:339`, `desktop:130`, `screens-v6:166`, `screens-v6:476`, `toast:36`, `viewer:188`, `viewer:215`.
  These nine are the known set to compare later runs with.
