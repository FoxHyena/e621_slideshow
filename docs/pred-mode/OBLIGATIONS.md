# Obligations
Each has a test before its slice ships. `—` means not written yet.

| # | Promise | Test |
|---|---|---|
| 1 | `young` posts not rated safe are never a candidate, a twin's post, a training row or a hit | `young.test.ts` (rule); entry points — |
| 2 | No other content rule; blacklist, ratings, media, min score and mutes hold over every source, and mid-feed | — |
| 3 | Off: same queue class, arguments, order and requests as before | — |
| 4 | Off: no `src/pred` chunk is fetched | — |
| 5 | Looks go on sign-out, account change, Clear, and a sign-in without Remember; a late write in any tab doesn't bring them back | — |
| 6 | Without Remember nothing is written; on a share link nothing is recorded | — |
| 7 | No request, URL, share link or console line carries a look, a twin or their number | — |
| 8 | Time counts for one post at a time, only while visible, uncovered and not idle | — |
| 9 | Under 300 ms: no look, no pass, not seen. A grid tile: seen, never a pass | — |
| 10 | Play's own turns record nothing; pausing, going back, zooming, favoriting and skipping do | — |
| 11 | Two tabs keep each other's looks | — |
| 12 | A seen post doesn't return, except one glimpse once | — |
| 13 | Not interested hides at once, teaches, and Undo restores the post, its place and the lesson | — |
| 14 | With no looks and no twins the order is today's | — |
| 15 | You are never your own twin; twins come only from old favorites; at most 65 requests a week, `bg` lane | `twins.test.ts` (self); rest — |
| 16 | At most 2 posts by one artist in any 20 (pinned aside); one per family | — |
| 17 | Mood never moves a post at or above `reached + 2 screens` | — |
| 18 | The window running out goes on into older unseen posts, not when Date was set by hand | — |
| 19 | The scoreboard credits the ranker that placed the post, and says "too early" until the difference is real | — |
| 20 | First load stays within budget | `budgets.spec.ts` |
