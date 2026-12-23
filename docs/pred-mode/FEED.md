# What each feed is for: a proposal, 2026-12-22
Steps 1 and 2 are built. Steps 3 and 4 are not. The owner: For You is the search recommendation and should be as good as it can be; Pred mode's point is that it behaves differently.

## The split
| | For You | Pred mode |
|---|---|---|
| **It answers** | "What are the best posts for me in this window?" | "Keep it coming" |
| Dates | The window you pick | Any age, mixed |
| Order | One list, best first, the same until you refresh | Made a few posts at a time, never the same list twice |
| What moves it | Your favorites, pins and mutes | Also what you stopped at, skipped, said no to |
| What they share | **The same idea of your taste** (`TELLING`): anything that improves it goes in both | |

## Where Pred mode was before step 1
It was For You's search, with another order. The same tag search in the same window finds nearly all of its posts; they were ranked once, all together, and the list stood until **Update ranking**. The two share 41% of their first 20 posts
on 7 days and 58% on 30 (LAB.md U). What it adds: less popularity, people with your taste, nothing you've seen, at most two by one artist in 20, older posts once the window runs out.

## Beside other feeds
| | X (its published code) | BooruRamen | Pred mode |
|---|---|---|---|
| Where posts come from | Several sources: people you follow, posts like what you engage with, popular ones | Several strategies, more of the ones that work for you | One search, and twins |
| When it's put together | At every request, so it knows what you did a screen ago | In rounds as you scroll | Once |
| What it learns from | What you did with posts it showed, skips too | Looks, likes, skips | Favorites; looks, with their worth unknown |
| Seen before | Left out | Left out | Left out |
| The end | (its code doesn't say) | Ends after one round with nothing new; its roadmap would try wider | Older posts, in stretches |

The taste model isn't the big difference. **How the feed is put together is.**

## What to build, in this order
1. **A mix of sources, with no date window. Built:** three in ten are older posts: the best-scored of any age with your tags, and good ones by the artists you favorite most (LAB.md Y). People with your taste and tries come in as they did. The plan was, for every ten posts: five new, three older ones you've never seen, one from people with your taste, one try. *Why first:* at least 46% of favorites were of posts over a month old when
   favorited, 28% over a year (LAB.md X), and a week's window can't show those. It is also what would make it feel different at once. The shares are guesses to be tested.
2. **Every opening starts new. Built:** no **Update ranking** in Pred mode. After 30 minutes away, a visit begins at the top with posts you haven't seen, at once, while the next ranking is made; it comes in below what you've come near,
   and nothing on show moves. A reload within a visit keeps the order and your place. Refresh and a pull begin a new visit right away. What you did last time is in it.
3. **Made in small batches as you scroll.** The next ten are chosen when you're a few screens away, so a "Not interested" or a run of skips counts at once. It should move the *shares* (more old ones if you stop at those) and back off from what you
   skip. It shouldn't chase your last favorite's theme: on 1,114 real favorites that didn't find the next one (LAB.md X).
4. **Learn from what it showed you.** Skipped posts are the best "no" there is, and the sample of random posts stands in for them today. The looks are kept on the device already. This needs real use to be tested: the lab has nobody's.

## How we'd know
- The lab can test 1: hide someone's newest favorites whatever the posts' age, and count how many each mix finds. It needs new searches of older posts, at the lab's pace.
- It can't test 2 to 4: they change what you do next. **Compare with For You** can, on the people who use it.
- **The risk** is that it finds fewer favorites per screen than a best-first list. For You stays there for that, and Pred mode stays a switch.
