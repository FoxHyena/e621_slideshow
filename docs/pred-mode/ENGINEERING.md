# Pred mode: engineering

## The lazy boundary
Eager code is one small file and a few calls into it. Everything else is one chunk, `src/pred/`, fetched only when the
switch is on, someone is signed in to e621 and the sign-in isn't a share link's.

| Where | What |
|---|---|
| `src/state/pred.ts` (eager) | the sink that `useInFront`, `useTilesInView` and `did` call; all do nothing until the chunk listens. `predStore` holds the loaded chunk or null |
| `lib/settings.ts` `SearchSettings.pred?: boolean` | the switch. Missing is off, so old saves need no migration. A device setting, like the rest of Tune |
| `src/pred/index.ts` | the chunk: starts and stops the parts below for one account |
| `src/lib/recommend/pred/*` | pure logic shared with the lab: `young`, `twins`, `stats`, `looks`, `memory`, `model`, `blend`, `mix`, `why`, `mood`, `interleave` |
| `src/pred/queue.ts` `PredQueue extends RecommendedQueue` | pred mode's For You |

`RecommendedQueue` changes only in visibility (`private` to `protected`) and one hook, `rank()`, that the subclass
overrides. ForYou.tsx picks the class; with the switch off it makes the same `RecommendedQueue` from the same arguments.
A feed key gets a `pred` part, so the two never share a list, and `ranked:<user>` saves which one it was.
If the chunk can't load, For You ranks as today.

## Timing a look (`looks.ts`)
One `LookClock` with an injected `now`. Its inputs: which post is in front and on which surface, whether the page is
visible, whether anything covers it, and input. It emits a row when the post changes.

- **Who says what's in front.** Feed: `FeedView`'s existing `noteHere` effect already works out the middle card. Grid:
  every tile fully in view, "seen" only. Viewer, comic reader and Play: their current post. Post page: its post.
  The topmost surface wins: viewer over Play over page over feed. A surface that unmounts says null.
- **Runs** while visible and uncovered (no sheet, no route on top). With no input it counts at most 30 s on a still picture, 60 s on one that moves, or a video played twice.
- **A page left open isn't a look.** After 2 minutes with no input (or the page hidden after the 30 or 60 s above: a phone locking itself) none of the time since the last input counts, and the row says `away`. Such a row is never a
  pass, and doesn't move how long a long look is. What came before or after still counts, and so does anything you did there. Someone who looks on that long without a touch isn't told from someone who left: it says nothing, not something wrong.
- **Under 300 ms** nothing is recorded. **Play** records no time at all, only what was done.
- A look of one post split by a sheet or a hidden page is one row: it closes when another post comes in front.
- **Video:** watched seconds over length, capped at 2.
- **What was done there counts beside the time** (`likedBy`, 0 to 1). A zoom, a pause, going back, visiting the artist, a favorite, a save or a share: 1, however short the look. **Opening it full screen: half**, once they
  stayed 3 seconds, and a whole one at a long look. Left sooner, it says nothing, and so does scrolling on from it in the feed. Full screen shows a moment before its post does: the feed's look waits, clock stopped, to hear which it was.
- **A favorite taken back** comes off the looks that had it. It isn't a pass.

## Storage (`src/pred/log.ts`)
IndexedDB, two records per account, so a write stays small:

- `pred:<user>`: what's kept (`memory.ts` `Kept`): looks (newest 5,000, 180 days), their posts' features, `seen` (newest 20,000), `no` and `yes` (Not interested; saved or shared; newest 1,000 each).
- `predNews:<user>`: what came since, `{ epoch, looks, feats, no, yes }`. A flush adds to this one only, every 5 s at most and when the page hides. It is
  folded into the first when the log starts, and past 300 looks.
- `twins:<user>`: who has your taste, how alike, and the posts at least two of them have.
- `predTaste:<user>`: Pred mode's own fit, made from the favorites and from the looks, so a visit needn't make it again.

**`bigStorage.update(keys, fn)`** reads, decides and writes inside one readwrite transaction. IndexedDB runs those one at a time across tabs, so
two tabs keep each other's looks with no Web Lock (which plain http on the phone link hasn't got).

**Nothing comes back after a purge.** `epoch` is a random id, made only when the log starts or on Clear. A flush whose news record is missing, or has
another epoch, is dropped. The log starts only while the device's saved sign-in is this account's.

**Who it belongs to.** `pred-owner` (localStorage) holds the account's name as e621 spells it. `storage.purgePred()` deletes that owner's records, whoever is
signed in or how they typed it: on sign-out (after `creds` is gone), an account change, a sign-in without Remember, and any sign-in under another name. If
the delete fails, `pred-gone` stays and the next launch tries again. A key e621 refuses keeps them, as it keeps the favorites read: it's usually the
same person with a new key. Settings shows Clear while anything is kept, signed in or not.

Without Remember: memory only, and no twins.

## Ranking
**Learning (§3's rule).** The profile, its counts, the search tags, the reasons and the fit are built a second time for Pred mode, from the stored
favorites' features and the comparison sample, both without what `isExcludedFeatures` names. Today's own are never used and never changed. Tags are weighed as For You weighs them, by how telling they are
(`TELLING` in `src/lib/recommend/model.ts`; LAB.md T and U). A fit kept from before that lacks `telling`, and is made again in both.

1. `RecommendedQueue` finds candidates. `PredQueue` overrides `add` to leave out §3's posts, seen ones and the "no"s. Not the filter's `skip`: that counts
   as snoozed, and the registry drops such a feed on any snooze.
2. Twins' posts: the voted ids are asked for as `id:` lists with the main search's own rating, score and date terms, then go through the same filter,
   mutes and favorites. They need no tag match. This is the only way they come in, so no filter is skipped.
3. Score (`blend.ts`): taste, quality, twins and what the looks taught, each with its weight in `BLEND`. **Quality counts a share of Tune's Taste ↔ Popular** (`POPULAR`): a quarter in a week's posts, half when older ones
   are among them (LAB.md W). **A twin counts only with company**: nothing for a post one
   of them has, full at six (LAB.md D). **And only as far as they've been right about you** (`twinTrust`): the share of what they agree on that is already a favorite of
   yours, from before the last week, the favorites they were found by left out: 5% or less, nothing (and nothing is asked for); 25%, all. **Looks have to earn it**: their weight grows with how many there are, times how
   well the fit from one half of them foretells the other half (AUC 0.52: nothing, 0.6: all). Someone who stops at anything teaches nothing. A "Not interested" always counts.
   **A saved or shared post teaches the favorites' fit** as one more favorite (`fitFavorites`), once if it is a favorite too, some seconds after. It asks for no Update ranking.
   **Who made it** (`ARTIST`): +0.2 for an artist you follow, -0.3 for one you snoozed while that lasts, read from the app's own lists as the ranking is made. Guesses: follows are private, so the lab can't test them.
   **Older posts are scored apart** (LAB.md Y). Two more searches (`old.ts`), for posts from before the last 7 days: the best-scored with For You's tags, and others at random by the artists favorited most. Two pages each, up to six while
   fewer than 150 of what a search brought are new to you. One that fails brings nothing. They have their own ranks for taste and popularity, then `weave` puts three in every ten (fewer when under 60 were found). Not when Date was set by hand, and never in For You's
   side of a comparison. Mood moves an older post by the value of the new one before it, so the share holds.
4. `mix.ts` arranges the order: two posts by one artist in any 20 (which holds a picture's versions to two as well), and one post in 20 a try from the first 500, none in the first 20. The list is published whole,
   once. After that only `mood.ts` may reorder, past `reached + 2 screens`; `reached(index, screen)` says how much a screen holds and the queue keeps the
   maximum. A reorder raises `moved`, so the saved ranking follows it.
5. **Older posts.** `RecommendedQueue` gets `complete` (the search ended and is in order; the same as `exhausted` there). ForYou.tsx asks `complete` whether
   there's a list to show, so a `PredQueue` can be ranked and still have more to come. Each older stretch of weeks is a `PredQueue` of its own inside the first. No line marks where they begin: old and new are mixed from the start.
6. **Reasons** (`why.ts`): a post is marked as brought by twins, as a try, or by what you stop at, when that added most to its value. No mark means its tags.

**Visits.** `Choice.opened` says when the visit began. Its rankings share one view and one reading place (`viewKey`, `anchorKey`). On a new one (`sameVisit`: 30 minutes since the last look; or For You out of sight that long) the saved ids less
what's done (`unseen`, at least 10 of them, at most a week old) are played back, and a ranking is made beside them. It takes over with `PredQueue.follow(head)`: the head is every post up to two screens past the furthest reached; the rest is
the new ranking, less the head and what has been seen since it began. Tune's changes rank again the same way (`tunedSince`). New favorites wait for the next visit, so a night of hearts doesn't mean a night of searches.

**When it's ready.** `Choice` carries `pred`, so the switch moves nothing until Update ranking (the only time Pred mode shows it). With it on, `canRank` waits for the chunk and the log, at most
3 s; after that it ranks as today. The staleness inputs name `pred` only when it's on, so a ranking saved before isn't stale.

**A reload.** `RankedList` also keeps each pick's source, saved again after a removal. A Pred ranking is restored in its order (it waits up to 12 s for the chunk), by an `IdListQueue` that leaves
out the "no"s and §3's posts. Older posts, mood and new scoring wait for the next ranking.

**Fits** run in a Web Worker the chunk makes (`fits.ts`; its work is in `runFit.ts`, because a worker that imports its maker hangs the production build). `learn.ts` gains a weight per example; without one its result is bit for bit today's.

## Twins (`src/pred/twinSync.ts`)
In the `bg` lane, resumable, only with Remember. **Who** they are is found weekly: up to 5 pages of older favorites (seeds need a favorite count, which the app
doesn't keep) and 40 seeds. **What** they favorited is read daily: 25 lists. A ranking adds 1 or 2 `id:` pages. Kept: twin ids, likeness, and the posts at
least two of them have, with how many; and, until a round is done, how far it got (a day at most), so a short visit isn't lost. A failed round waits 15 minutes, then
longer each time. Names are never read. A failed or hidden list is skipped. For You never waits for it.

## Tonight's mood (`mood.ts`, `src/pred/tonight.ts`)
This visit's looks, in memory only, the newest 150 of the last 45 minutes. After every 4 looks, at most every 8 seconds, the part of the list two screens below
the furthest seen is put in order again: what ranked each post, plus at most ±0.125 for how its tags did tonight, fading by half every 15 looks. The mix's
artist cap goes on across the join. The first 20 posts never move, and someone whose looks are known to foretell nothing gets no mood from them: only what they said on purpose (a favorite, a save, a share, Not interested) counts, whole. A Clear or sign-out forgets it. Off while the two rankings are compared.

## The scoreboard (`interleave.ts`)
`search.predCompare`, off. A ranking is then a team draft of Pred mode's order and plain For You's: each round a coin says who picks first, each adds its best
post not in yet. Each look keeps who placed its post (`Look.by`), and `RankedList.teams` keeps it over a reload. A post counts once, for whoever placed it when
it was first seen. Posts one side
adds after the other has run out are nobody's. Nothing is said before 100 posts each and 12 favorites, then only at 20 to 1 evidence (a running Bayes factor), which
stays honest however often it is looked at. "Plain For You" is today's formula on Pred mode's own fit.

`predCompare: "looks"` is the other comparison: Pred mode against itself without what the looks taught (`arrange(…, null)`; "Not interested" teaches the same fit, so it is left
out too, though the hidden posts stay hidden). The two orders are nearly the same, so a post both would add next is nobody's (`apart`), and only where they differ is anything counted. With nothing
learned the orders are one and nothing is. Its picks are `looks` and `blind`, apart from `pred` and `today` in the same log. A favorite counts only from the look that placed the post on.

## Which posts were in front
- Feed: an effect of its own in FeedView, from the middle card, with a cleanup, e621 posts only. (`noteHere` says null at the top of the list.)
- Grid: `GridSeen`, a first-in-view time per tile; a tile fully in view for 1 s was seen.

## Budgets
First load holds at 210 KB (234 KB with Inkbunny). The door is under 0.5 KB. Pred work after a ranking: under 50 ms per
task on a mid phone; the log write under 10 ms.
The chunk starts after the first pictures (`afterFirstPictures`). A marker string in the chunk lets a test assert that nothing loaded with the switch off contains it.
