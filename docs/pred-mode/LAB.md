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

## D: taste twins, on the tuning accounts
Gains are against today's For You on the same account and sample, averaged over accounts. Top 20 in posts, top 200 in points of the hidden favorites.
The control ("placebo") uses another tuning account's twins the same way.

| # | Tried | Accounts | Top 20, 30 days | Top 20, 7 days | Kept? |
|---|---|---|---|---|---|
| 1 | Votes summed by likeness, square root of the share of the top one, weight 0.5 | 6 | −1.50 | +1.25 | no |
| 2 | The same at 0.25, 1 and 2 | 6 | −0.50, −2.25, −3.25 | +1.03, +1.00, +0.31 | no |
| 3 | Divided by how popular the post is | 6 | −2.61 | +0.86 | no |
| 4 | A twin speaks only for posts as old as their list reaches | 6 | −1.28 | +1.31 | no: same as 1 |
| 5 | Only agreement counts: nothing for one twin, full weight at 4 | 9 | +0.87 | +1.33 | better |
| 6 | Full weight at 6 | 9 | **+2.06** (6 up, 2 down) | **+0.98** (6 up, 0 down) | **yes** |
| 7 | Full weight at 3 | 9 | +0.17 | +1.09 | no |
| – | Control for 5 | 9 | −0.33 | −0.11 | |

**Why 1 to 4 failed.** A post one twin has was no likelier to be a hidden favorite than one nobody has (account 2: 2.1% against 2.9%), while 3 or 4
twins gave 9.6% and 5 or more 27.3%. The square root gave a lone vote nearly half the weight. Reading short lists as "nobody liked it" was a guess, and wrong.
Retuned on 12 accounts with full weight at 6: weight 0.35 gave +1.22 and +0.71, 0.5 gave **+1.51 and +0.67** (kept), 0.75 lost more people than it won.

## F: a good mix, on 12 tuning accounts (on top of D)
| # | Tried | Top 20, 30 days | Top 200, 30 days | Top 20, 7 days | Most by one artist in the first 20 |
|---|---|---|---|---|---|
| 1 | D alone | +1.51 | +1.4 | +0.67 | 7 |
| 2 | Two per artist in 20, one per family | +1.25 | +1.0 | +0.47 | 2 |
| 3 | 2, and one in 10 a try from the whole list | +0.74 | 0.0 | +0.40 | 2 |
| 4 | 2, and one in 10 from the first 500 | +0.83 | +0.6 | +0.40 | 2 |
| 5 | 2, and **one in 20 from the first 500** (kept) | **+1.00** | **+0.8** | **+0.49** | 2 |

Variety costs a little by this measure, on purpose: hidden favorites can't show what a wider mix is worth over weeks, only what it costs tonight.
What a try teaches can't be measured here at all: the lab has no looks.
