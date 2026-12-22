# Pred mode: engineering

## The lazy boundary
Eager code is one small file and a few calls into it. Everything else is one chunk, `src/pred/`, fetched only when the
switch is on, someone is signed in to e621 and the sign-in isn't a share link's.

| Where | What |
|---|---|
| `src/state/predDoor.ts` (eager) | the sink `looking(surface, post, n)` and `did(what, post)` call; both do nothing until the chunk installs one. `usePred()` gives the loaded chunk or null |
| `lib/settings.ts` `SearchSettings.pred?: boolean` | the switch. Missing is off, so old saves need no migration. A device setting, like the rest of Tune |
| `src/pred/index.ts` | the chunk: starts and stops the parts below for one account |
| `src/lib/recommend/pred/*` | pure logic shared with the lab: `young`, `twins`, `stats`, `looks`, `rank`, `mix`, `mood`, `interleave` |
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
- **Runs** while visible, uncovered (no sheet, no route on top) and, on a still picture, for 30 s after the last input.
- **Under 300 ms** nothing is recorded. **Play** records no time at all, only what was done.
- A look of one post split by a sheet or a hidden page is one row: it closes when another post comes in front.
- **Video:** watched seconds over length, capped at 2.

## Storage (`src/pred/log.ts`)
IndexedDB, two records per account, so a write stays small:

- `pred:<user>`: what's kept (`memory.ts` `Kept`): looks (newest 5,000, 180 days), their posts' features, `seen` (newest 20,000), `no` (newest 1,000).
- `predNews:<user>`: what came since, `{ epoch, looks, feats, no }`. A flush adds to this one only, every 5 s at most and when the page hides. It is
  folded into the first when the log starts, and past 300 looks.
- `twins:<user>`.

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
favorites' features and the comparison sample, both without what `isExcludedFeatures` names. Today's own are never used and never changed.

1. `RecommendedQueue` finds candidates. `PredQueue` overrides `add` to leave out §3's posts, seen ones and the "no"s. Not the filter's `skip`: that counts
   as snoozed, and the registry drops such a feed on any snooze.
2. Twins' posts: the voted ids are asked for as `id:` lists with the main search's own rating, score and date terms, then go through the same filter,
   mutes and favorites. They need no tag match. This is the only way they come in, so no filter is skipped.
3. Score: taste, quality, twins and what the looks taught, each with its weight in `rank.ts` `BLEND`. The looks' weight grows from 0 at 0 looks to full at
   300 *(start)*.
4. `mix.ts` arranges the order. The list is published whole, once. After that only `mood.ts` may reorder, past `reached + 2 screens`; `reached(index, span)`
   says how much a screen holds and the queue keeps the maximum.
5. **Older posts.** `RecommendedQueue` gets `ranked` (the same as `exhausted` there). ForYou.tsx asks `ranked` whether there's a list to show, so a `PredQueue`
   can be ranked and still have more to come.

**When it's ready.** `Choice` carries `pred`, so the switch moves nothing until Update ranking. With it on, `canRank` waits for the chunk and the log, at most
3 s; after that it ranks as today. The staleness inputs name `pred` only when it's on, so a ranking saved before isn't stale.

**A reload.** `RankedList` also keeps each pick's source, saved again after a removal. A Pred ranking is restored in its order, by an `IdListQueue` that leaves
out the "no"s and §3's posts. Older posts, mood and new scoring wait for the next ranking.

**Fits** run in a Web Worker the chunk makes. `learn.ts` gains a weight per example; without one its result is bit for bit today's.

## Twins (`src/pred/twinSync.ts`)
In the `bg` lane, weekly, resumable, only with Remember. Seeds need a favorite count, which the app doesn't keep, so one week's run is: up to 5 pages of older
favorites, 40 seeds, 25 people, and 1 or 2 `id:` pages per ranking: about 72. Kept: twin ids, likeness, and post ids with their votes. Names are never
read. A failed or hidden list is skipped. For You never waits for it.

## Which posts were in front
- Feed: an effect of its own in FeedView, from the middle card, with a cleanup, e621 posts only. (`noteHere` says null at the top of the list.)
- Grid: `GridSeen`, a first-in-view time per tile; a tile fully in view for 1 s was seen.

## Budgets
First load holds at 210 KB (234 KB with Inkbunny). The door is under 0.5 KB. Pred work after a ranking: under 50 ms per
task on a mid phone; the log write under 10 ms.
The chunk starts after the first pictures (`afterFirstPictures`). A marker string in the chunk lets a test assert that nothing loaded with the switch off contains it.
