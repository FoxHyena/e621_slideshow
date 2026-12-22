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

6 (later). Tries inside the first 20 cost 0.54, over the noise. From the 21st post on they cost the first 20 nothing. Kept so.

## C: what looks teach, with made-up viewers
There are no real looks yet, so three made-up viewers scroll today's ranking of the weeks before and leave looks. **Keen** stops at four in five of what the account
went on to favorite, and flings past most of the rest: the best case, far better than any real person's looks. **Random** stops and flings with no taste at all;
**asleep** leaves everything open equally long. These show the machinery works and can't be spoiled, not that real looks help.

First try: a random viewer cost −0.69 in the top 20 and −5.8 points in the top 200. So looks now count only as far as one half of them foretells the other half
(no weight at an AUC of 0.52, all of it at 0.60), and halves are split by a scrambled id, because every other post followed the page's own rhythm.

## E: tonight's mood, with the same viewers
Twice the weight, or moving posts among the first 20, cost the first 20 a little. At ±0.125, below the first 20 and two screens under the reader, it doesn't.

## The final code on all 14 tuning accounts, 6 samples each, 2026-12-22 05:39
Noise: 0.22 posts (30 days) and 0.18 (7 days) in the top 20; 0.17 and 0.40 points in the top 200. In brackets, the 90% range. Today's For You finds 6.19 and 2.49 in its top 20.

| Part | Against | Top 20, 30 days | Top 20, 7 days | Top 200, 30 days | Top 200, 7 days | Verdict |
|---|---|---|---|---|---|---|
| Twins (D) | today's | **+1.38** (0.36 to 2.49) | **+0.68** (0.27 to 1.17) | +1.4 (−0.3 to 3.6) | +8.0 (3.5 to 13.3) | proven |
| All of it: twins and mix | today's | **+1.13** (0.23 to 2.12) | **+0.52** (0.17 to 0.96) | +0.9 (−0.7 to 2.9) | +7.8 (3.2 to 13.1) | proven |
| The mix (F) | twins | −0.25 (−0.56 to 0.01) | −0.15 (−0.33 to −0.01) | −0.5 (−0.9 to −0.1) | −0.2 (−0.7 to 0.1) | costs about the noise, for at most 2 by one artist |
| Looks, keen (C) | twins | no looks yet | +0.26 (−0.04 to 0.57) | – | +3.2 (0.7 to 6.0) | unproven |
| Looks, random / asleep | twins | – | 0.00 / 0.00 | – | +0.2 / 0.0 | harmless |
| Mood, keen (E) | all of it | 0.00 | 0.00 | +0.6 (0.2 to 1.1) | +0.8 (0.0 to 1.7) | unproven |
| Mood, random / asleep | all of it | 0.00 | 0.00 | −0.2 / −0.2 | +0.1 / −0.1 | a trace, on the first nights only |
| Control: someone else's twins | today's | +0.08 (−0.20 to 0.45) | −0.04 (−0.12 to 0.06) | −1.1 (−1.9 to −0.4) | +0.1 (−0.2 to 0.5) | nothing, as it should be |

## D on the 10 held-out accounts: it fails, 2026-12-22 06:01
The one look at people it wasn't tuned on. Noise: 0.22 and 0.24 posts in the top 20; 0.22 and 0.25 points in the top 200.

| Arm | Top 20, 30 days | Better / worse | Top 20, 7 days | Better / worse | Top 200, 30 / 7 days |
|---|---|---|---|---|---|
| Twins | **−1.23** (−2.85 to 0.22) | 2 / 5 | **−0.67** (−1.40 to 0.02) | 2 / 5 | −0.9 / −1.0 |
| Control: someone else's twins | +0.20 (−0.12 to 0.67) | 4 / 3 | −0.08 (−0.43 to 0.23) | 2 / 4 | +0.1 / +0.4 |

**Verdict: worse.** The +1.37 on the tuning accounts was partly luck and partly settings picked on them. The held-out accounts also favorite more than twice as much. By the bar,
twins as they stood can't ship on.
