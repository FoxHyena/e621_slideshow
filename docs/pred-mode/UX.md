# Pred mode: UX

Follows PRODUCT.md, DESIGN.md and docs/path-a/UX.md. No new visual language: rows, switches, sheets and toasts as they are.
Voice: a playful name, plain words after it. "Pred mode" everywhere it's shown. The app says "favorited", never "hearts".

## The switch
Above Tune's switches, in a group of its own with its note right under it, and in **Settings › For You** under Tune. Same row, same state. For You's ⋯ has a **Pred mode** row ("On, in Tune" or "Off, in Tune") that opens Tune.
> **Pred mode**
> Learns from how long you look at posts. That stays on this device.

The line wraps: its second half is the promise. Under it, a note, the same on or off: "Mixes older posts in with the last week's, about three in ten, unless you set a Date.
Gets sharper as you scroll; slideshows turning by themselves don't count. To find people with your taste, it asks e621, signed in as you, who favorited some of your older
favorites, and what else they favorited."
Without Remember the row's line ends "That goes when you close this tab." While it is on, an unset Date chip says "New and older" in place of "Last 7 days". Turning it off stops the noting; what it kept stays until Clear or sign-out.
It belongs to who turned it on: a sign-out, or signing in as someone else, turns it off.

Turning it on or off: For You offers **Update ranking · Pred mode on** (or off); nothing moves until it's tapped. That is the only time: with Pred mode on, a visit begins with new posts, and a change in Tune is taken below what you've come near ("Finding new posts…").
Signed out, or on a share link's sign-in: no row, as with the rest of Tune.

## How Pred mode picks (Tune, under the note)
A card like For You's own, for what Pred mode does its own way (DESIGN.md "Tune"): what you do, similar taste, the order, the mix, For You. Folded while Pred mode is off, open while it's on, until
**Hide** or **Show** is tapped. It says when it goes without people of similar taste (no Remember, or a browser that keeps nothing) and, with Date set by hand, that nothing older is mixed in.

## Settings › For You, while it's on or has kept anything
> **412 posts remembered on this device**
> Oldest: Dec 22, 2026
> **12 posts hidden** · Show them again
> **Clear what it learned**

Clear asks first: "Clear what Pred mode learned? Posts you've seen or hidden can show up again. Your favorites stay." The question takes
the row's place, whole, over **Keep it** and **Clear it**, so a double tap on Clear never lands on its yes. Keep it (or Escape) puts the focus back on Clear. Then the toast "Cleared", the focus on the
count above it, and For You ranks again by itself. Storage unavailable: "This browser won't keep it, so it starts fresh each visit."
No time, rate or per-day figure anywhere.

## In For You
- **⋯ › Not interested** ("Hide this post, show less like it") on any post in Pred mode's For You, above Blacklist, on a held tile, and in Post info from
  the viewer and Play. From the viewer it leads back to the feed, in Play
  to the next post. It hides as a blacklisted post does: the first card in view stays put. Toast: "Hidden. Less like this" with **Undo**, which puts it back
  where it was.
- **Seen posts** leave at the next ranking, never from the list you're in, and never from one restored on a reload or Back. In the grid
  a tile must have been fully in view for a second.
- **When the window has nothing left:** further older ones you haven't seen follow, with no line between: old and new are mixed from the start. Not when Date was set by hand: then it ends as today.
- **Why a post is here** (Post info's line), by what really counted most: "For you because you fav X and Y a lot", "For you because you keep stopping at X and
  Y", "People with your taste favorited this", "Trying something new". Never who, or how many. Cards mark tags only for the first two.
- **Tonight's mood** moves only posts more than two screens below the furthest you've been. It isn't shown, and is off while comparing.
- **Twins** loading or failing isn't shown: the feed is what's on hand. New finds wait for the next ranking.

## The scoreboard (Tune, under the switch, only while Pred mode is on)
> **Compare with For You** (switch, off)
> Half your posts come from plain For You, so you can see which you favorite more

It starts with the next ranking: "Counts start with the next ranking." Then "You favorited 14 of 120 posts from Pred mode, and 6 of 118 from plain For You.", and in bold
"Too early to tell", "No clear difference so far", "Pred mode is ahead" or "For You is ahead".

> **Does looking time help?** (switch, off; turning one on turns the other off)
> Mixes in a ranking that ignores looking time and Not interested, and counts only where the two differ

"Pred mode hasn't learned enough from how long you look yet, so there's nothing to compare.", then "Counts start with the next ranking.", then "You favorited 9 of 120 posts placed
with looking time, and 4 of 118 placed without it.", and "You favorite more with it" or "You favorite more without it". Both counts stay when the other is on. They're under both
switches, so a line that comes or goes moves neither.

## Never
Notifications, streaks, counts of time spent, "are you still there", an exit that's hidden, autoplay that wasn't on.

## States to walk
Off · first night · learning · twins loading, failed · offline (looks still noted) · cleared · storage off · Remember off · share link.
