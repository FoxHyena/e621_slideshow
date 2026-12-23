# Testing

## By hand, five minutes, signed in
1. **Tune** (or Settings › For You) → turn on **Pred mode**. Nothing moves; For You offers **Update ranking · Pred mode on**. Tap it.
2. Scroll. Stop on what you like, fling past the rest. Open a post, then its info: a line under the numbers says why it's there.
3. On a post you don't want: ⋯ › **Not interested**. It goes, what you're reading stays put, **Undo** brings it back.
4. **Settings › For You**: "N posts remembered on this device". **Clear what it learned** asks first.
5. **Tune** → **Compare with For You**; For You ranks again by itself. Favorite as usual; Tune counts whose posts you favorited.
6. After a week or so: **Does looking time help?** instead. It says so while there's nothing to compare yet.

## The scripted walk
At 375×812 and 1280×800 against the made-up e621: switch on, first night, a long scroll, viewer, Play, video, Not interested and Undo from every place, tonight's mood,
running out, Clear by mouse and keyboard, sign-out, another account, share link, two tabs, offline, reduced motion, all four verdicts of the comparison, and Pred mode off again.

## Not walked
- A real account. The pane wasn't signed in.
- "Trying something new" on screen: the made-up posts gave none (`mix.test.ts` and `queue.test.ts` cover it).
- A real phone.

## On the iPhone simulator, 2026-12-22 (iPhone 17 Pro, iOS 26.3, Safari, the production build, a made-up e621)
Works: the first ranking, Update ranking, seen posts gone from the next one, ⋯ › Not interested (the page stays put), both comparison switches, and offline: with the server
stopped and Safari closed, For You opens and says e621 didn't answer, and Tune still has Pred mode and what it learned.
Safari on this simulator crashes by itself, in its JavaScript compiler and on other sites too (since 2 am that day, before this). The walk was done with that compiler off, so it says nothing about
speed. How it feels in the hand is still for a real phone.

## Automatic
`pnpm typecheck && pnpm lint && pnpm test`, `e2e/pred.spec.ts`, and the rest of the browser tests, which run with Pred mode off. Which test proves which promise: OBLIGATIONS.md.
