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
