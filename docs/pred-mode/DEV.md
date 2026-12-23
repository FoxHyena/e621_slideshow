# Dev mode

For working on the ranking: For You with its working shown. Nobody sees it who hasn't found it.

**Find it:** Settings, tap the app's mark (or the version, in Settings › App) seven times. Seven more put it away. Once found, For You's ⋯ has a **Dev mode** row, on or off. It is kept in this
browser (`e6ss:v1:dev`), also through a sign-out: it says nothing about anyone.

It works on plain For You and on Pred mode. It changes no order. The one thing it asks e621 for is a ranking after a reload in Pred mode, for the scores (next to last point below).

## What it shows
- **On each card**, over the picture: its place, its score, how well it fits you, what the score is made of (yellow taste, green popularity, pink similar people, red looking time, orange who made it; hollow takes away), and the
  tags that did most. A tap opens the rest: where it would be by score alone and in plain For You, every part in words, the tags that raised and lowered it, how many of its tags the model
  doesn't know, which search found it, and how long you looked and what that counted as. **Copy** takes it all as JSON.
- **On each grid tile:** place and score. **In Post info:** all of it.
- **Over the list:** what the model likes and dislikes most, which searches found the posts, why the first 100 are there, how far similar people and your looks are trusted. **Copy the top 50** is for pasting
  into a chat about what to change.

## Reading it
- **A tag's number is what it adds beside the average post found:** its weight, times the share of posts that don't have it. `rating e` on 9 posts in 10 reads near zero, because it moves none of them past
  another. **Without** is the same for what a post lacks: not having a tag you skip raises it. All of them, small ones too, add up to how far the post is from the average one. (What looking time taught is still in plain weights.)
- **"97% fit" is not a chance.** It means the post's tags fit you better than 97% of the posts found. The model's order means something; its number was never set against how often you do favorite.
- Score = fit + popularity × its weight (Tune's slider; in Pred mode a quarter of it when every post found but the older ones mixed in is from the last week, else half; half for those older ones, which are scored among themselves) + similar people (at most 0.5) ± looking time (at most 0.5) + 0.2 for an artist you follow, or - 0.3 for one you snoozed. The last two are multiplied by how far they're trusted.
- A place that differs from "by score alone" was moved by the artist limit, a try, tonight's mood, or a comparison.
- **Raised by** and a card's sparkle tags are the same sum: the sparkle is its first two, without the artist, the rating, and a broader tag beside its narrower one.
- **Looking time** is about the post's tags: what all your looks say of them. **This post** is your own look at it, what you did there, and what that counted as: opening it and staying is half a like, leaving right away is nothing. Time spent reading an open breakdown doesn't count as looking at the post.
- While **Compare** or **Does looking time help?** is on, the score is Pred mode's own, also on the other side's picks.
- After a reload the list comes back in its order without its scores. In Pred mode it ranks again by itself, and the scores come in after some seconds, also for posts you've seen; what is below your place may change. In plain For You: **Rank again**.
- **Didn't load:** the page is from before an update, and the notes' file is gone. A tap reloads it.

## Where it is
`src/state/dev.tsx` (the switch and the doors, in the first load), `src/dev/` (the notes, fetched once it's on; `explain.ts` is the arithmetic), `inside()` on the two queues (what a ranking was made of).
