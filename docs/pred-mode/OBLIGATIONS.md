# Obligations
Each has a test before its slice ships. `—` means not written yet.

| # | Promise | Test |
|---|---|---|
| 1 | `young` posts not rated safe are never a candidate, a twin's post, a training row or a hit | `young.test.ts` (rule); `queue.test.ts` "leaves out what was seen…", "played back from its ids…"; `twinSync.test.ts` "come from old favorites…"; `model.test.ts` "count no young favorite…", "skip looks at young posts"; `log.test.ts` "never notes a post…" |
| 2 | No other content rule; blacklist, ratings, media, min score and mutes hold over every source, and mid-feed | `young.test.ts` "adds no other content rule"; `queue.test.ts` "asks for twins' posts… every filter", "the older ones follow a blacklist line…"; `pred.spec` twins |
| 3 | Off: same queue class, arguments, order and requests as before | `foryou.spec`, `foryou-*.spec` unchanged and passing; `queue.test.ts` "asks the same and orders the same" |
| 4 | Off: no `src/pred` chunk is fetched | `pred.spec` "off: none of its code is fetched…" |
| 5 | Looks go on sign-out, account change, Clear, and a sign-in without Remember; a late write in any tab doesn't bring them back | `log.test.ts` (sign-out, Clear, another account, refused delete); `taste.test.ts`; `twinSync.test.ts` "a sign-out or Clear while it asks…"; `pred.spec` "a sign-out deletes it all…" |
| 6 | Without Remember nothing is written; on a share link nothing is recorded | `log.test.ts` and `taste.test.ts` "without Remember"; `pred.spec` "a visit by share link…" |
| 7 | No request, URL or share link carries a look or a twin (a twin's id goes to e621 only to read their public favorites); none is logged | `pred.spec` "…no request ever carries it"; `pred.spec` "a long scroll…" (console) |
| 8 | Time counts for one post at a time, only while visible, uncovered and not idle | `looks.test.ts` |
| 9 | Under 300 ms: no look, no pass, not seen. A grid tile: seen, never a pass | `looks.test.ts` "a fling is not a look", "a fling through the grid…", "a grid tile never is" |
| 10 | Play's own turns record nothing; pausing, going back, zooming, favoriting and skipping do | `looks.test.ts` "Play turning by itself…"; `pred.spec` the same |
| 11 | Two tabs keep each other's looks | `log.test.ts` "two tabs…"; `memory.test.ts` |
| 12 | A seen post isn't in the next ranking, except one glimpse once | `memory.test.ts` "a seen post is done with…"; `pred.spec` "looks are kept…" |
| 13 | Not interested hides at once, teaches, and Undo restores the post, its place and the lesson | `queue.test.ts` "takes a post out…"; `tonight.test.ts`; `pred.spec` "Not interested…", "…is in Post info too"; `queue.test.ts` "Undo doesn't put back what a blacklist line…" |
| 14 | With no looks and no twins the score is today's with popularity at its share; the mix differs too | `blend.test.ts` "is today's order without twins"; `queue.test.ts` |
| 15 | You are never your own twin; twins come only from old favorites; at most 45 requests a week to find them and 25 a day for their lists, `bg` lane | `twins.test.ts`; `twinSync.test.ts` "asks at most 45 times…", "are kept…", "a round that fails waits…", "another tab…" |
| 16 | At most 2 posts by one artist in any 20 (pinned aside) | `mix.test.ts`; `queue.test.ts` "no more than two in twenty…" |
| 17 | Mood never moves a post at or above `reached + 2 screens` | `queue.test.ts` "moves nothing at or above two screens…"; `pred.spec` "what you stop at tonight…" |
| 18 | The window running out goes on into older unseen posts, not when Date was set by hand | `queue.test.ts` "goes on into older posts…"; `pred.spec` "good posts of any age are mixed in…" |
| 19 | The scoreboard credits the ranker that placed the post, and says "too early" until the difference is real | `interleave.test.ts` (also "two alike are called ahead in fewer than 1 night in 20"); `queue.test.ts` "weaves in plain For You's picks…"; `pred.spec` "compare…" |
| 20 | First load stays within budget | `budgets.spec.ts` |
| 21 | A log write takes under 10 ms, and no Pred task runs over 50 ms on a phone | `memory.test.ts` "adding to a full log stays quick"; `mix.test.ts` "stays quick when a few artists…"; `pred.spec` "a long scroll…" (no task over 50 ms) |
| 22 | Dev mode: hidden until found, no part of any ranking, and its parts add up to the score a post was ranked by | `dev.spec`; `dev/explain.test.ts` |
