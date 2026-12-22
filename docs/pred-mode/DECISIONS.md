# Decisions

## 2026-12-22 — Filters (owner, in chat)
- Pred mode leaves out posts tagged `young` (or a tag implying it) unless rated safe: never learned from, never
  recommended. Agreed with the owner before the run.
- Everything else follows each person's own blacklist, ratings and mutes. No forced default blacklist, in the app
  or the lab: it would skew the results.

## 2026-12-22 — Decided alone overnight
Most important first. Each can be changed in one place.
- **Twins count only when at least two agree**, fully at six. One twin's favorite turned out to say nothing (LAB.md D).
- **Twins' lists are read daily, who they are weekly.** Weekly lists would miss most of a 7-day window. It costs 25 slow background requests a day.
- **One post in 20 is a try**, from the first 500 and never in the first 20. One in ten, and tries near the top, cost too much (LAB.md F).
- **Looks count only once they've shown they foretell something** about each other, so leaving the phone on or scrolling at random can't spoil the feed (LAB.md C).
- **Older posts follow when the week runs out**, up to six stretches back to six months, unless Date was set by hand.
- **Where the browser keeps nothing** (no IndexedDB, or Remember off) it works from memory for the visit, without twins.
- **The scoreboard waits for 100 posts each and 20 to 1 evidence.** Looked at after every favorite, it still names a wrong winner less than 1 time in 20.
