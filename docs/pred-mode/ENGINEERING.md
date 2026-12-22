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
IndexedDB keys `looks:<user>` and `twins:<user>`; both are deleted in `storage.purgeAccount`, which sign-out, an account
change and a sign-in without Remember already call.

- `looks:<user>`: `{ v: 1, looks: Look[] (newest 5,000, 180 days), seen: { [id]: [last ms, times, best share] }, no: { [id]: { at, feats } } }`.
- Without Remember: memory only. The module never touches IndexedDB then.
- **Writes** are deltas: held in memory, written every 5 s at most and when the page hides. Under a Web Lock the record is
  read, the delta applied, and it is written back, so two tabs don't lose each other's looks. Without locks, last write wins.
- **No write after a purge.** Each write first checks, inside the lock, that `creds` on this device still names this account.
  Sign-out removes `creds` before the purge, so a late write in this tab or another is dropped. Clear bumps
  `epoch` in the record; a delta made under an older epoch is dropped.

## Ranking (`rank.ts`)
1. `RecommendedQueue` finds candidates exactly as today. Twins' posts inside the window join them (`acceptPost` with the
   same media, rating, score and blacklist filters, muted tags out, favorites out, §3's rule out).
2. Score: today's taste percentile and quality percentile, plus twins, plus what the looks taught, each with its weight in
   `rank.ts` `BLEND`. The looks' weight grows from 0 at 0 looks to full at 300 *(start)*: with none, the order is
   today's plus twins.
3. Seen posts leave the list, except one that was glimpsed (under a second, once), which may come back once.
4. `mix.ts` arranges the order: artist cap, one per family, exploration.
5. The list is published whole, once. After that only `mood.ts` may reorder, and only past `reached + ahead`.

The looks' fit runs off the main thread's critical path: `learnWeightsAsync` already yields every 10 iterations.

## Twins (`src/pred/twinSync.ts`)
In the `bg` lane, weekly, resumable: the seeds' favoriters, then each twin's newest page. Kept: twin ids, likeness and post
ids with their votes. Names are never read into the app. A failed or hidden list is skipped. For You never waits for
twins: a ranking uses the votes on hand, and the next one has more.

## Budgets
First load holds at 210 KB (234 KB with Inkbunny). The door is under 0.5 KB. Pred work after a ranking: under 50 ms per
task on a mid phone; the log write under 10 ms.
