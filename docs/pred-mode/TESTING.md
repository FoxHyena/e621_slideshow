# Testing

## By hand, five minutes, signed in
1. **Tune** (or Settings › For You) → turn on **Pred mode**. Nothing moves; For You offers **Update ranking · Pred mode on**. Tap it.
2. Scroll. Stop on what you like, fling past the rest. Open a post, then its info: a line under the numbers says why it's there.
3. On a post you don't want: ⋯ › **Not interested**. It goes, what you're reading stays put, **Undo** brings it back.
4. **Settings › For You**: "N posts remembered on this device". **Clear what it learned** asks first.
5. **Tune** → **Compare with For You**, then Update ranking. Favorite as usual; Tune counts whose posts you favorited.

## The scripted walk
At 375×812 and 1280×800 against the made-up e621: switch on, first night, a long scroll, viewer, Play, video, Not interested and Undo from every place, tonight's mood,
running out, Clear by mouse and keyboard, sign-out, another account, share link, two tabs, offline, reduced motion, all four verdicts of the comparison, and Pred mode off again.

## Not walked
- A real account. The pane wasn't signed in.
- "Trying something new" on screen: the made-up posts gave none (`mix.test.ts` and `queue.test.ts` cover it).
- Offline through the service worker (only the network was cut), and a real phone.

## Automatic
`pnpm typecheck && pnpm lint && pnpm test`, `e2e/pred.spec.ts`, and the rest of the browser tests, which run with Pred mode off. Which test proves which promise: OBLIGATIONS.md.
