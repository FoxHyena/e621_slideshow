# Goal: pred mode

You are building **pred mode** in eLicks21 (repo `FoxHyena/e621_slideshow`, a client-only Next.js 16 app on
Vercel at https://e621.cumdump.dog): an opt-in switch that turns For You into a feed that hunts. It learns
from what you actually stop and look at, remembers what you've already seen, borrows finds from people with
your taste, and follows tonight's mood.

The owner's brief: "the properly addictive horny feed it should be ;3", for them and their friends. Here
that means **the picks are so good you keep scrolling**. It is measured by hit rate (§4), never by
tricks: no notifications, streaks, guilt copy, hidden exits or forced autoplay.

This runs overnight with nobody to ask. The end state is a **draft PR** with the ranking tested on real
profiles, every slice through its review rounds, and the app running locally with a morning report waiting.

It will outlive your context. **The files in `docs/pred-mode/` are your memory.**

---

## 0. Every time you start or resume

1. Read `docs/pred-mode/STATE.md`. If it doesn't exist, create it (§6) and start Phase 1.
2. Read the latest `DECISIONS.md` and `LAB.md` entries.
3. Go on from STATE.md's "Next step". Don't redo finished work.

Update STATE.md after every gate, commit, experiment and review round, **before** moving on.

**Working alone:** when a product question comes up, take the option you'd recommend, log it in
`QUESTIONS.md` with the alternatives, and keep going. Stop a piece of work only for §3's hard rules. If one
slice is blocked, mark it and go to the next one that doesn't need it.

---

## 1. What exists (verify, don't trust)

- **The recommender**, `src/lib/recommend/`: `weights.ts` (tag lift), `learn.ts` (logistic regression in the
  browser), `model.ts` (its inputs and storage), `stream.ts` (`RecommendedQueue`: candidate search, then one
  ranking), `rank.ts` (taste percentile + quality for its age), `restore.ts` (a saved ranking). State in
  `src/state/rec.ts`; screens `src/screens/ForYou.tsx` and `Tune.tsx`.
- **Two gaps pred mode fills.** The model's "you passed on this" examples are a guess: random and popular
  posts (`NEG_QUERIES`). And For You has no memory of what you've seen: it leaves out only favorites, so a
  post you scrolled past can come back at the next ranking.
- **The backtest**, `scripts/rec-backtest.ts`: hides an account's favorites uploaded in the last 7 or 30
  days, ranks the window, counts how many land in the top 20, 100 and 200. README "Recommendation research"
  has the past results (top 200: 65.4% on 7 days, 32.3% on 30; two runs of one setup differ by about 3 points).
- **Where the current post is known:** `SlideQueue.reached(index)` and `FeedView.tsx` (feed and grid),
  `Viewer.tsx`, `Player.tsx`, `PostPage.tsx`.
- **Storage:** `storage.ts` (`e6ss:v1:`, `purgeAccount`) and `bigStorage.ts` (IndexedDB, one key-value
  store; it can't list keys or delete by prefix).
- **e621's API:** 2 requests/s hard limit. The app's lane spaces them 550 ms apart; background work uses `bg`.
  `GET /posts/:id/favorites.json?limit=100` lists who favorited a post (id, name, `favorite_count`), ordered
  by name, without people in privacy mode. No client function wraps it yet. `GET /favorites.json?user_id=`
  returns a person's favorites as full posts, latest first. Both answered without a sign-in on 2026-12-22.
- **Read `AGENTS.md`:** this Next.js differs from your training data; read its bundled docs first.
- **Unit tests** run in node and only from `src/**/*.test.ts`; a file that needs a DOM starts with
  `// @vitest-environment jsdom`. Lab logic worth testing therefore lives in `src/lib/`.
- **Conventions:** `DESIGN.md`, `PRODUCT.md`, `docs/path-a/ENGINEERING.md` (lanes, budgets),
  `docs/path-a/UX.md`. No CI in the repo: "green" means every check in §7.

## 2. What to build

Treat numbers marked *(start)* as starting points for the lab, not decisions.

**The switch.** "Pred mode", off by default, in Tune and in Settings › For You, with one line saying what it
does and where the data stays. Playful name, plain explanation. Off means **exactly today's For You**: same
order, same requests, and none of pred mode's code downloaded.

**A. View log.** One row per look: post, time, surface, how long, media kind, position, which source and
ranker put it there, and what you did (opened, zoomed, paused, went back, favorited, opened the artist,
"Not interested").
- The clock runs for one post at a time, only while the page is visible, the screen is on top and no sheet
  covers it. It stops after 30 s without input on a still picture *(start)*.
- **A slideshow turning by itself says nothing.** In Play, only what you do counts: pausing, going back,
  zooming, favoriting, skipping early.
- A post flung past in under 300 ms *(start)* wasn't seen: no pass, no memory. A grid tile in view counts as
  seen, never as a pass.
- Videos count by how much was watched against their length, with replays capped.
- **"Long look" is relative**, as LinkedIn does it: above the 80th percentile *(start)* of this person's own
  looks at the same surface and media kind, with sensible defaults until there are 30 of those.
- Batch the writes, flush when the page hides, and cap at 5,000 looks or 180 days *(start)*.

**B. Memory and control.** Seen posts sink or leave (decide in Phase 2; a favorite-worthy post you only
glimpsed may deserve one more chance). "Not interested" in a post's ⋯, with Undo, teaches strongly and hides
the post. In Settings: how many looks are kept, "Clear what pred mode learned", and the switch.

**C. Three predictions.** Favorite, long look, pass, each a small logistic regression reusing `learn.ts`
(with a weight per example), blended by explicit weights in one file. Favorites lead; a long look in the
full-screen viewer beats a pause in the feed; "Not interested" is a heavy negative. With few looks, lean on
today's model and hand over gradually, so the first night is never worse than For You.

**D. Taste twins.** Find people who favorited the same less-popular posts, then rank what else they
favorited.
- Seeds: up to 40 of your older favorites with 20–100 favorites each *(start)*, so one page holds the whole list. Score a
  person by shared posts, damped by how many favorites they have. Keep the best 25 *(start)*, and read a page
  of each one's latest favorites.
- Twins add candidates **and** a score. In the `bg` lane, refreshed weekly, resumable: about 65 requests
  (40 seeds, 25 people).
- Someone whose favorites can't be read is skipped quietly. Never show, log or share who the twins are.

**E. Tonight's mood.** Looks from this session nudge what comes next, fading over time, on top of long-term
taste and never replacing it. **It may only reorder posts the reader hasn't reached**, at least two screens
below the view. The owner's rules stand: "Nothing jumps" and "never move content they're reading".

**F. A good mix.** Cap posts per artist in any stretch of 20; one post per parent/child family; about 1 slot
in 10 *(start)* tries something the model is unsure of, so it keeps finding new tastes. When the window runs
out, go on into older unseen posts instead of ending (unless the Date chip was set by hand).

**G. The scoreboard.** Pred mode's own proof on real use: weave picks from today's ranking and pred mode's
into one list by **team-draft interleaving**, remember which ranker placed each post, and count hearts and
long looks for each. Tune shows it plainly ("Pred mode's picks: 14 hearts. For You's: 6"), and says "too
early to tell" until the difference means something.

**Build order:** A → B → D → C → F → E → G. D comes early because real profiles can prove it tonight. If time
runs short, stop at a finished slice; A–D and F are the must-haves.

## 3. Hard rules

- **`young` stays out.** Pred mode never recommends, learns from or counts as a success any post tagged
  `young`, or a tag that implies it, unless it's rated safe. This holds in the app, the lab and twins, even if
  someone edits their blacklist. Test it at every entry point.
- **Everything else follows the person's own settings.** Their blacklist, ratings and mutes always win, over every
  candidate source and mid-feed changes. Add no other content rule: no forced default blacklist in the app or
  the lab (owner, 2026-12-22).
- **The view log never leaves the device.** No server, analytics, URL, share link, console line or error
  report. It goes on sign-out, account change and Clear. Without **Remember** it lives in memory only. A
  borrowed share-link sign-in logs nothing.
- **Test profiles are private too.** Names, ids, favorites and per-account results stay in
  `docs/pred-mode/private/` and `.lab-cache/`, gitignored in your first commit (`git check-ignore` both before
  writing there). Lab output says `account 1`, never a name or id: today's script prints names, so change that
  first. Committed docs give totals. Read public data only; if someone else's list is hidden, drop them.
- **Be gentle with e621:** the lab uses the project's User-Agent, at most 1 request/s, everything cached on
  disk. The app's lane it borrows is faster (550 ms) and waits only 5 s on a 429 or 503, so give the lab its own
  pace: 1,100 ms apart, and 5 minutes' rest after a 429 or 503, doubling to 30. One lab process at a time.
- **Never change anything on a real account:** no hearts, votes, follows or blacklist edits. In a signed-in
  pane don't open Following: scrolling it moves e621's "seen" marker.
- **Never type, read or print a password or API key.** The owner signs in and fills in `.env.backtest`
  themselves. Only the lab script loads that file; you never open or print it. In a signed-in pane read the
  page's text only: no storage, network, console or JavaScript tools.
- **No real art** in commits, docs, fixtures or the PR. Judge real feeds by tags and numbers; take screenshots
  only against the mock.
- **Never merge, never deploy to production, never push to `main`.**

**Must not regress:** everything else, above all For You with pred mode off, Tune, Following's marker,
Inkbunny and Both (pred mode is e621-only), hearts, share links, sign-out, and the first-load budgets in
`e2e/budgets.spec.ts` (210 KB, and 234 KB with Inkbunny on). All pred code is a lazy chunk.

## 4. The lab: proving it on real profiles

**Accounts.** About 24: everyone in `BACKTEST_USERS` in `.env.backtest` (the owner and friends who said yes),
topped up with public accounts you pick, with 500–10,000 favorites and at least 10 uploaded in the last 7 days.
Keep your picks in `docs/pred-mode/private/`; the script joins the two lists. The script reads
`BACKTEST_USERS` without a key, so the owner is in it only if their favorites are public. If the file is
missing, use public accounts only and say so in the morning report.

**Split them once, before any tuning, at random:** 14 to tune on, 10 held out; the owner, the first name in
`BACKTEST_USERS`, is always in the tuning set. **Look at the held-out set once per slice that ranks (D, C, F) and once at the end**, never to choose a
setting, and log every look.

**Fair scoring.** Every arm gets the account's own blacklist when it is known, and nothing more. Posts under §3's
`young` rule are taken out of every arm and out of the hidden favorites before anything is counted, and LAB.md
says how many. Twin candidates
come from the same date window as everything else.

**Re-measure today's For You first**, with the app's real settings, on the same day and cached data as what
you compare it with. The README's numbers are from other days. Run it 5 times with different random samples:
the spread is **the noise**.

**What the lab can prove tonight:** D, F and the plumbing of C, on real favorites. **What it can't:** that
viewing time helps, because nobody has any yet. For A, C and E use simulated viewers (an account's hidden
favorites get long looks, other posts get noisy short ones, plus idle, fling and random viewers). They prove
the mechanics and safety, not the benefit. Never report simulated gains as real ones. G is what settles it.

**Leaks to rule out, each with a test:**
1. The account itself turns up in favoriter lists: never its own twin.
2. Twins are chosen only from favorites uploaded before the hidden window.
3. A hidden favorite's own count is taken off the post, as the backtest already does.
4. No weight, threshold or twin setting is chosen on the held-out accounts.

**Scores, on 7 and 30 days:** top 20 (what a session really sees), top 200, share of hidden favorites found,
accounts better and worse, most posts by one artist in the first 20, and requests and seconds spent.

**The loop.** Write the hypothesis, change one thing, run the tuning set, keep or revert, log it in LAB.md
with its numbers, including failures. Repeat until **3 experiments in a row** gain nothing beyond noise, or 25
experiments. Repeat close calls with a fresh random sample.

**The bar, on held-out accounts.** Compare each account with itself, average the gains, and bootstrap over
accounts for a 90% interval.
- **Proven:** the top 20 gain on 30 days has its whole interval above zero, and nothing else drops by more than
  the noise (top 20 on 7 days, top 200 on both).
- **Unproven:** the interval crosses zero but nothing drops by more than the noise. It may ship inside pred mode,
  which is opt-in, labeled unproven in MORNING.md.
- **Worse:** anything drops by more than the noise. Cut it or ship it off.
- F trades hits for variety on purpose: measure it alone. It may cost up to the noise in top 20, and must leave
  no more than 2 posts by one artist in the first 20 unless the person pinned them.

**An honest "twins didn't help" beats a tuned-up number.**

## 5. Review rounds

A **round** is: fresh reviewers (new subagents, **not forks**), given the files and a sharp brief but not your
conclusions. Check each finding against the code or data before acting, and log it in REVIEWS.md as fixed or
declined with why. **At least 2 rounds per slice; repeat until one finds nothing material, at most 4.** If
round 4 still does, mark the slice blocked and leave it switched off.

- **Plan** (Phase 2): a `Plan` agent. "Find where this breaks against the code as it is: missed call sites,
  races, storage growth, budget overruns."
- **Code** (every slice): the `code-review` skill at `high`, plus a fresh agent with ENGINEERING.md and
  OBLIGATIONS.md: "Prove or break each obligation. Hunt for time counted while idle or hidden, a post moving
  under the reader, seen posts returning, work on the main thread, two tabs writing at once, leaks between
  accounts."
- **Method** (D, C and the final): a fresh agent as a skeptical recommender-systems reviewer with LAB.md and the
  lab code: "Find the leak, the overfitting, the unfair baseline, the claim the data doesn't support."
- **Privacy** (A, D and the final): a fresh agent as an attacker: "Find any way a look, a twin's name or a test
  account leaves this device or outlives sign-out, Clear or Remember off."
- **UX** (B, F, G and the final): a fresh agent with UX.md, PRODUCT.md, DESIGN.md and mock screenshots at
  375×812 and 1280: "You're a picky phone user, one hand, dark room. Where is this confusing, creepy, naggy or
  dull? Is it clear why a post is here and how to say no?" Plus `impeccable-finish-reviewer`, and the
  `break-ui` skill on the new screens.
- **Feed** (after D, C, F and the final): a fresh agent gets the first 60 picks for three tuning accounts as tags,
  artist, age and reason (no names, no pictures), today's and pred mode's **unlabeled and shuffled**: "Which
  list fits this taste profile better, and where does each get repetitive or random?" It supports the numbers;
  it never overrules them.

If time runs short, drop reviews in this order and say so in MORNING.md: feed, `break-ui`,
`impeccable-finish-reviewer`. Never drop code, method or privacy.

## 6. Working files (`docs/pred-mode/`)

Short, dated, committed on the branch.

- `STATE.md`: phase, branch, PR, **Next step** (one concrete action), checklist, blocked on.
- `ENGINEERING.md`: modules, the lazy boundary, storage and its limits, how a look is timed, ranking flow.
- `UX.md`: the switch, Tune, ⋯, Settings, reasons and the scoreboard, in every state (off, first night, learning,
  ready, twins loading or failed, offline, cleared, storage unavailable).
- `OBLIGATIONS.md`: one row per promise in §2–§4, with the test that proves it.
- `LAB.md`: the baseline, each experiment, held-out looks. Totals only.
- `REVIEWS.md`, `DECISIONS.md`, `QUESTIONS.md`, `TESTING.md`.
- `MORNING.md`: the report (Phase 5).

## 7. Phases

**Phase 1: Orient and baseline.** `git fetch origin`, then `git switch -c claude/pred-mode origin/main` (the
local `main` is far behind; this file carries over uncommitted, so commit it first thing). `pnpm install`. Read
§1's code. Start the port 3674 server ("The checks" below) and tell the owner, in case they're still up, that
they can sign in there with Remember on; don't wait for it. Run every check once and record what already fails. Try the favoriters endpoint once: if it no longer
answers, drop D, log it and go on. Extend the backtest (or a sibling script) with the split, the
`young` rule and §4's scores. Measure the baseline and its noise (§4).
**Gate:** baseline, noise and split in LAB.md.

**Phase 2: Design.** Write ENGINEERING.md, UX.md and OBLIGATIONS.md. Settle: how pred mode ranks without
touching the path used when it's off; how looks are stored and fully deleted; how a look is timed on each
surface; what happens to seen posts. Follow DESIGN.md; no new visual language. Plan and UX rounds.
**Gate:** both rounds clean, or round 4 done with every open finding answered in DECISIONS.md. No owner OK needed.

**Phase 3: Build**, in §2's order. For every slice:
1. Implement in small modules, with unit tests for each obligation and Playwright tests for each flow against
   the mock (use fake clocks for timing).
2. D, C and F: run the lab loop (§4), then the held-out set once.
3. All checks, below.
4. Review rounds (§5). Fix, rerun step 3.
5. Commit with the attribution trailer. Update STATE.md.

**The checks, in this order** (one dev server per folder; never stop a server you didn't start):
- Dev, e2e and the pane share port 3674. Add a `pred` entry to `.claude/launch.json` that runs `pnpm dev --port
  3674` with `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test` and `IB_OFF=1` (what `playwright.config.ts` sets).
- `pnpm typecheck && pnpm lint && pnpm test && E6_PORT=3674 pnpm e2e`
- Stop your dev server, then `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test pnpm build && pnpm check:gate-off`.
- Budgets: `pnpm start --port 3675`, then `E6_BUDGETS=1 E6_BASE=http://localhost:3675 pnpm e2e
  e2e/budgets.spec.ts --workers 1`, then stop it.

**Phase 4: Whole-feature pass.**
1. Walk TESTING.md with a Playwright script against the mock (the mock lives in Playwright, so the
   browser pane would reach the real e621), looking at each screenshot, at 375×812 and 1280: switch on, first night, a long
   scroll, viewer, Play, video, Not interested and Undo, mood change, running out, Clear, sign-out, another
   account, share link, Remember off, two tabs, offline, reduced motion, pred mode off again.
2. If the pane at `http://localhost:3674` is signed in, open For You with pred mode on. Check that it ranks,
   how long it takes and that nothing jumps, reading only the page's text (§3). Then Clear what it learned and
   switch pred mode off. If it isn't signed in, skip this and say so.
3. Final rounds on the whole diff against `origin/main`: code, method, privacy, UX, feed.
4. **Then go again.** List the three weakest things about the feed as a user would feel them, fix the ones in
   scope, and repeat the checks they touch. Stop when a pass turns up nothing material, or after 3 passes.

**Phase 5: Hand over.**
1. Update README (what pred mode does, lab results with their caveats), PRODUCT.md (views are kept on the
   device) and the features page.
2. Grep the diff for account names, ids, keys and real art.
3. Push over HTTPS with gh's credentials (SSH here is the wrong account):
   `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push https://github.com/FoxHyena/e621_slideshow.git HEAD:refs/heads/claude/pred-mode`
4. Open a **draft** PR against `main`: what it does, results, mock screenshots, known gaps, test plan.
5. Build again **without** the test `NEXT_PUBLIC_IB_WORKER`, then start `prod` (port 3640) so a phone on the
   same Wi-Fi can open it.
6. Write MORNING.md, one screen long: does it beat For You and by how much on held-out accounts; what's
   unproven until there are real looks; a 5-step try-it list with local and phone links; the questions you
   answered alone, most important first; what's off or cut.

## 8. Done means

- [ ] Pred mode off: same order, same requests, no pred code loaded, each tested.
- [ ] Every row in OBLIGATIONS.md has a passing test, `young` and view-log deletion first.
- [ ] Every ranking part is marked proven, unproven or cut by §4's bar, with held-out results in LAB.md.
- [ ] Every shipped slice has at least 2 review rounds, the last one clean; final rounds logged.
- [ ] A full manual pass at both sizes; no console errors; budgets hold.
- [ ] No account name, key or real art in the diff.
- [ ] Draft PR open, app running, MORNING.md written, STATE.md says "Phase: done".
