# How others rank, and what that says about us

Written because two things looked wrong in dev mode: tags nearly every post has (`rating e`, `male`, `hi_res`) stood at the top, and tags a person favorites a lot stood among
those that count *against* a post. Code named here was read in its repository; papers are marked by how much of them was read.

## What the others do

| System | What it learns from | How a tag counts | Common tags | Several tastes |
| --- | --- | --- | --- | --- |
| **Us** (`learnWeights`) | your favorites against ~3,200 random and popular posts | one weight each, fit together (logistic regression) | nothing special | no: one list of weights |
| [e621's own recommender](https://github.com/e621ng/recommender) ("similar posts") | every favorite on the site, and tags | rarity (`log(posts / posts with it) + 1`) times its category: character 2.5, species 2, copyright 1.5, lore 1.2, general 1, **meta 0.5**, artist 0.3 | held down by rarity | it answers for one post, so yes |
| [Danbooru's](https://github.com/danbooru/recommender) | ~80 million favorites, no tags (matrix factorization) | not at all | – | 128 hidden factors |
| [BooruRamen](https://github.com/SoupDevs/BooruRamen) (also runs in the browser) | likes, favorites, time spent | tag affinities, then a small neural net; searches weighted by rarity | a hand-written list, which its own roadmap wants replaced by rarity, keeping only true metadata listed | a separate, fast session taste |
| [e6 Recommendation System](https://github.com/DestroyingFilms/e6-Recommendation-System) | your favorites | cosine over plain tag counts | nothing special | yes: a post scores by the **one favorite it's most like**. Its help says averaging over all of them fails for varied favorites |
| [YRE](https://github.com/splineclaw/yre) | who favorited what | not at all: shared favorites over all favorites | – | it answers for one post |
| [X](https://github.com/xai-org/x-algorithm) | what you did with posts you were *shown* | not at all: a transformer over your history | – | reads the history itself |

Papers:

| Paper | Read | What it found | Holds here? |
| --- | --- | --- | --- |
| [Wang & Manning 2012, NBSVM](https://aclanthology.org/P12-2018/) | in full | scaling each word by the log of how much commoner it is in one class, before a linear fit, beats the plain fit on most sets (two of the gains: 76.2 to 78.1 on snippets, 86.95 to 88.29 on reviews; one set lost). Mixing each weight with the average one (β = 0.25) is steadier | likely: our posts are short texts of tags. But those are labelled classes, not one person's favorites |
| [Larsson & Wallin 2025](https://arxiv.org/abs/2501.03821) | in part | under this same penalty (L2), a rare yes/no feature is shrunk more than a common one only for being rare. Dividing by its standard deviation evens that, at the cost of noisier weights | yes, it names our fault: L2 on plain yes/no tags |
| [Meinshausen 2013, sign constraints](https://arxiv.org/abs/1202.0889) | in full | fixing each weight's sign helps when the signs are known and features of one sign go together. Shown on simulated data | plausible: sibling tags do go together. The signs are guessed from the same favorites |
| [Facebook 2020, embedding retrieval](https://arxiv.org/abs/2006.11632) | in full | random negatives suit *finding* posts; for *ranking*, set favorites against what was shown | yes. Ours are half random, though what we rank is nearly all explicit and popular |
| [Rendle 2021](https://arxiv.org/abs/2101.08769) | in full | most random negatives teach nothing: they're ranked right already | as above |
| [PinnerSage 2020](https://arxiv.org/abs/2007.03634), [ComiRec 2020](https://arxiv.org/abs/2005.09347) | in full | several interests per person beat one average (Pinterest: +4% engagement on its home feed; its own numbers) | possibly: one list of weights can't say "these two tags, but only together" |
| [Billsus & Pazzani 2000](https://www.ics.uci.edu/~pazzani/Publications/BillsusA.pdf) | in part | nearest liked items together with a linear model beat either alone, for news | the closest to our size: one person, tagged text |

Not used: Cantador et al. 2010 on weighing tags, which couldn't be read.

## What that says about each approach

| Approach | Verdict before testing | On the tuning accounts (LAB.md T) |
| --- | --- | --- |
| Leave upload-year and resolution tags out of the fit | **Do it.** e621 halves the whole category; BooruRamen's plan is a fixed list of true metadata. Only those two kinds: `comic`, `animated` and `monochrome` are taste | Left out of the fit they cost a little; ignored after it, they cost nothing. **After the fit** |
| Even the penalty for rare tags (`rare-*`) | **Test.** Larsson & Wallin's advice as it stands is `rare-100`; its noise is a real danger with 3 favorites enough to count | No gain halfway, a loss all the way: the danger was real |
| Scale by how telling a tag is (`telling`), with the paper's mixing (`nbsvm`) | **Test, the likeliest.** It answers both complaints at once | **Best:** +3 to 4 points of the top 200 on 7 days, level on 30. On ten new people the 7-day gain was gone and 30 days gained 1.8; on thirty more it gained in both, in For You too, so **both use it** (LAB.md U). The paper's mixing took some of it away |
| A tag commoner in your favorites can't count against (`sign`) | **Test.** Weak evidence, but it is also what a person expects to read | Costs nothing that can be told. Goes with the one above |
| Weaker penalty for every tag (`c20`) | **Test as the control.** Nothing read supports it | No gain |
| Set favorites against what's ranked (`against-found`, `against-rated`) | **Test. Was missing** | No better, and worse on 30 days with the posts found in the sample |
| Nearest favorites beside the weights (`near-*`) | **Test. Was missing** | No gain; worse with only the one nearest |
| Other people's favorites (matrix factorization, as Danbooru and e621 do) | **Can't, on one device:** e621 has 1.25 billion favorites. Twins are the small version we have | – |

## What is still behind the others
In the order they look worth trying. None is built.

1. **Learning from what was shown.** X trains on what people did with posts they saw. Pred mode notes looks on the device, but the lab has nobody's, so what they're worth is for
   **Does looking time help?** to say.
2. **Tags that only mean something together.** One weight per tag can't say it, and nearest favorites didn't help here. A few hundred pairs, only those far commoner in the favorites, would be the next
   thing to test.
3. **What the picture looks like.** Nothing here sees the art, only its tags. It needs a model of tens of megabytes in the browser.
