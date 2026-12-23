# Reviews

## 2026-12-22 — Phase 2, UX round 1 (12 findings)
Fixed in UX.md: privacy copy that left out the requests to e621 (1); Not interested's words, its place in Post info, a way to show hidden posts
again (2); a restored list keeps its order, grid tiles need a second in view (3); reasons that name what really counted, marks only for taste (5);
the switch says it times you and that turning it off stops that, a way in from ⋯ (6); scoreboard words (7); first night, twins, Clear, storage (8);
Clear says what comes back (9); "posts remembered", no "looks" (10); "Older posts" (11); one spelling (12).

Declined:
- 2, a stub that keeps the hidden card's height: blacklisting from the same menu already removes a card with the first one in view held still
  (FeedView `keep`). Two behaviors for hiding from one menu would be the surprise.
- 3, seen posts sink instead of leaving, and "Show seen posts again": repeats are what this mode is for removing. Clear brings them back.
- 4, a reason line and "Forget tonight" for the mood: decided when E is built, if the lab keeps it.
- 8, a disabled switch when storage is off: it still works for the visit, and the line says so.

## 2026-12-22 — Phase 2, engineering round 1 (12 findings, 5 re-checked in the code before changing anything)
All fixed in ENGINEERING.md: §3's rule reached only candidates, not the profile and fit (1); a late write could undo a sign-out, and the order of sign-out was
stated wrong (2); older posts would have replaced the feed with the loader (4); a restored ranking lost Not interested and sources (5); twins' posts skipped rating,
score and date (6); the twins budget left out reading favorites for seeds (7); ranking before the chunk or log was in (8); looks had no features to
learn from, and one big record rewritten every 5 s (9); grid tiles need their own time (10); fits off the main thread (11); mood, Undo, mutes and "no chunk" had
no mechanism (12).
Partly: exits that never purge (3). Owner's name, spelling and retry: taken. A refused key keeps the data, as it keeps the favorites read; another name's
sign-in deletes it, and Clear is there signed out too.

## Code review 1: slices A and B (2026-12-22, fresh reviewer, on dc01a16)
Nine findings, none with the switch off; all taken.

| # | Finding | What was done |
|---|---|---|
| 1 | Every look redid work growing with the square of the log | `longLimits` pushes in place; looks go into the store together, every 5 s |
| 2 | A "Not interested" during a refresh came back with the new list | The queue reads the "no"s live, and every list of the visit drops the post |
| 3 | A restored list could show a post tagged `young` since | `PredListQueue` filters what comes back |
| 4 | Another tab's Clear went unnoticed until the next write | `log.check()` on coming back to the tab |
| 5 | A replaced watcher could silence the new one | `listen` answers its own un-listen |
| 6 | Hiding the page split a look in two | The look so far is told, and its later telling replaces it |
| 7 | The first render didn't know the switch was on; a chunk that failed said "Pred mode off" | For You reads the switch itself; no pill for a failed chunk |
| 8 | A name typed with a space kept nothing | Compared as e621 reads it |
| 9 | Grid tiles told once a visit; without storage, "cleared" on every load | Told again once the grid went; no epoch when nothing is kept |

Found by our own tests on the way: "long" was strictly above the limit, so someone who replays most videos to the cap never had a long look.

## Code review 2: the whole feature (2026-12-22, fresh reviewer, on 52f4a59)
Ten findings; all taken.

| # | Finding | What was done |
|---|---|---|
| 1 | The mix looked at every held post at every step: seconds when a few artists fill the list | Held posts wait by artist, and only heads are looked at. The same order as the plain rule on 60 random lists; 8,000 posts in under 0.4 s |
| 2 | The scoreboard credited by the oldest list holding the post | By the list on show, remembered for the look that leaving ends |
| 3 | Moving Taste or popular wiped older chapters' marks, and never reached them | They are taken in again, and re-sorted too |
| 4 | A twins round started over after any failure, every 30 min | Kept every 5 requests, goes on where it stopped, waits longer after each failure; another tab's round isn't repeated |
| 5 | After Clear the next ranking still had the twins' votes | Votes count only from the same epoch |
| 6 | The scoreboard's test was looked at again and again, so luck would cross it | A running Bayes factor of 20 to 1; posts with no counterpart on the other side are nobody's |
| 7 | Undo could bring back what a newer blacklist line hides | The rules are asked again |
| 8 | One request could go out after a switch-off during start | Twins start only if still wanted |
| 9 | A restored list knew only the "no"s from when it was made | Asked at every batch |
| 10 | `goOn` could stay loading after an error; mood cost over the whole list | It always ends; mood judges the next 500 |

"Plain For You" on the scoreboard is today's formula on Pred mode's own fit, which leaves out `young` posts not rated safe. That is the fair comparison: same posts, two orders.

## UX review 2: on screen, 375 and 1280 (2026-12-22, fresh reviewer, 27 screenshots)
Ten findings; nine taken.

| # | Finding | What was done |
|---|---|---|
| 1 | The privacy promise was cut off on phones | The line wraps; Compare's too |
| 2 | Clear's question was cut off, and its yes sat under the first tap | A row of its own, over Keep it and Clear it |
| 3 | No "Not interested" in Post info | Added, for the viewer and Play |
| 4 | Compare came in late and pushed the page down | There from the start |
| 5 | The note was far from its switch, and stopped saying what is asked of e621 once on | Own group, one note for both |
| 6 | Clear said nothing to a screen reader and dropped the focus | An alert; the focus goes to the count |
| 7 | Clear and Keep were 36 px tall | 44 |
| 8 | ⋯ › Pred mode didn't say what it is | "On, in Tune" |
| 9 | "Picks" was never explained | "posts from Pred mode" |
| 10 | The toast wraps to two lines | Left: the reviewer agreed |

## Code review 3 (2026-12-22, fresh reviewer, on 96efc21)
Nothing serious. Three fixed: a favorite made just before leaving For You wasn't credited; a twins request could go out after a switch-off; an open database reader was left behind.
Writing a full log took 12 ms; now 2.5.

## Method and privacy review (2026-12-22, fresh reviewer, on 96efc21)
No leak found, and no account, id, key or art in the diff. Ten findings, all taken:

| # | Finding | What was done |
|---|---|---|
| 1 | A held-out account could be scored without leaving a trace | Refused without `--held` and a reason; one look per part, logged |
| 2 | "Proven" was said of the tuning accounts | They now "decide nothing", in the scorer and in LAB.md |
| 3 | The made-up viewers' looks come from the favorites they're scored on | Said so: mechanics only |
| 4 | "Noise" is the comparison sample's, not the people's | Said so in LAB.md |
| 5 | Accounts share posts and come from one kind of person | The claim is only about active people who favorite a lot |
| 6 | The lab asked for more twins' posts than the app does | The same limits in both |
| 7 | The scoreboard's promise treats favorites as independent, and mood is off while comparing | "Roughly", in DECISIONS.md; Tune compares the two orders only |
| 8 | The note didn't say e621 is asked while signed in, or for what else they favorited | It does |
| 9 | Clear left the saved ranking | Deleted too |
| 10 | The control for held-out accounts always used the same person's twins | Another for each |

## The walk (2026-12-22, scripted, 375 and 1280, screenshots looked at)
No jumps, no console errors, no slow task over 82 ms. Six findings:

| # | Finding | What was done |
|---|---|---|
| 1 | Update ranking shows right after switching on, over the first card | As designed: the switch moves nothing by itself, and the pill sits where it does for any change in Tune |
| 2 | In Play on a phone, the toast covers the info and tune buttons for a few seconds | Left: every toast in Play sits there. Worth its own fix |
| 3 | Keep it and Escape dropped the focus on Clear's question | It goes back to Clear |
| 4 | Another account found Pred mode on | A sign-out, or another account, turns it off |
| 5 | A reason named a tag that's on every post | A second tag is named only when it counts at least half as much |
| 6 | UX.md didn't match the words on screen | It does |

Its three weakest things: it takes long to say anything (the comparison needs 100 posts each: fewer would name winners by luck); the learning is invisible (Post info and the count in
Settings are the only signs); and Update ranking is by hand (the owner's rule: nothing moves by itself).

## Feed review (2026-12-22, fresh reader, blind: 60 picks each for tuning accounts 2, 7 and 12, 7 days)
**A tie.** It leaned to plain For You for 2 and 12 and to Pred mode for 7, about 60 to 40 each time. The two shared 54 of 60 posts for each of them: with no looks yet, Pred mode is
For You with another order at the top. It checked out that no artist has more than two in Pred mode's first 20. Both lists had posts far from the stated taste (13 to 19 of 60) and
many versions of a picture, in about equal numbers. So on the first night nobody should expect to see a difference; what looks add is still unknown.

## Final code review (2026-12-22, fresh reviewer, on 36812e3)
No crash, no leak, no request with the switch off. Six findings, all taken:

| # | Finding | What was done |
|---|---|---|
| 1 | A one-time look could be spent while accounts were missing | Refused unless every account of the set is in, whole |
| 2 | Twins saved by an earlier version still counted the favorites they were found by, which inflates their trust | Those records are dropped; tested, also when only the lists are read again |
| 3 | Someone without Remember closes the tab, the next person signs in: Pred mode was still on | On only for who turned it on; kept through a key e621 refused |
| 4 | The app judged twins on this week's posts too, the lab only on earlier ones | The app leaves the last week out as well; what still differs is in LAB.md |
| 5 | Escape on Clear's question did nothing until Tab was pressed | The focus starts on Keep it |
| 6 | No test that twins without trust are never asked for; the browser test passed by a hair | Tested; the browser test has twice the evidence |

## Found by building it (2026-12-22)
The production build never finished: the worker imported the file that makes it, which Turbopack (Next 16.4.6) can't get out of. The dev server and every test were fine with it. What the worker does
is now in a file of its own, `runFit.ts`. The build passes, the budgets hold (206.7 KB of 210, 230.7 of 234 with Inkbunny), and `pred.spec` passes on the production build.

## The looks comparison (2026-12-22, fresh reviewer)
Nothing serious in the app; plain For You's comparison is as it was. Taken:

| # | Finding | What was done |
|---|---|---|
| 1 | The lab's list of who is wholly in was deleted at a start and lost by a stop | Written account by account |
| 2 | A favorite made in one comparison could count for the other if the post came back | Counts only from the look that placed it on; tested |
| 3 | `--named` or `--similar` without a question scored the tuning accounts | Refused |
| 4 | "Looking time helps" claims more than was measured | "You favorite more with it" |
| 5 | Older posts and a reload weren't tested for it | Tested |

Left: an artist can pass the cap where two lists meet (as before, on both sides alike), and a comparison that stays at "Too early to tell" doesn't say why; the counts beside it do.

## Dev mode (2026-12-22, fresh reviewer)
Nothing for anyone who hasn't found it, but for the last. Taken:

| # | Finding | What was done |
|---|---|---|
| 1 | After a post was dismissed, "by score alone" still counted it: the new first said 6 | Only posts still in the list are counted; tested on both queues |
| 2 | Plain For You's numbers were kept by queue only, so posts found later had none of their own | Made again when the list has posts they don't know; what was ranked keeps the numbers it was ranked by |
| 3 | Maps of thousands of tags built again for every card, the panel sorting them at every render | Once for each fit and each state of the list; a tile reads only its place and score |
| 4 | With dev mode off every card drew again when the list changed | It follows the list only once it's on |

Left: the version in Settings can only be tapped, not reached by keyboard. The mark is a button.

## Popularity's share (2026-12-22, fresh reviewer)
One finding in the app, taken: the share was worked out again whenever Tune's slider moved, so a week's list re-sorted days later jumped to the older posts' share. It goes by when the list was searched now; tested.
In the docs: the week's figure is of 23 people, not 30; "the biggest gain so far" was wrong for the first 20 of a month; a README row said more than was tried. In the lab, looks and mood are to be set against `pred-100`.
Checked and right: plain For You is untouched, and the weight learned per person sees none of the week it is judged by.

## Dev mode's tag numbers, and tags weighed by how telling they are, 2026-12-22
By a reviewer who hadn't seen the work. The learner without the new options, the stored tastes and the switch were found sound.

1. **Fixed:** in a feed that isn't ranked, a tag's number was set against the posts loaded when it was first shown, and stayed so as the feed grew.
2. **Fixed:** with Filter artists on, who drew a post counted among what it has or lacks, though the score had left them out.
3. **Fixed:** LAB.md said "not worse on either" of a result whose range spans zero, and gave counts without saying they were made once by a script that isn't kept.
4. **No change:** the test that upload tags are left out can't also tell whether tags are weighed right. Its other two lines do: they were seen to fail with the weighing taken out.

## The same tag weights in For You, 2026-12-22
By a reviewer who hadn't seen the work. Pred mode's stored tastes, few or no favorites, pins, reasons on cards and cancelling were found sound.

1. **Fixed:** on the first visit after the update, For You ranked by the fit kept from before, and its cards gave the new one's reasons. It now waits for the new fit, for as long as it already waits for one after new favorites, and then ranks by the old.
2. **Fixed with it:** offline, or when the sample can't be read, the old fit goes on being used. It ranks better than none; the next sync that works makes it again.
3. **No change:** a ranking saved in the last 30 minutes is still played back in its old order. It counts as out of date for the next one.
4. **No change:** suggested artists are ordered by the new weights too. They keep to the same range (0.5 to 1.5 times).

## Older posts mixed in, 2026-12-22
By a reviewer who hadn't seen the work. Plain For You, Tune's settings for the older posts, the saved ranking and the comparisons were found sound.

1. **Fixed:** dev mode's "By score alone" gave a post's place after the mixing. New and older posts are scored apart, so each now has its place among its own.
2. **Fixed:** Tune's picture still said the search covers the last 7 days, and an empty list said a wider Date would help.
3. **Fixed:** a handful of older posts took three places in ten whatever they were. Under 60 found, they get less.
4. **Fixed:** docs that told of the old divider, and tests that would have passed with no older posts at all.
5. **No change:** the search's progress counts all six pages an older search may take, then jumps when it needs two.
6. **No change:** a pinned artist you never favorited isn't searched for older posts. For You's own search does ask for them.

## Every opening starts new, and pages left open, 2026-12-22
By a reviewer who hadn't seen the work. Rerank loops, feed keys and disposal, sign-out, Remember off and the reading place were found sound.

1. **Fixed:** a post the page was left open on, and nobody looked at, was kept as seen, so it never came back. Under 0.3 s of real looking it is no look at all now.
2. **Fixed:** half an hour on other screens (an artist, a post) counted as being away, though you were looking at posts there. It goes by the last look too.
3. **Fixed:** a reload before the first look was kept began a new visit. What was opened or ranked in the last 30 minutes goes on.
4. **Fixed:** a failed replay dropped plain For You's ranking under way; the pin message in the player promised too much.
5. **Not so:** posts carried over can't come again with the older stretches: those leave out everything in the list.
6. **Tested, no change:** while comparing, what you'd come near before the comparison is nobody's pick. The rest stays within a few posts of even.
7. **No change:** 40 seconds on a still picture and then straight to another app looks the same as a phone locking itself, so it says nothing. A favorite or a tap there still counts.
8. **Found on the way:** a list saved before Pred mode had loaded kept the old button after a reload. It ranks again by itself.

## Dev mode's scores after a reload, 2026-12-22
By a reviewer who hadn't seen the work. No rerank loop, and dev mode never changes an order.

1. **Fixed:** when a ranking found nothing new, posts carried over from this week were scored as old ones.
2. **As meant:** a carried post from before the window counts as old when Tune's slider sorts the list again. Before, one of them made the whole week's popularity count as an older list's.
3. **No change:** a carried post is scored among the posts now in the list, so it can be a hair off from the score it had.
4. **No change:** with dev mode on, a pull within 10 minutes ranks again too. The scores need it.

## The sparkle tags, 2026-12-22
By a reviewer who hadn't seen the work. The order of the posts is untouched.

1. **Fixed:** a search that failed and then went on kept the marks made from e621's own counts. They are made again once the list is whole.
2. **Fixed:** a damaged saved list could have stopped For You from opening. What can't be read is left out.
3. **Fixed:** at most 300 tags' shares are kept with a saved list, so it stays small.
4. **No change:** a list saved before this goes by e621's counts until it's ranked again.

## Follows, saves, shares and opens, 2026-12-22
By a reviewer who hadn't seen the work.

1. **Fixed:** a favorite taken back after a glance became a pass. Now it says nothing; a long look is still one.
2. **Fixed:** a save or share of a post that isn't in front didn't reach tonight's mood. It does, once.
3. **Fixed:** after Clear, what saves had taught stayed in memory until the next fit. It goes at once.
4. **No change:** who you follow is asked for before the ranking's searches, so the first list has it. A browser test holds that.
5. **Found on the way:** opening a post was mostly not noticed: full screen shows a moment before its post does. The feed's look now waits to hear.
