# Decisions

## 2026-12-22 — Filters (owner, in chat)
- Pred mode leaves out posts tagged `young` (or a tag implying it) unless rated safe: never learned from, never
  recommended. Agreed with the owner before the run.
- Everything else follows each person's own blacklist, ratings and mutes. No forced default blacklist, in the app
  or the lab: it would skew the results.

## 2026-12-22 — Decided alone overnight
Most important first. Each can be changed in one place.
- **Twins count only when at least two agree**, fully at six. One twin's favorite turned out to say nothing (LAB.md D).
- **Twins have to earn it, person by person.** Counted in full for everyone, they made the feed worse for the held-out accounts. Now they count only as far as
  what they agree on has turned out to be your favorites (LAB.md D, second try).
- **A picture's other versions aren't dropped.** GOAL.md asked for one per family, but people favorite several; the artist cap already allows only two in 20.
- **Pred mode is off after a sign-out or for another account.** It's a choice each person makes.
- **Twins' lists are read daily, who they are weekly.** Weekly lists would miss most of a 7-day window. It costs 25 slow background requests a day.
- **One post in 20 is a try**, from the first 500 and never in the first 20. One in ten, and tries near the top, cost too much (LAB.md F).
- **Looks count only once they've shown they foretell something** about each other, so leaving the phone on or scrolling at random can't spoil the feed (LAB.md C).
- **Good older posts are mixed in, three in ten** (2026-12-22, LAB.md Y), and more follow when the week runs out, up to six stretches back to six months, unless Date was set by hand.
- **A visit ends after 30 minutes away** (2026-12-22). It is also how long a ranking counted as fresh. Shorter would lose your place over a coffee; longer would show last night's list.
- **New favorites don't rank again within a visit** (2026-12-22). Every ranking is dozens of requests to e621. Refresh takes them at once.
- **Unattended time counts for nothing, not for a pass** (2026-12-22, owner's question). It costs some real hands-off looks over 2 minutes; a favorite or a tap there still counts.
- **Where the browser keeps nothing** (no IndexedDB, or Remember off) it works from memory for the visit, without twins.
- **The scoreboard waits for 100 posts each and 20 to 1 evidence.** Looked at after every favorite, it should name a wrong winner less than
  about 1 time in 20: roughly, because favorites come in clusters and the rule treats each as its own.
- **What's done on purpose counts at once, looks have to earn it** (2026-12-22, owner). Follow +0.2 and snooze -0.3, for that artist alone; a save or a share is as good as a favorite; a favorite taken back is just gone.
  Opening a post is half a like if they stay 3 seconds, else nothing: many open one only to see it whole. Small on purpose, and none of it can be tested on past favorites, so dev mode shows each.
- **Left out:** opening Post info, reading a description, unmuting. They are as often doubt as liking. **Next, if these feel right:** tapping or searching a tag.
