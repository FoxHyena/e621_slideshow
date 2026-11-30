# Goal: bring Inkbunny into eLicks21

You are adding **Inkbunny** to eLicks21 (repo `FoxHyena/e621_slideshow`, a client-only Next.js 16.3 app
on Vercel at https://e621.cumdump.dog): Inkbunny artist pages, favorites, Popular and search for
everyone; signed in, the Inkbunny "New Submissions" inbox as a Following feed, your watches, your
favorites, and a heart that favorites on Inkbunny; then a bridge to e621 by file hash and an
**e621 · Inkbunny · Both** switch that shows cross-posted art once.

The design work is done and was reviewed twice: **`docs/inkbunny/PLAN.md` is the spec.** It holds the
differences, the plumbing, proofs P1–P12 with their obligations, the owner's decisions and the build
order. This file is how you build it: gates, slices, and the review rounds every slice goes through.

The end state is a **draft PR** where every proof obligation has a test, every slice passed two review
rounds, the Worker is deployed, the owner tried it signed in, and the app is **running locally** with the
URL handed over.

This is a long job (8–12 sessions). It will outlive your context. **The files in `docs/inkbunny/` are your
memory.**

---

## 0. Before anything else, every time

1. Read `docs/inkbunny/STATE.md`. If it doesn't exist, this is the first run: create it from §3, then
   start Phase 1.
2. Read `docs/inkbunny/PLAN.md` sections the next step touches, the latest `DECISIONS.md` entries and any
   open `QUESTIONS.md`.
3. Continue from STATE.md's "Next step". Don't redo finished work.

After every meaningful step (a gate, a slice committed, a review round, a question answered), update
STATE.md **before** moving on. A fresh you must be able to resume from STATE.md alone.

---

## 1. What exists (verify, don't trust)

- **The app**: tabs Following · For You · Artists · Settings; the player over any feed; Search and
  Results; artist pages; comics; PWA. `docs/path-a/ENGINEERING.md` is the architecture; read §3 (feeds,
  queues), the request lane, and the budgets section before Phase 2.
- **Seams Inkbunny plugs into**: `SlideQueue` / `PostQueue` (`src/lib/slideshow/queue.ts`); the feed
  registry with `registry.custom(key, make)` (`src/state/feeds.ts`); Following's threshold and marker
  (`src/state/following.ts`); the favorites overlay keyed by `post.id` (`src/state/favs.ts`); the
  session store (`src/state/session.ts`); `Post` / `PostFiles` (`src/lib/e621/types.ts`); storage under
  `e6ss:v1:` (`src/lib/storage.ts`, `bigStorage.ts`); CSP in `next.config.ts`; `public/sw.js`.
- **e6-sync** (`~/Projects/e6-sync/e6-sync.html`): the owner's working Inkbunny client. Model the API
  calls, `normIb`, the website login and `ibFav` on it (PLAN §2). Don't copy its UI.
- **Tests**: `pnpm typecheck`, `pnpm lint`, `pnpm test` (vitest, `src/**` only: it does **not** cover
  `worker/`), `pnpm e2e` (Playwright, e621 mocked in `e2e/mock.ts`), budgets in `e2e/budgets.spec.ts`
  (run as its header says). From Gate 0 on, also `pnpm -C worker typecheck && pnpm -C worker test`.
  Playwright starts its own dev server on 3621, and Next allows one dev server per folder: while the
  preview's `dev` (3630) is up, run e2e with `E6_PORT=3630`.
- **No CI in the repo** (`.github/workflows` doesn't exist): "green" means every command above plus a
  passing `pnpm build` locally and the Vercel preview build of the branch.
- **Read `AGENTS.md`.** This Next.js differs from your training data: read the guide in
  `node_modules/next/dist/docs/` before touching routing, config, CSP headers or lazy loading.
- **Cloudflare**: no `wrangler` is installed and no account is linked on this machine yet (Gate 0).
  Read the current Workers docs (developers.cloudflare.com) before writing the Worker: they change.

## 2. Decided (don't reopen) and must not regress

Decided by the owner on 2026-11-29 (PLAN §7): **a Cloudflare Worker** is the pass-through; **no email**
to Inkbunny first; **username + password** sign-in, giving an API sid and a website session; **the heart
favorites on Inkbunny** through the website's own form, as e6-sync does. Also fixed by the reviewed plan:
read-only and guest features ship first; Sources live in Settings, the three-way chip only on Following
and Favorites and only when both sites are on; Search stays one site at a time; For You stays e621-only
(fed by Inkbunny favorites only through the bridge, S3).

**Hard rules**

- **Never type the owner's password, sid or cookies yourself**, never read them out of storage, never
  print them. Signed-in checks: the owner signs in in the browser pane. Otherwise use the mock.
- **While the owner signs in, and on that tab afterwards**: no screenshot of the sign-in form, no
  `read_network_requests`, no console reads, no `javascript_tool`. Read only the visible result text
  (`get_page_text` / `find`) of a page built to show nothing secret. Password fields are
  `type="password"`; dev pages keep the sid in memory only and log nothing.
- **Actions on the owner's real Inkbunny account** (favoriting is public) are pressed by the owner, on a
  post they pick. You never press a real heart.
- **Never get past a robot check** (CAPTCHA, Turnstile, hCaptcha). Detect it, stop, fall back to
  "Open on Inkbunny".
- **Credentials go only to Inkbunny**, through the Worker, which stores nothing and logs no bodies.
  Never in a URL, never in a GET, never in a share link.
- **Pace Inkbunny**: ≤ 1 request/s per user, in a lane of its own; batches of 100. While developing,
  don't hammer the real site: unit tests and e2e use fixtures and a mock Worker.
- **No real art in anything committed**: Inkbunny fixtures are synthetic JSON with fake URLs and the
  existing blurred placeholders (`e2e/fixtures/img.png`, `clip.webm`).
- **JS budget**: first load stays ≤ 200 KB (it's at 199.5). All Inkbunny code is a lazy chunk (PLAN §6).

**Must not regress** (everything e621): Following and its marker, For You, Artists, Search, Results,
artist pages, comics, the player and all five styles, hearts, Follow, the blacklist, share and launch
links, old URLs (they're in the wild), the PWA and its update flow, the request lane under e621's 2 req/s,
the budgets, the viewer's Save and zoom (e621 uses the same-origin `/media` rewrite,
`next.config.ts:105-110`; Inkbunny needs its own path through the Worker), the userscript
(`public/e621-slideshow.user.js`), the `/post/[id]/card` link preview (Inkbunny links get none; say so
in UX.md), blacklist import, sign-out (`favs.reset()` must clear Inkbunny overlays too), and Remember for
a user with an Inkbunny account but no e621 one. A user who never turns Inkbunny on sees no change and
downloads no Inkbunny code.

---

## 3. Working files (`docs/inkbunny/`)

Short, dated, skimmable. Committed on the branch so the PR shows the reasoning.

- `PLAN.md`: the spec (exists). When reality differs from it, fix it there and log why in DECISIONS.
- `STATE.md`: the one file a fresh you reads first:
  ```
  # State
  Phase: <n — name>          Updated: <date time>
  Branch: <branch>           PR: <url or none>
  Worker: <url or none>      Owner checks pending: <ids or none>
  ## Next step
  <one concrete action>
  ## Checklist
  - [x] Phase 1 …
  - [ ] S2: Following inbox … (obligations: P3, P7)
  ## Blocked on
  <question ids, owner checks, or "nothing">
  ```
- `DECISIONS.md`: append-only. Date, decision, why, alternatives rejected.
- `QUESTIONS.md`: id, question, options, your recommendation, status.
- `ENGINEERING.md`: the Inkbunny architecture: modules, the Worker, the lazy-chunk boundary, data flow,
  storage keys, error map (Inkbunny error code → what the user sees).
- `UX.md`: the new and changed screens with every state (loading, empty, error, signed out, guest-blocked,
  robot check, Worker off).
- `REVIEWS.md`: every review round: reviewer, findings, what changed, what you declined and why.
- `TESTING.md`: manual test script and results, screenshots in `docs/inkbunny/shots/` (placeholder art).
- `OBLIGATIONS.md`: one row per proof obligation in PLAN §5: proof, obligation, test file and name,
  status. A slice can't close with one of its rows empty.

---

## 4. Review rounds (used by every phase below)

A **round** is: a fresh reviewer (a new subagent, **not a fork**, so it isn't anchored on your reasoning)
gets only what it needs and a sharp brief, reports findings, and you **check each finding against the
code or data before acting**. Log every finding with its outcome (fixed / declined + why) in REVIEWS.md.

**Repeat until a round finds nothing material, at least 2 rounds, at most 4.** If round 4 still finds
material problems: log them, write the situation in QUESTIONS.md, mark the slice `blocked` in STATE.md,
and go on with unblocked work. Never pass that gate without the owner.

**Worker changes after Gate 0** (any diff under `worker/`) get a code round and a security round, and a
fresh yes from the owner before each `wrangler deploy`. One yes covers one deploy.

Reviewer briefs by kind:

- **Plan**: `Plan` agent with PLAN.md, ENGINEERING.md, and the files it touches. "Find where this design
  breaks against the code as it is: missed call sites, wrong assumptions, races, budget overruns."
- **UX**: general agent with UX.md, PRODUCT.md, DESIGN.md and the wireframes (Phase 3) or screenshots
  of built screens (end of S1, S2, S4). "Critique as a picky mobile UX designer: confusing flows, dead
  ends, missing states, where Inkbunny vs e621 is unclear."
- **Design**: `impeccable-finish-reviewer` with DESIGN.md and screenshots of built screens at 375×812
  and 1280 (end of S1, S2, S4).
- **Code** (two per round, in parallel):
  1. The `code-review` skill at level `high` on the slice's diff.
  2. A fresh general agent given the diff, ENGINEERING.md, PLAN.md's proofs for this slice and
     OBLIGATIONS.md. "Prove or break each obligation. Hunt for: an Inkbunny id reaching e621 code, a
     credential in a URL/log/storage key, requests that skip the lane, wasted renders, leaks, races,
     cache mistakes, e621 regressions."
- **Security** (Gate 0, S2, Phase 6): the `security-review` skill plus a fresh agent briefed as an
  attacker: "Use this Worker as an open proxy, a login relay, a hotlink host or a way to read someone
  else's session. Make the app leak a password, sid or cookie."

---

## 5. Phases and gates

Don't start a phase until the previous gate is met. Record each gate in STATE.md.

### Phase 1 — Orient and ask

1. Read PLAN.md whole, the code in §1, e6-sync's Inkbunny client, and the current Cloudflare Workers
   docs (wrangler, CORS, rate limiting, env vars, streaming).
2. Re-grep every call site in PLAN P6: paths move. Record the current list in ENGINEERING.md.
3. Write `OBLIGATIONS.md` from PLAN §5.
4. **Ask the owner in one batch** (the question tool if you have one, ≤ 4 per call, recommendation
   first; otherwise write them in QUESTIONS.md and ask in chat):
   - Decision 5: first sign-in, last 7 days New? (recommended yes)
   - The Worker's address: a `workers.dev` name, or a subdomain of their domain (e.g.
     `ib.cumdump.dog`, which needs the domain on Cloudflare)?
   - Where the Inkbunny sign-in lives: Settings › Account under e621 (recommended), or its own row.
   - The allowed origins: production, localhost 3630/3640, Vercel previews of this project (recommended
     yes), and their phone's LAN origin for the final test (they tell you the address).
   Keep working on unblocked reading meanwhile. Log answers in QUESTIONS.md and DECISIONS.md.

**Gate:** questions answered, OBLIGATIONS.md written.

### Phase 2 — Gate 0: the Worker, proven live

No app features until this passes. The app side of Gate 0 is exactly: the `NEXT_PUBLIC_IB_WORKER` env
var and its CSP entries (PLAN §3 "App config"), and the dev page in step 6.

1. Write the Worker in `worker/`: its own `package.json`, `wrangler.toml`, `tsconfig.json`, vitest
   config, `typecheck` and `test` scripts; tests run the handler with plain `Request`/`Response`. **Keep it
   out of the app's tooling**: add `worker` to `tsconfig.json`'s `exclude` and to `eslint.config.mjs`'s
   ignores, so Cloudflare types don't clash with the DOM lib and `next build` doesn't typecheck it.
   Confirm `pnpm typecheck && pnpm lint && pnpm build` still pass. Routes and rules: PLAN §3, §7.3, §7.4.
   Keep each handler small and CPU-light (stream bodies; one regex for the form token).
2. Unit tests: allowlist, POST-only, the Origin-then-Referer rule, CORS echo vs refuse, image path rules,
   Range/ETag pass-through, `Cookie`/`Authorization` stripped, `Set-Cookie` dropped, manual redirects
   refused off-host, digits-only submission ids, rate limit hit, `IB_OFF`, robot-check detection,
   `/*-secure- … */` unwrapping, nothing logged.
3. **Review rounds** (§4): code + security, until clean.
4. **Owner step: Cloudflare account.** Ask the owner to run `npx wrangler login` themselves (it opens
   their browser) and to approve the first `wrangler deploy`. Deploying is outward-facing: get a clear
   yes in chat first. Never handle their Cloudflare credentials.
5. Live checks you can do alone (guest only), logged in TESTING.md:
   - `curl -X POST -F username=guest -F password= <worker>/api/login.php` returns a sid (P2).
   - A search through it; error 2 for a made-up sid.
   - A thumbnail, a screen file and a full file through `/img/` (P4); a `Range` request returns 206.
   - One video submission: mimetype, playback and seeking in the browser pane (P4, P5).
   - From `localhost:3630` in the browser pane: a fetch to the Worker succeeds; from another origin the
     CORS header is absent; a hotlinked image is refused.
6. **Owner step: sign in once and heart one post.** Build a throwaway dev page (`src/app/dev/ib-check`,
   calling `notFound()` unless `NODE_ENV === "development"`, deleted in Phase 6). It signs in with
   `fetch` (not a form post: `form-action 'self'`), keeps the sid and cookie in memory only, and has fav /
   unfav buttons for a submission id. It shows only: sid obtained y/n, website session y/n, robot check
   y/n, fav result, unfav result, and for the first 5 inbox items the **field names present and the time
   format** (P7's unverified field; no titles, no art). Ask the owner, in numbered steps, to open it in the
   browser pane, sign in **themselves**, type a submission id they don't mind faving, and press fav then
   unfav. Follow §2's sign-in rules while they do. Then ask them to check the post on inkbunny.net.
7. If any check fails, fix and repeat; if a robot check appears at website sign-in, record it in
   DECISIONS.md: the heart falls back to "Open on Inkbunny" for everyone, and S2 builds that fallback.
8. If the inbox time field isn't there, apply PLAN P7's fallback and re-prove P7 in PLAN.md before S2.

**Gate:** every check in step 5 and 6 passes (or the robot-check fallback is decided), P7's field
settled, Worker URL in STATE.md, review rounds logged.

### Phase 3 — Plan the app side, reviewed

Phase 3 needs no live Worker: **draft and review ENGINEERING.md and UX.md while Phase 2 waits on the
owner** (wrangler login, deploy yes, sign-in). Only Phase 4's code waits on both gates.

1. Write `ENGINEERING.md`: modules (`src/lib/ib/` client, adapter, queue; `src/state/ib*.ts`), the lane
   (≤ 1 req/s, priorities like the e621 lane), the lazy-chunk boundary and how a screen loads it, id brand
   and `siteOf` (P6), routes, storage keys, error map, how the e2e mock fakes the Worker (route intercepts
   on the Worker origin in `e2e/mock.ts` or a sibling `e2e/ib-mock.ts`), the CSP and SW changes.
2. Write `UX.md` for the new and changed screens: Settings › Sources; Inkbunny sign-in (with the one plain
   line about the password passing through the Worker); Inkbunny artist page; Inkbunny favorites by name;
   Popular and search; the Following inbox (New, Updated, divider, 1,911-unread first run); the heart's
   states (ok, friends-only, signed out, robot check → Open on Inkbunny); guest-blocked posts; Worker off;
   the Both chip and "Inkbunny posts are missing · Retry". Follow DESIGN.md: reuse the v6 parts, no new
   visual language. Mark which site a post is from in a way that's quiet but always there.
3. **Review rounds** (§4): Plan on ENGINEERING.md; UX on UX.md. Then show the owner a short published
   Artifact with the flows and simple wireframes, and ask for an OK.

**Gate:** both reviewed clean, owner OK on UX.

### Phase 4 — Build in slices

Order: **S1 Guest → S2 Signed in → S3 Bridge → S4 Both** (PLAN §8). Split a slice (S1a, S1b…) when it
grows past what one context can review well; log the split in DECISIONS.md.

**S1 Guest** (P1, P4, P5, P6, P12). **First make room under the 200 KB budget** (PLAN §6); if you
can't, ask the owner before going on. Lazy chunk; Inkbunny client and lane; `adaptSubmission`; id brand,
`siteOf` and every P6 call site; Inkbunny routes; artist pages with avatars, gallery and scraps; public
favorites by name; Popular by favs; keyword search with autocomplete; player and all five styles;
multi-page posts as comics; CSP and SW; kill switch and per-visit cap in the app.

**S2 Signed in** (P3, P7, decisions 3–5). Sign-in sheet, both sessions, Remember; PRODUCT.md principle 4
updated in the same commit; Following inbox with marker M, threshold T, New, Updated, divider, rid
expiry; watched artists; your favorites with stars; the heart (with every fallback); sign-out (calls
`api_logout`, forgets both sessions) and "Inkbunny signed you out"; owner checks P3 and P7 (step 6
below). P3's day-long half goes in STATE.md "Owner checks pending" and doesn't block S2; it must be
settled before Phase 6.

**S3 Bridge** (P9 linking, P10, P11). `md5:` lookup in the e621 lane; matched posts gain e621 tags for
the blacklist and the e621 heart; Inkbunny favorites feed For You through matched e621 posts only; artist
bridge with confirm for same-name guesses; cache a week.

**S4 Both** (P8, P9 dropping). Sources in Settings; the chip on Following and Favorites when both are on;
`MergedQueue` meeting every P8 condition; twins dropped by the P9 rule; Following with both markers.

For **every slice**:

1. Implement. Small modules named for what they do. Fill OBLIGATIONS.md rows with the tests that prove
   them.
2. Unit tests (`src/lib/__tests__`) for logic, including each obligation; Playwright e2e for the flows
   against the mocked Worker; a regression e2e that a user with Inkbunny off loads no Inkbunny chunk.
3. `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e` and the Worker's tests: all green.
4. **Budgets**: run `e2e/budgets.spec.ts` against a production build as its header says. First load
   ≤ 200 KB; log the number in REVIEWS.md.
5. **Review rounds** (§4, code; plus security for S2; plus UX and design on the built screens at the
   end of S1, S2 and S4): until clean, at least 2.
6. Manual check in the browser pane at 375×812 and 1280 against the mock; for S1 also against the real
   Worker as a guest (gently: a few pages). For S2, ask the owner to sign in in the pane and walk the
   P3/P7 checks while you read only what the screen shows.
7. Commit with a clear message and the attribution trailer. Update STATE.md and OBLIGATIONS.md.

### Phase 5 — Manual testing, for real

1. Start `dev` via preview tooling (`.claude/launch.json`) and walk `TESTING.md` at 375×812 and 1280:
   Inkbunny off (nothing changes, no chunk), guest browsing, artist page, favorites by name, Popular,
   search, player in every style, a multi-page comic, a video, sign-in (owner types), Following inbox and
   marker across a reload, the heart and un-heart (the owner presses them, on a post they pick),
   robot-check fallback (mocked),
   sign-out, Worker off (`IB_OFF` on a preview Worker or mocked 503), bridge matches, Both on Following
   and Favorites, one site failing in Both, every e621 flow in §2's must-not-regress list.
2. Run the `break-ui` skill on the new screens (long usernames, 0 / 1,911 unread, 51-page comics, huge
   favorite counts, keywords with spaces and emoji).
3. Log results and screenshots (placeholder art) in TESTING.md. Fix, retest.

**Gate:** every flow passes; no console errors; budgets hold.

### Phase 6 — Ship to draft

1. Final review on the whole branch diff vs `main`: `code-review` at `high`, plus two fresh agents in
   parallel (security; integration with e621 features). Fix; log.
2. Delete `/dev/ib-check`. Check no credential, sid or real art is in the diff
   (`git diff main --stat`, grep for `sid=`, `password`, `metapix`).
3. Update README (Inkbunny section, screenshots via `pnpm screenshots` with placeholder art) and propose
   Tier 3 (watch/unwatch) in QUESTIONS.md.
4. Push over HTTPS with gh's credentials (SSH here is the wrong account). Pushing starts a Vercel
   preview build; that preview's origin must be in the Worker's allowed origins to try Inkbunny on it.
   `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push https://github.com/FoxHyena/e621_slideshow.git HEAD:refs/heads/<branch>`
5. Open a **draft** PR against `main`: summary, screenshots, decisions, the Worker's URL and how to
   redeploy it, OBLIGATIONS.md status, known gaps, test plan. Don't merge.
6. Run `NEXT_PUBLIC_IB_WORKER=<worker> pnpm build` (the `prod` launch config runs `pnpm start` with no
   build), then start `prod` and give the owner the local URL, a 5-step try-it list, and how to open it
   on their phone over the LAN (their LAN origin must already be in `ALLOWED_ORIGINS`; if it isn't,
   that's a Worker config change and needs their yes).

---

## 6. How to work

- **Ask, don't guess, on product questions.** Batch them, recommendation first, keep doing unblocked work.
  Don't ask what the code, PLAN.md or the Inkbunny API page can answer.
- **Owner steps are scheduled, not sprung**: when a step needs them (wrangler login, deploy, signing in,
  picking a post), say exactly what to do in numbered steps and what you'll do once it's done.
- **Stay on scope.** New ideas go in QUESTIONS.md as proposals.
- **Small, reviewable commits**, each passing every check.
- If PLAN.md is wrong (an API behaves differently, a file moved), trust what you observe, fix PLAN.md, log
  it in DECISIONS.md, and re-check every proof that leaned on it.

## 7. Done means

- [ ] Worker deployed; Gate 0 checks logged; owner signed in and hearted through it.
- [ ] Every row in OBLIGATIONS.md has a passing test.
- [ ] REVIEWS.md shows ≥ 2 clean-ending code rounds per slice, security rounds for Gate 0, S2 and the
      final pass, a plan review and a UX review.
- [ ] TESTING.md shows a full manual pass at phone and desktop sizes; budgets hold.
- [ ] No regressions in §2; Inkbunny off downloads no Inkbunny code.
- [ ] Draft PR open, CI green, description complete; app running locally with the URL handed over.
- [ ] STATE.md says "Phase: done" with links to the PR, the Worker and the local URL.
