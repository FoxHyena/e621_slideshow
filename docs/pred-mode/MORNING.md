# Good morning

**Pred mode works, and it's off until you turn it on.** The draft PR is open: [FoxHyena/e621_slideshow#102](https://github.com/FoxHyena/e621_slideshow/pull/102). Nothing is merged or deployed.

## Does it beat For You?
Measured on an earlier version by hiding public accounts' latest favorites and counting how many show up in the first 20 posts over 30 days.

**Then: older posts are mixed in**, about three in ten, unless you set a Date. LAB.md, Y.

**Later the same day: popularity counts less in Pred mode.** On people it wasn't chosen on, the first 20 posts of a week held 5.1 later favorites against 3.8 (23 people: 14 better, 8 worse),
and of a month 5.8 against 4.5 (30 people: 18 better, 9 worse). LAB.md, W. The table is from before it:

| Accounts nothing was tuned on | For You | Pred mode | |
|---|---|---|---|
| 10 new ones, looked at once | 5.3 | **7.7** | proven: 7 better, 1 worse |
| The 10 held out | 6.0 | 5.8 | no clear difference: 2 better, 3 worse |
| 10 people with your taste | 2.4 | 2.3 | no clear difference: 0 better, 3 worse |
| You (account 43) | 2.0 | 2.0 | the same |

- **For you it is For You with a better mix, so far.** No similar people have earned a say in your ranking yet (LAB.md), and looks start from nothing.
- **The gain is uneven.** Of the first 20 people, two gained 9 posts each, about half barely changed, and one lost 3.5.
- **It took two tries.** The first version made the held-out ten worse. Now it trusts people with your taste only as far as they've been right about you.

## Not proven yet
- **Learning from how long you look.** The lab has only made-up looks. They did no harm, and no clear good. Only real use can tell: that's what **Does looking time help?**, in Tune, is for.
- **Tonight's mood.** It never moves the first 20. Someone stopping at random loses a little far down the list.
- **A signed-in account and a real phone.** I had neither. (An iPhone simulator, yes.)

## Try it, five minutes
Here: <http://localhost:3640>. On a phone on the same Wi-Fi: <http://192.168.1.21:3640>. Sign in first; it's a separate sign-in from the real site.
1. Tune → turn on **Pred mode**, then tap **Update ranking**.
2. Scroll. Stop on what you like, fling past the rest.
3. Open a post's info: a line under the numbers says why it's there.
4. On one you don't want: ⋯ → **Not interested**.
5. Tune → turn on **Compare with For You**, and use it for a few days. Later, once it has learned something: **Does looking time help?**

The first night feels much like For You. What it learned shows from the next visit (30 minutes later, or ⋯ › Refresh).

## Decided without you
The eight choices are in [QUESTIONS.md](QUESTIONS.md). The one to look at first: twins failed once and got a second try, instead of being cut.

## Cut or off
- The rule of one version per picture, because people favorite several.
- Nothing else: all seven parts are in, behind the one switch.
