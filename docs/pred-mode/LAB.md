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
