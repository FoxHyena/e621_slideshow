# Lab
Totals only. Accounts are numbers; who they are stays in `private/`.

## Set-up, 2026-12-22
- 24 public accounts, 14 to tune on and 10 held out, split at random before any tuning. `.env.backtest` was missing, so the
  owner isn't among them.
- Picked from people who favorited lesser-known posts (20 to 100 favorites) of the last week, with 500 to 10,000 favorites and
  at least 10 of last week's uploads among their newest 320. So: active people, who favorite more than what's popular.
- Baseline: the app's own `RecommendedQueue`, queries and defaults (breadth 15, one round, even blend), against 6 random comparison
  samples that share no request.
- The results below apply to the versions tested. The current version still needs a fresh backtest.

## Known limits
- Twins' favorites are read today, so they include favorites made after the hidden ones. e621 gives no time for a favorite. In use the app
  has the same view (everything up to now), but a twin may have found a post after the account did, so the gain may read high.
- A twin's newest 320 favorites are read, so a very busy one reaches back only days.
- People favorite what they saw, and popular posts are seen more.
- The accounts all come from people who favorited last week's lesser-known posts, and some share those posts, so they aren't fully independent. What holds here holds for
  **active people who favorite a lot, and not only what's popular**, and nobody else yet.
- "Noise" is only how much a score moves with the comparison sample. How much it moves with the people is what the 90% range says, and that is far wider.
- How far twins are trusted is judged on what they agreed on before the window: from 60 days ago to 7 in the 7-day scores, as in the app, but only to 30 in the 30-day ones,
  so those trust them on less. In use, posts twins bring can be favorited because they were shown, which adds to their trust; the lab can't see that.
- No one's looks are in here at all. Whether looking time helps is for **Does looking time help?**, in Tune, to say.

## Baseline checks before any app change, 2026-12-22
- Typecheck, lint: pass. Unit: 1,558 of 1,558.
- Browser suite (3 shards, 2 workers each): 902 pass, 14 fail, 124 skipped. Alone, 5 of the 14 pass (slow under load). **9 fail every time on this Mac**, because its
  Chromium (build 1248) isn't the one Playwright 1.63 pins (1243) and nothing was downloaded; most are a 15 px scrollbar:
  `back-to-top:14`, `comics:149`, `comics:339`, `desktop:130`, `screens-v6:166`, `screens-v6:476`, `toast:36`, `viewer:188`, `viewer:215`.
  These nine are the known set to compare later runs with.

**After the work, 2026-12-22:** 920 pass, 10 fail. Six are of the nine above. Three are in `ib-mixed-search` (59, 83, 121 and 276 take turns), whose posts come in just after the
5 seconds the test waits; a clean copy of `main` failed the same ones the same morning. One, `seo:75`, counted 11 rows on the features page, which has 12 now; the test was updated.

On the production build: `pred.spec` 14 of 14 and the budgets pass. The sign-in, feed and settings tests, meant for the dev server, were tried on it too, but that run hit its time limit partway, so
the rest of them only ran on the dev server. Of the nine it had trouble with (in `keep-list`, `for-you-popular` and `following`), all pass on the dev server. On production builds side by side, three rounds
each, `main` failed 10 of 27 and this branch 16 of 27, with the same errors. In `keep-list` the heart sits still, at full frame rate, and takes a new click at once while the test waits for it; that
happened on `main` as often (4 of 6 against 3 of 6). The other two weren't looked into further; both fail on `main`. `following:299` failed on this branch only, in two runs on a busy Mac, and passed in the other five.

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

## D on 14 tuning accounts, before the held-out look
Twins +1.37 (0.33 to 2.51) in the top 20 on 30 days and +0.67 (0.27 to 1.15) on 7. Someone else's twins: −0.07 and −0.02. It looked settled. It wasn't:

## D on the 10 held-out accounts: it fails, 2026-12-22 06:01
The one look at people it wasn't tuned on. Noise: 0.22 and 0.24 posts in the top 20; 0.22 and 0.25 points in the top 200.

| Arm | Top 20, 30 days | Better / worse | Top 20, 7 days | Better / worse | Top 200, 30 / 7 days |
|---|---|---|---|---|---|
| Twins | **−1.23** (−2.85 to 0.22) | 2 / 5 | **−0.67** (−1.40 to 0.02) | 2 / 5 | −0.9 / −1.0 |
| Control: someone else's twins | +0.20 (−0.12 to 0.67) | 4 / 3 | −0.08 (−0.43 to 0.23) | 2 / 4 | +0.1 / +0.4 |

**Verdict: worse.** The +1.37 on the tuning accounts was partly luck and partly settings picked on them. The held-out accounts also favorite more than twice as much. By the bar,
twins as they stood can't ship on.

## D, second try: twins have to earn it, 2026-12-22
On the tuning accounts, the best clue to whom twins help was whether **what several twins agreed on before the window was already a favorite of theirs** (the favorites
the twins were found by left out). The three people with none of that (5, 6 and 11) all lost by twins, 0.7 to 1.7 posts. Of the three with a quarter or more, two gained about 6 and one
nothing. In between it says little: one with 11% gained 3.7, one with 19% lost 1.

| Trust grows from … to … | Top 20, 30 days | Top 20, 7 days | Better / worse, 30 days |
|---|---|---|---|
| none: all twins count in full | +1.37 (0.33 to 2.51) | +0.67 (0.27 to 1.15) | 8 / 5 |
| **5% to 25%** (kept) | +0.99 (0.10 to 2.05) | +0.60 (0.19 to 1.10) | 5 / 4 |
| 10% to 20% | +0.77 (−0.13 to 1.81) | +0.61 (0.20 to 1.12) | 3 / 3 |
| 0% to 30% | +1.10 (0.20 to 2.15) | +0.61 (0.20 to 1.08) | 5 / 4 |

It costs something here and was kept for being safer: someone else's twins now get no say at all (exactly 0.00). The three ramps are alike, so the middle one was taken, not the best.

## F, second try: a picture's versions stay
Measured alone on top of the new twins, the cost of the mix in the top 20 was −0.43 (−0.70 to −0.18) on 30 days: 0.27 for two per artist, 0.14 for one per family. People favorite several
versions of a picture, and the artist cap already holds them to two in 20, so the family rule went. Tries cost the first 20 nothing.

## The final code on all 14 tuning accounts, 6 samples each, 2026-12-22
These are the accounts the settings were picked on, so **none of this decides anything**; it was wrong about twins once already. Noise is how much today's For You moves
between comparison samples: 0.22 posts (30 days) and 0.18 (7 days) in the top 20; 0.17 and 0.40 points in the top 200. In brackets, the 90% range.

| Part | Against | Top 20, 30 days | Top 20, 7 days | Top 200, 30 days | Top 200, 7 days |
|---|---|---|---|---|---|
| Twins (D) | today's | +0.99 (0.10 to 2.05) | +0.60 (0.19 to 1.10) | +1.2 (−0.2 to 3.5) | +5.6 (1.3 to 10.8) |
| All of it: twins and mix | today's | +0.71 (−0.17 to 1.77) | +0.60 (0.20 to 1.08) | +1.1 (−0.3 to 3.3) | +5.1 (0.8 to 10.3) |
| The mix (F) | twins | −0.27 (−0.48 to −0.08) | 0.00 (−0.05 to 0.05) | −0.1 (−0.4 to 0.1) | −0.5 (−0.8 to −0.3) |
| Looks, keen (C) | twins | no looks yet | +0.02 (−0.05 to 0.10) | – | +1.7 (0.5 to 3.1) |
| Looks, random / asleep | twins | – | 0.00 / 0.00 | – | 0.0 / −0.1 |
| Mood, keen (E) | all of it | 0.00 | 0.00 | +0.7 (0.1 to 1.2) | +0.5 (0.1 to 1.0) |
| Mood, random / asleep | all of it | 0.00 | 0.00 | −0.4 (−0.9 to 0.0) / 0.0 | 0.0 / 0.0 |
| Control: someone else's twins | today's | 0.00 | 0.00 | 0.0 | 0.0 |

**The mix costs a little more than the noise** on 30 days, for at most two posts by one artist in 20. **C and E show the mechanics only**: their viewers are made up from the very favorites
they are scored on. A random viewer's mood can cost a little far down on 30 days, before there are enough looks to know they are random.

## How twins get judged now, written before looking
The held-out accounts said no, and the change was made after seeing that, so asking them again would be weak. `collect --fresh` adds 10 more public accounts, found the same way
among other posts. The settings above are frozen and committed. **One look**, by GOAL.md's bar:
twins against today's, and all of it against today's. If anything drops by more than the noise, twins ship off.

## The verdicts, on people nothing was tuned on, 2026-12-22
Gains against today's For You unless said. 30 days first, then 7. The "fresh" ten were looked at once, after everything above was committed.

| Part | Who | Top 20 | Better / worse | Top 200 | Verdict |
|---|---|---|---|---|---|
| Twins (D) | 10 fresh | **+2.20** (0.28 to 4.37), **+0.83** (0.13 to 1.90) | 4 / 1, 4 / 0 | +3.4, +10.7 | **proven** |
| All of it | 10 fresh | **+2.42** (0.65 to 4.40), **+0.80** (0.05 to 1.88) | 7 / 1, 4 / 1 | +3.7, +10.7 | **proven** |
| All of it | the 10 held out | −0.22 (−0.95 to 0.50), −0.18 (−0.65 to 0.22) | 2 / 3, 3 / 4 | 0.0, −0.1 | unproven: no gain, and no loss beyond noise (it was −1.23 before) |
| The mix (F), against twins | the 10 held out | 0.00, −0.02 | 1 / 1, 1 / 1 | +0.1, −0.2 | keeps its promise: at most 2 by one artist, for nothing |
| Looks (C), against twins: keen, random, asleep | the 10 held out | 7 days: −0.03, −0.02, 0.00 | | +0.1, −0.1, 0.0 | harmless, **benefit unproven** |
| Mood (E), against all of it: keen, random, asleep | the 10 held out | 0.00 (it never moves the first 20) | | +0.1, −0.4, 0.0 on 30 days | **unproven**; someone who stops at random loses a little far down the list |

**What to make of it.** Taken together, the 20 people nobody tuned on gain **+1.10** in the top 20 on 30 days (0.08 to 2.24; 9 better, 4 worse), from 5.6 to 6.7, and +0.31 on 7 days, which could be
luck (−0.17 to 0.91). That sum was worked out afterwards, and the held-out half had already led to the change, so it is a summary, not a test.
- **It isn't an even gain.** Two people of the 20 gained 9 posts each and carry most of it. For half of them nothing much changes. One, in the held-out ten, loses 3.5.
- It took a second try, after a failure. The second try had its own new people, once.
- Trust in twins is what keeps it safe: someone else's twins now change next to nothing (−0.02 and −0.07).
- What looks add is still unknown. **Does looking time help?**, in Tune, is how each person finds out. (Compare with For You can't tell: a win there can come from twins alone.)

## The owner, a friend, and ten people with their taste, 2026-12-22
The owner asked for it. Read at the lab's usual pace; no one of them was tuned on. The two named are also looked at over 90 days (twins found by older favorites then), because account 35 had one favorite from
the last 30. A first look at account 35 alone had nothing to score; the second came with the 90 days, and nothing of the ranking had changed in between.

| Account | Window | Hidden | Top 20: today, Pred | Top 200 %: today, Pred |
|---|---|---|---|---|
| 43 | 7 days | 8 | 2.83, 2.83 | 62.5, 62.5 |
| 43 | 30 days | 50 | 2.00, 2.00 | 22.0, 23.3 |
| 43 | 90 days | 121 | 4.83, 5.00 | 12.4, 12.1 |
| 35 | 90 days | 52 | 0.00, 0.00 | 9.3, 9.3 |

The ten with their taste, once, against today's:

| Part | 30 days, top 20 | Better / worse | 30 days, top 200 | 7 days (3 people), top 20 | Verdict |
|---|---|---|---|---|---|
| Twins | −0.02 (−0.05 to 0.00) | 0 / 1 | +0.5 (−0.4 to 1.9) | 0.00 | **unproven** |
| All of it | −0.10 (−0.22 to −0.02) | 0 / 3 | −0.4 (−1.5 to 1.2) | 0.00 | **unproven**: no gain; a loss smaller than the noise (0.23) |

**Why nothing moves for the two named:** their twins haven't earned a say. For account 43, 8 of the 221 earlier posts two twins agreed on were favorites (4%; trust starts at 5%), so 7 days gets none and 30 days 8%.
For account 35 no two twins agree on a recent post at all. That is the safety working, and it leaves them with today's order, the artist limit and the tries. **So the gain the fresh ten had does not hold for people like
these**, and Pred mode stays off by default. No one's looks are in any of this.

## W: popularity counts too much, 2026-12-22
The owner: "otherwise it might as well just be the For You one". Two ideas, tried on the 14 tuning accounts, top 20 against today's (2.49 on 7 days, 6.19 on 30):

| Tried | 7 days | 30 days | |
|---|---|---|---|
| Newer favorites count more, halving every 1,000 | +0.12 | +0.14 | inside the noise |
| … every 300 / every 100 | +0.06 / −0.08 | −0.05 / −0.55 | no: a taste is longer than a mood |
| Popularity at 1.5 | +0.04 | −0.23 | no |
| Pred mode, popularity whole, as it was | +0.60 | +0.71 | |
| Pred mode, popularity at 0.5 | +1.75 | **+1.00** | |
| Pred mode, popularity at 0.25 | **+2.18** | +0.75 | |
| Pred mode, the weight that found most in the person's three weeks before | +2.46, 11 better, 1 worse | can't be tried: the month is what it learns from | |

**The one look, at the 30 people it wasn't chosen on, all together** (seven of them had too few favorites in the week to count there). Written down before: a quarter on 7 days, half on 30, against today and against Pred mode as it was. In brackets, 90% ranges.

| | People | Top 20: today → this | Better / worse | Against Pred as it was | Top 200: today → this |
|---|---|---|---|---|---|
| 7 days, a quarter | 23 | 3.8 → **5.1**, +1.22 (0.03 to 2.55) | 14 / 8 | +0.95 (0.02 to 1.90) | 33% → 51%, +17 (7 to 29) |
| 30 days, half | 30 | 4.5 → **5.8**, +1.21 (0.38 to 2.13) | 18 / 9 | +0.51 (0.23 to 0.82) | 25% → 27%, +2.3 (0.0 to 4.7) |
| 7 days, learned per person | 23 | 3.8 → **5.5**, +1.69 (0.78 to 2.72) | 16 / 3 | +1.42 (0.76 to 2.13) | 33% → 53%, +19 (10 to 30) |

**Verdict: the shares ship.** By group they are uneven: the fresh ten gain most (7 days: 3.4 → 6.5), the held-out ten lose a little (4.8 → 4.5; on 30 days 6.0 → 5.9, and 17% → 15% in the top 200).
The week's first 20 only just clears the bar; its top 200 clears it by far. Learned per person was ahead of today's in every group, clearly so in one, and is the next thing to build: it needs a search of the weeks before and a fit of its own.

The owner (account 43), 7 days: 2.8 → 4.0 in the first 20, 63% → 88% in 200, of 8 hidden, so a hint and no more; 30 days: 2.0 → 2.0. Account 35, 90 days: 0 → 0, and 9.3% → 6.7% in 200.

Why it was missed before: README's "quality weight 0.5 or 0.75: within noise" was measured on 30 days, where it nearly is. For You's own window is 7 days. A post's favorites were read after the window, so
popularity had it easier here than it has live, if anything.

These people have now been looked at for D, F and W. The next question needs new ones.

## T: tags weighed by how telling they are, 2026-12-22
**Why.** In dev mode the tags nearly every post has (`rating e`, `male`, `hi_res`) stood at the top, a tag on nine favorites and no comparison post at all counted a quarter of what
`rating e` did, and of the 766 tags one person favorites at least 1.5 times more than the sample has them, 80 counted *against* a post (counted once by a script that isn't kept). What others do about it is in RESEARCH.md.

On the 14 tuning accounts, 6 samples each, against Pred mode as it was (popularity as in W). 90% ranges in brackets.

| Tried | Top 20, 7 days | Top 200, 7 days | Top 200, 30 days | Taken further? |
|---|---|---|---|---|
| Upload years and resolution tags left out of the fit | −0.17 | −0.5 (−1.2 to 0.1) | −0.1 | no: the years take what only tells new favorites from old posts |
| …and a weaker penalty for every tag (C 0.2) | −0.23 | −0.1 (−1.8 to 1.3) | −0.3 | no |
| …and a rarer tag held back less, halfway, or all the way (one over its spread) | −0.02, −0.20 | +1.0 (−0.1 to 2.2), +0.7 (−1.0 to 2.7) | −0.1, −1.1 (−1.9 to −0.2) | no: all the way, tags on three favorites lead |
| …and a favored tag never against a post | −0.14 | +0.9 (−0.2 to 1.9) | −0.2 | with the next |
| …and each tag as free as it is telling (NBSVM's log ratio) | +0.31 | +3.7 (1.7 to 6.0) | +0.2 | better |
| The same, both kinds in the fit and ignored after it | +0.36 | **+4.0 (1.8 to 6.3)** | +0.2 (−0.6 to 1.1) | better |
| **…and a favored tag never against a post** | **+0.38** | **+3.3 (1.5 to 5.3)** | +0.3 (−0.5 to 1.2) | **yes** |
| …and the paper's mixing with the average weight, 0.25 or 0.5 | 0.00, +0.19 | +1.0, +2.6 | −0.1, +0.3 | no |
| Set against the posts found too | +0.07 | +2.9 (0.9 to 4.8) | −0.9 (−1.9 to 0.3) | no: worse for 9 of 14 in the top 20 on 30 days |
| Set against the sample with the ratings of the posts found | +0.29 | +3.6 (1.8 to 5.7) | +0.4 | no: the same, for more to go wrong |
| Half of taste from the five nearest favorites, with the weights as they were, or telling | −0.08, −0.19 | +0.7, +1.2 (−1.7 to 4.2) | −0.4, −0.6 | no |
| The one nearest favorite | −0.25 | −2.4 (−4.4 to −0.4) | −0.5 | no |

The last two "telling" rows differ by less than the lab can tell. The rule on favored tags was taken for what it says of a post, not for its score: a tag someone favorites a lot is never named as a mark
against it.

**The card and dev mode.** A card names its tags by weight times rarity on the site, an old answer to the same complaint that never reached the ranking. Of the two tags named on the first 100 posts, how many
were among the five that raise a post most beside the average one: 61, 75, 58, 26 and 95% on five accounts before, 94, 96, 94, 92 and 99% with the telling weights (measured once, by a script that isn't kept).

**On ten new people: no better in a week's posts, better in a month's.** Found the same way with another seed and never tuned on. The rule, written before looking: it ships if the top 200 on 7 days gains
with its whole range above zero and 30 days isn't clearly worse.

| | Top 20, 7 days | Top 200, 7 days | Top 20, 30 days | Top 200, 30 days |
|---|---|---|---|---|
| Today's For You | 3.20 | 29.4% | 4.63 | 23.2% |
| Pred mode, tags weighed as For You does | 4.42 | 49.1% | 5.85 | 26.4% |
| **Weighed by how telling, a favored tag never against** | 4.52: +0.10 (−0.32 to 0.50) | 48.9%: **−0.1 (−3.3 to 2.8)** | 5.78: −0.07 (−0.42 to 0.28) | 28.2%: +1.8 (0.7 to 3.1) |
| The same without the rule on favored tags | +0.10 | −0.2 | +0.08 | +1.6 (0.6 to 2.7) |

In the code the two are `pred-plain` and `pred-telling`; `pred` is what ships.

**So it failed its rule, and stayed off until U.** The gain on the tuning accounts was partly their luck: it was the best of 20 tried. The gain on 30 days wasn't what was asked, so it
is a hint and no proof. It isn't clearly worse anywhere, and what it says of a post is what people expect to read; whether that is reason enough is the owner's choice, not the lab's.

**For the two named people it makes next to no difference:** account 43 has 87.5% in the top 200 on 7 days either way (8 hidden), 21.7% and 22.0% on 30, 12.0% and 12.8% on 90, with 4.67 and 3.83
in the top 20 there; account 35, on 90 days only, 6.7% and 9.3%.

(The look was started three times. The first was cut off by a time limit and the second stopped when names were changed under it, both before any score was shown.)

## U: the same weights for plain For You, 2026-12-22
The owner: a better idea of someone's taste belongs in For You too, and Pred mode should differ in how it behaves. So the question was asked of For You, and of more people than T's ten.

**The rule, written before looking:** they go in if the top 200 gains in at least one window with its whole 90% range above zero, and nothing (top 20 or top 200, either window) has its whole range below. **One look**, at
the 30 people held out, fresh and similar, all together. They had been looked at for D, F and W, and never for how tags are weighed.

| | People | Top 20, before → telling | Better / worse | Top 200, before → telling | Better / worse |
|---|---|---|---|---|---|
| For You, 7 days | 23 | 3.8 → 4.1, +0.31 (0.02 to 0.62) | 11 / 5 | 33.3% → 34.0%, +0.7 (−0.1 to 1.6) | 14 / 7 |
| For You, 30 days | 30 | 4.5 → **5.4**, +0.82 (0.44 to 1.23) | 18 / 6 | 24.8% → **26.3%**, +1.5 (0.8 to 2.1) | 24 / 4 |
| Pred mode, 7 days | 23 | 5.1 → **5.4**, +0.35 (0.09 to 0.62) | 13 / 5 | 50.5% → **53.0%**, +2.5 (1.3 to 3.8) | 15 / 5 |
| Pred mode, 30 days | 30 | 5.8 → **6.5**, +0.72 (0.39 to 1.07) | 20 / 6 | 27.1% → **29.0%**, +1.9 (0.9 to 2.9) | 24 / 4 |

**Verdict: they ship, in both** (`TELLING` in `model.ts`). Every group gained in the top 200 in both feeds and both windows but one: For You on 7 days for the three "similar" people who had enough to count, 39.5% → 37.6%.
T's ten were level on 7 days, so a week's gain is less sure than a month's. With both feeds on the new weights, Pred mode still finds more than For You: 4.1 → 5.4 on 7 days (−0.1 to 2.7), 5.4 → 6.5 on 30 (0.3 to 2.0).

`today` in the lab stays For You as it was, so that all these tables compare; `today-telling` is what ships.

**How different are the two feeds?** On the tuning accounts, before U, they shared 41% of the first 20 posts on 7 days and 58% on 30; 44% and 67% of the first 100.

## X: should the feed chase what you just favorited? 2026-12-22
Until now "tonight's mood" (E) had only made-up viewers. The order of real favorites is real, so: on 30 days, tuning accounts, after each favorite lean Pred mode's order toward the last ones (up to 20, newer ones
counting more), and see where the *next* one stands. Those by an artist of the last five are left out: a gallery isn't a mood. 1,114 favorites of 14 people. Without leaning, the next one is in the first 20 9.8% of the time, in the first 100 28.9%.

| Lean | First 20, points | First 100, points |
|---|---|---|
| 0.25 of the range, half after 15 (as in the app, without its caution) | −1.0 (−2.9 to 0.5) | +0.2 (−1.6 to 2.2) |
| 0.5, half after 5 | −1.2 (−3.9 to 0.9) | −0.5 (−2.5 to 1.9) |
| 1, half after 5 | −1.9 (−4.4 to 0.2) | −3.0 (−6.0 to 0.3) |

**No sign it helps, and leaning hard probably hurts.** Shuffling the favorites gives about the same. Favorites do come in runs: one is 2.2 times as like the next as like one 300 later, other artists only. But both are small (0.057 and 0.026 of 1),
and people were searching for a theme then, not scrolling a feed. What someone lingers on in the feed itself is still unmeasured.

**Old posts matter:** at least 52% of favorites were of posts over a week old when favorited, 46% over a month, 28% over a year (tuning accounts; a favorite's date isn't public, so its age is counted from the newest post
favorited before it). For You's default window is a week.

(Both made once, by scripts that aren't kept.)

## Y: older posts mixed in. 2026-12-22
FEED.md step 1. Where do good old posts come from, and how many should there be? (`scripts/pred/old.ts`.) Half of someone's older favorites teach, the other half are looked for among posts over 30 days old, both ways round. Share of the
posts shown that they had favorited, 14 tuning accounts:

| Older posts from | Places 1-20 | 21-50 | 51-100 | 101-200 |
|---|---|---|---|---|
| (new ones, 30 days, for comparison) | 32.7% | 27.0% | 22.4% | 14.0% |
| The best-scored with For You's tags | 29.8% | 21.9% | 16.1% | 11.2% |
| The same tags, score 100 and up, at random | 20.6% | 9.9% | 6.5% | 3.6% |
| The same tags, score 300 and up, at random | 19.3% | 9.8% | 6.5% | 4.8% |
| The 30 artists they favorite most, score 50 and up, at random | 33.6% | 17.8% | 16.9% | 7.9% |
| Anything, score 300 and up, at random | 2.4% | 2.1% | 0.7% | 0.2% |
| **The best-scored and the artists, together** | 29.9% | 25.6% | 22.8% | 15.7% |

Every share from 1 to 5 in ten did about as well as the next in the first 100; more was better further down. **3 in 10 was kept**, the plan's guess, because a feed should stay mostly new and these numbers flatter old posts (below).

**The rule, written before looking:** it ships if the first 200 gain with the whole 90% range above zero on the 30-day list, and the first 20 don't clearly lose on 30 or 7 days. **One look**, at 40 people no old post had been searched for.
Favorites among the first so many, without the mix → with it:

| | People | First 20 | First 50 | First 100 | First 200 |
|---|---|---|---|---|---|
| 30-day list | 40 | 5.6 → 6.0 (−0.0 to +0.9) | 12.6 → 14.1 | 21.8 → 25.7 | 35.2 → **44.4** (+7.0 to +11.4), better for 32, worse for 8 |
| 7-day list (the default) | 33 | 4.1 → 4.7 (+0.2 to +1.0) | 9.3 → 11.6 | 14.9 → 20.7 | 20.1 → **33.8** (+11.5 to +15.9), 32 / 1 |

**Then a leak was found in the test.** The searches were made from all of someone's favorites, the looked-for half too, so artists they liked only in that half were asked for. Also, each old find counted twice, for the half taken out to
teach. Scored again the strictest way (the artists' search leaves out posts by anyone the teaching half wouldn't have picked, and each find counts once):

| | First 20 | First 50 | First 100 | First 200 |
|---|---|---|---|---|
| 30-day list | 5.6 → 5.4 (−0.6 to +0.3) | 12.6 → 12.5 | 21.8 → 22.2 (−0.7 to +1.7) | 35.2 → **38.0** (+1.1 to +4.5), 25 / 12 |
| 7-day list | 4.1 → 4.2 (−0.3 to +0.4) | 9.3 → 10.0 | 14.9 → 17.2 (+1.5 to +3.2) | 20.1 → **27.5** (+5.9 to +8.9), 32 / 1 |

**Verdict: it ships, at 3 in 10.** The truth is between the two tables. The first screens are about as good as before, no better for certain; further down, a week's list has much more to give. The strict count still passes the rule.
Not covered: the tags of the best-scored search came from all favorites in both tables; the lab's old posts were over 30 days old and the app's are over 7; the app gives fewer than 3 in 10 when under 60 old posts were found, added after the look and not measured; and someone may have seen an old post years ago and passed on it, which nobody can know.

## Can "Does looking time help?" tell? 2026-12-22
Tuning accounts 1 to 9, 7 days, one sample, the first 300 posts, 200 coin tosses each. Hidden favorites credited to each side:

| Made-up viewer | Something to compare | With looks : without, there |
|---|---|---|
| Stops at what they'd favorite | 4 of 9 accounts (the other five taught too little) | 19 : 7, 14 : 2, 21 : 5.5, 7 : 2 |
| Stops at random | 0 of 9 | nothing counted |

Crediting shared posts by the coin, as the other comparison does, gave 38.7 : 28.3 for the first of these: the same difference under more noise. About 150 to 295 of the 300 posts were counted there, so the 100 each
that a verdict needs is 200 to 400 posts of scrolling, once looks weigh at all. These viewers are made up to like what they stop at: this shows the test can see an effect, not that there is one.
