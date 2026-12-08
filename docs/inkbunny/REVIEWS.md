# Reviews

## 2026-11-29 — Goal script review (before any build)

Reviewer: fresh general agent, given GOAL.md, PLAN.md, docs/path-a/GOAL.md, the code and e6-sync. All
findings were checked against the code before changing the text; all 12 accepted.

| # | Finding | Change |
|---|---|---|
| 1 | `worker/` would break `pnpm typecheck`, lint and `next build` (`tsconfig.json` includes `**/*.ts`) | Gate 0 step 1 excludes it; the Worker has its own tsconfig, vitest and scripts |
| 2 | Preview `dev` on 3630 collides with Playwright's dev server; `prod` launch has no build | `E6_PORT=3630` rule; `pnpm build` with the Worker env before `prod` |
| 3 | How the app learns the Worker URL was unspecified; CSP blocks it; `form-action 'self'` blocks a form post; dev page would ship | `NEXT_PUBLIC_IB_WORKER` feeds the CSP; sign-in by `fetch`; dev page `notFound()` outside dev |
| 4 | Origin allowlist missed the LAN phone test and previews; no rule for `<img>` (Referer, no Origin) | `ALLOWED_ORIGINS` env, Origin-then-Referer rule, CORS on images for Save |
| 5 | Owner-check stalls: a day-long P3 check, round-4 dead end, serial Phase 2/3, a question PLAN already answered | Pending owner checks; blocked-slice rule; Phase 3 runs during Gate 0 waits; question replaced |
| 6 | P6 gaps: favorites are per submission but ids per page; `play=` missing; new routes need page files; wrong storage lines | All added to P6 with tests |
| 7 | 0.5 KB headroom can't hold P6's first-load parts | Make room first in S1; raising the budget is the owner's call |
| 8 | Worker security: stateless counter, login oracle, header leaks, redirects, cap exhaustion, cookie handling | Rate Limiting binding, header hygiene, manual redirects, 429/1015 = resting, cookie in POST body, principle 4 wording |
| 9 | Agent could see secrets in the pane via network/console/JS reads | Rule: none of those on the sign-in tab; page shows nothing secret |
| 10 | Built UI never got a design/UX review; Worker redeploys unreviewed; "CI green" undefined | UX + design rounds at end of S1/S2/S4; Worker diff rule; CI = local build + Vercel preview |
| 11 | P7's inbox time field never verified | Gate 0 dev page shows field names and format; fallback key defined |
| 12 | Missing must-not-regress items | Save/zoom, userscript, link preview, blacklist import, `favs.reset()`, Remember without e621 |

## 2026-11-29 — Gate 0, round 1 (the Worker, commit 44ae366)

Three reviewers in parallel: the `code-review` skill at `high` on the diff; a fresh general agent
proving or breaking OBLIGATIONS rows O2.1–O2.4, O4.1–O4.3, O12.3, OW.1–OW.6; a fresh agent briefed as
an attacker (security). Each finding was checked against the code before acting. Before the round the
Worker's own tests had already caught one bug: a 304 counted as a redirect (fixed in 44ae366).

Obligations reviewer: every listed row holds; no credential leak found (password, sid and cookie only
in POST bodies, no echo, no Set-Cookie, `no-store`). Attacker: routing, path rules, redirects, CORS,
CSRF, header/cookie injection and caching attacks all fail; material risk is the design (below).

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | The website session (HttpOnly on inkbunny.net, whole-account access) would sit in JS-readable storage, worse than "same exposure as e621's key" (attacker, material) | **Fixed**: the Worker seals the jar with AES-GCM under a Worker secret `JAR_KEY` (`src/seal.ts`); `/web/login` returns `session` (sealed), `/web/fav` takes only `session`. A stolen blob works only through this Worker, only for hearts. Blobs > 400 days refused. PLAN §3/§7.3 updated, DECISIONS logged. The app-wide nonce CSP is out of this goal: QUESTIONS Q6. |
| 2 | Cookie values with `=` / `,` / quotes silently dropped (code-review, obligations, attacker) | **Fixed**: value class allows `=` and `,`; surrounding quotes stripped; tests with base64 padding, Expires commas, several Set-Cookie lines |
| 3 | Login relay / guessing oracle: per-IP key only, IPv6 rotation inside a /64, a missing binding means no limit (attacker) | **Fixed**: IPv6 keyed by /64; member sign-ins also limited per username (SHA-256 key, name never sent to the limiter) and by a global `SIGNIN_CEILING` (60/min); guests only per client (a shared "guest" key would cap every visitor); sign-in fails closed without `LOGIN_LIMIT` |
| 4 | Two hits per sign-in at 5/min leaves 2 sign-ins a minute (obligations) | **Fixed**: `LOGIN_LIMIT` 10/min |
| 5 | Body cap trusts Content-Length; a chunked body is buffered whole (all three) | **Fixed**: counted stream read, cancelled past 16 KB; tests for chunked and declared |
| 6 | 304/204 with a non-null body throws → 502 (code-review) | **Fixed**: null body for 101/204/205/304 on both pass-throughs; test with an empty-stream 304 |
| 7 | Content-Length copied while the runtime decodes a compressed body (code-review, obligations) | **Fixed**: dropped when upstream had `Content-Encoding`; TESTING G9 checks live |
| 8 | Exceptions outside `try` (bad config regex, limiter throwing) become a bare 1101 with no CORS (code-review, obligations) | **Fixed**: whole handler inside `try`; regexes compiled once, an invalid one matches nothing |
| 9 | 307/308 lose the POST body (code-review, obligations) | **Fixed**: 307/308 repeat method and body; 301/302/303 become GET |
| 10 | Robot check only read on the last sign-in page (obligations) | **Fixed**: checked on the `login_process` reply too |
| 11 | 429/5xx/Cloudflare 52x from Inkbunny reported as `refused` (obligations) | **Fixed**: `busy` result on every website step |
| 12 | Pass-throughs not inert: an uploaded SVG/HTML could run on workers.dev (obligations, attacker) | **Fixed**: `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'` on `/img` and `/api` |
| 13 | `robotCheck` matches bare words in user text ("turnstile") (attacker) | **Fixed**: widget attributes, classes and script hosts only (`data-sitekey` covers all three widgets) |
| 14 | Origin regexes loose: LAN octets up to 999, 5 octets; preview `[a-z0-9-]+` matches `…-evil-foxhyenas-projects` (obligations, attacker) | **Fixed**: exact octets per private range; preview = 9-char deploy hash or `git-<branch>`. Tests read the regexes from `wrangler.jsonc` itself. The `git-` form keeps a theoretical team-slug ambiguity: hygiene only, accepted. |
| 15 | Redirect-limit error named OffHost (code-review) | **Fixed**: `RedirectRefused` |
| 16 | No Set-Cookie assertion on `/web/fav` (code-review) | **Fixed** |
| 17 | 10 ms CPU unmeasured: whole-page regexes (obligations) | **Measured, declined to slice**: the three regexes take 1.2 ms on a 1 MB synthetic page, decode 0.3 ms (M-series; Cloudflare's CPUs maybe 2× slower). Real pages are a few hundred KB. Slicing could cut off the form token. |
| 18 | Unmetered 403/404/OPTIONS; 600/min per IP lets a few IPs spend the 100k/day (attacker) | **Declined**: a limiter call doesn't save the invocation the request already cost; lowering the per-IP cap breaks fast grid scrolling. Real fix is a custom domain with a WAF rule in front (Q5 follow-up). The app treats 1027 as "resting"; e621 is unaffected. |
| 19 | Referer is forgeable, so non-browsers can hotlink (attacker) | **Declined**: documented as hygiene in PLAN §3; signed image URLs cost a round of design for little. |
| 20 | OPTIONS ignores `IB_OFF` (obligations, nit) | **Declined**: a preflight does nothing; the request after it gets the 503. |

Tests: 40 → 60, all passing; Worker typecheck clean; `wrangler deploy --dry-run` 17.4 KiB.

## 2026-11-29 — Gate 0, round 2 (the Worker after round 1, commit 0e1ac0c)

Three fresh reviewers: the `security-review` skill (no findings at ≥ 8 confidence); a fresh agent with
the `code-review` skill at `high`, which also ran the handler in local workerd against a fake upstream;
a fresh attacker agent. Each finding was checked against the code before acting. Both agents found the
same material bug, so round 3 is required.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | Field smuggling: the Worker keyed `form.get("username")` (the first value) but forwarded the raw body; PHP reads the last duplicate and trims leading spaces off field names, so `username=guest&username=victim` passed as a guest, past the per-username limit and the ceiling (code-review, attacker; **material**) | **Fixed**: sign-ins take exactly one `username` and one `password` and nothing else (400 otherwise, before any limiter or upstream call), multipart too; the API sign-in body is rebuilt from them; the username is trimmed and keyed NFKC + lower case; control characters refused. 6 tests |
| 2 | A malformed `JAR_KEY` fails after the password went to Inkbunny (502), and every heart reads signed-out (code-review, attacker) | **Fixed**: `keyUsable` checked before anything goes upstream on every website route, 503 otherwise. Test with three bad keys × three routes |
| 3 | A login jar over `JAR_MAX` seals but can never be opened (code-review) | **Fixed**: login answers `changed`; a heart keeps its result and the old session. 2 tests |
| 4 | Robot check false positives: text naming the hosts, or a challenge script on signed-in pages, read as `robot` and disable hearts for the visit (code-review, attacker) | **Fixed**: markup only (`data-sitekey=`/class attributes, `<script src>` hosts incl. `/cdn-cgi/challenge-platform/`), and never on a signed-in page with a form token. Gate 0 O3 confirms the live sign-in page reads `no` |
| 5 | The per-username key is spent before the sign-in, so anyone can hold a member's sign-in shut (code-review, attacker) | **Accepted**, in PLAN §3: inherent to limiting per name; signed-in apps and guests unaffected; the limit is per location and per minute |
| 6 | A stolen sealed session can be kept alive past 400 days by hearting; signing out in the app leaves the website session live on Inkbunny (attacker) | **Fixed**: a reseal keeps the first time `t`; new `/web/logout` follows the page's own `logout_process.php` link (on inkbunny.net only, `&amp;` decoded). 5 tests; TESTING O7 checks live |
| 7 | IPv4-mapped IPv6 clients all share one key (code-review, attacker; unreachable behind Cloudflare) | **Fixed**: `::ffff:a.b.c.d` → `ip:a.b.c.d` |
| 8 | Only `LOGIN_LIMIT` fails closed (code-review) | **Fixed** for sign-ins: 503 without `SIGNIN_CEILING` too. `FAV_LIMIT`/`ALL_LIMIT` stay optional: both are declared in `wrangler.jsonc`, and their absence costs volume, not a credential |
| 9 | Nits: `If-Range` not forwarded; dead `getAll` fallback and a stale tsconfig comment; no test for a future-dated seal or HEAD with an upstream body (code-review) | **Fixed**, each with a test where it applies. The "streams" test's object-identity check is kept as a Node-side proxy; G9 checks streaming live |

Tests: 60 → 78, all passing; Worker typecheck clean; `wrangler deploy --dry-run` builds. The dev page
(`/dev/ib-check`) also signs out through `/web/logout`.

## 2026-11-29 — Gate 0, round 3 (commit 13a9c79)

Three fresh reviewers: the `security-review` skill (no findings); a fresh agent with `code-review` at
`high`; a fresh attacker agent (no material findings: no credential leak, no limit bypass, no off-host
steering). The code reviewer rated two status bugs material (wrong results, no secret involved), so
round 4 runs. Note: while fixing, `npx prettier` was run on three app files; prettier isn't a project
dependency, so npx fetched it from npm. Not repeated.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | Cloudflare's managed challenge loads its script from inline JS, so no marker matched: a heart read `signed-out` (the app would loop on sign-in), a sign-out `ok` (code-review, **material**; attacker, nit) | **Fixed**: `_cf_chl_opt` and inline `/cdn-cgi/challenge-platform/` paths (not the background `scripts/jsd` beacon) count, and so does `cf-mitigated: challenge`. 3 tests |
| 2 | `/web/logout` said `ok` on any page without a sign-out link (a 403/404/500), so the app dropped a still-live session (code-review, **material**) | **Fixed**: `ok` / `signed-out` only on a 2xx page linking to `login.php`; else `changed`. Same rule for a heart's `signed-out`. 7 tests |
| 3 | `signedIn` matched the bare words `logout_process.php` anywhere, e.g. in a description (attacker) | **Fixed**: needs an `href` to it. A description with such a link can still mislabel an expired session's heart as `refused` (wrong status, no secret): accepted |
| 4 | The hex spelling of an IPv4-mapped address (`::ffff:c000:2a1`) still shared one key (code-review) | **Fixed**: every spelling expands and folds to `ip:a.b.c.d`. Test |
| 5 | Per-username key could miss names Inkbunny treats as one (accents, soft hyphen, zero-width, dotless i) (code-review nit, attacker) | **Fixed**: keyed by a skeleton (NFKD, marks and format characters dropped, letters and digits only, case-folded). Over-merging only widens the accepted lockout. 2 tests |
| 6 | A jar over the cap at login orphaned a live session; at a heart the app kept a possibly dead blob (code-review) | **Fixed**: both end that session through `webLogout`; login says `changed`, the heart `signed-out`. 2 tests |
| 7 | Guest sign-ins skip the ceiling; `/web/login` with `guest` costs three upstream fetches (attacker) | **Fixed** for `/web/login`: refuses the guest (400). API guest sign-in stays per-client limited (one fetch). Test |
| 8 | No AAD on the seal (attacker, nit) | **Fixed**: AES-GCM additional data `ib-jar-1`. Test |
| 9 | `workerOrigin` refused a trailing newline, upper case, `:443` (code-review, nit) | **Fixed**: trimmed, parsed, any bare origin accepted; whitespace inside, `?`, `#`, paths, credentials still refused. Test |
| 10 | Dev page: a second sign-in dropped the held sid/session without signing out (code-review) | **Fixed**: Sign in is disabled while anything is held |
| 11 | ENGINEERING.md still said sign-out calls only `api_logout` (code-review) | **Fixed** |
| 12 | `git-` preview origins can be minted by another Vercel team; any private LAN address on 3640 passes (attacker) | **Declined**, as in round 1 #14 and DECISIONS Q4: Origin checks are hygiene; such a page can't reach the app's storage |

Tests: 78 → 91 Worker, all passing; app typecheck, lint, tests and build pass; in a production build
`/dev/ib-check` answers 404 (its client code sits in a chunk only that route loads).

## 2026-11-29 — Gate 0, round 4 (commit 8381a5c; the last round GOAL §4 allows)

Three fresh reviewers: the `security-review` skill (no findings); a fresh attacker agent (no material
findings); a fresh agent with `code-review` at `high` that also read all of worker/src (two material).
Because round 4 still found material problems, the gate waits for the owner: QUESTIONS Q7, STATE
`blocked`. Both are fixed below with tests, so the owner's choice is to close the gate or run a fifth
round.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | `workerOrigin` lets `; , ' * !` through: `new URL` accepts them in a host, and the origin goes into the CSP, so `https://w.example;img-src *` adds a directive. Owner-set at build time: a footgun, not an attack (code-review, **material**) | **Fixed**: the host must be a plain DNS name or an IPv6 literal. 7 more refusal cases in the app test |
| 2 | Round 3's skeleton was also the guest test: `guest_`, `_guest`, `Gue_st`, `g.u.e.s.t` read as the guest and skipped the per-name limit and the ceiling (on `/web/login`, a member so named could never heart) (code-review, **material**; attacker, minor) | **Fixed**: only the exact guest (NFKC, trimmed, any case) is the guest; the skeleton is only the limiter key. 3 tests |
| 3 | The skeleton missed letters NFKD keeps whole (ß, ø, ł, æ…) and other scripts' digits (`user٣` vs `user3`) (attacker) | **Fixed**: spelled out / folded to ASCII digits. Test |
| 4 | Cloudflare's background `jsd` beacon (`/h/b/scripts/jsd/…`, `/jsd/oneshot`) matched round 3's challenge pattern: a sign-in page carrying it would always read `robot` (code-review) | **Fixed**: only the challenge's own paths (`orchestrate`, `chl_page`, `chl_api`, `jsch`) and `_cf_chl_opt` count. 2 tests |
| 5 | A heart whose rotated jar is oversize said `signed-out` though the heart happened (code-review, attacker) | **Fixed**: the heart keeps its own result, sends no session; that session is ended on Inkbunny, so the next heart meets a signed-out page and the app asks for a sign-in |
| 6 | The oversize-jar sign-out's own result is ignored (attacker) | **Declined**: login answers `changed` either way and there's nothing further the Worker can do; Inkbunny's jars are a few short pairs, so this is not expected to happen |
| 7 | Dev page: Sign out forgot the sid/session even after `busy` or `robot` (code-review) | **Fixed**: forgets only what was ended (`ok`; API `success` or error 2) and says what is still held |
| 8 | Nits: names with no letters or digits shared one bucket; the AAD makes older blobs unopenable; NAT64 keys on its /64 (code-review, attacker) | **Fixed** the first (such a name keys on itself). The AAD change only matters for blobs sealed before it, and nothing is deployed yet. NAT64 is unreachable behind Cloudflare: accepted |

Tests: 91 → 99 Worker, all passing; app typecheck, lint and tests pass.

## 2026-11-29 — Gate 0 live fix, round 1 (commit d442f15)

The first deploy's guest checks (TESTING.md) found Inkbunny answering about 4 in 10 calls from the
Worker with an empty 200, and full files 302-ing from `sf` to `tx1.ib.metapix.net`. The fix (retry an
empty 200; follow file-host redirects) got a code round and a security round (GOAL §4, Worker changes
after Gate 0): the `security-review` skill (no findings), a fresh `code-review` high agent, a fresh
attacker agent (nothing material; Location parsing tricks all held).

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | The heart's post was never retried: an empty 200 read as `refused` though the heart may have taken (code-review, **material**) | **Fixed**: add/remove are safe to repeat, so the post is tried again like a page; still empty → `busy`. The sign-in's password post stays single (its `/s/1` check decides). 2 tests |
| 2 | Retries weren't charged to any limiter: every call could cost 3 upstream requests, a counted sign-in up to 3 password checks; immediate retries meet the same run of empties (attacker, code-review) | **Fixed**: each extra try is charged to `ALL_LIMIT` (and `LOGIN_LIMIT` for a sign-in) per client, 429 when spent; a pause of 150 ms × try before each retry. Test |
| 3 | API replies were read whole with no cap (code-review, attacker) | **Fixed**: an empty reply is told apart by its first chunk; everything else streams as before. Test that only the first chunk is read before answering |
| 4 | A redirect with no or an empty `Location` resolved to the same URL and was fetched again (both) | **Fixed**: refused at once, as is a redirect back to the same URL. Test |
| 5 | Website routes now make more upstream calls (login up to 7); the "three-fetch relay" comment is stale (attacker) | **Fixed** the comment and PLAN §3. The sign-in limiters still count each sign-in; accepted |
| 6 | A retried guest `api_login` may leave an orphan guest session upstream (attacker) | **Accepted**: guest sessions are cheap and expire; members' sign-ins only repeat on an empty answer |
| 7 | `FILE_HOST` takes any single label under `ib.metapix.net` (code-review) | **Declined**: needs control of Inkbunny's DNS; the node names (`sf`, `tx1`, …) aren't documented, so an allowlist would break on the next one |
| 8 | Docs: STATE contradicted itself; PLAN said "never from a home line" on 4 tries and worded the redirect rule loosely (code-review) | **Fixed** |
| 9 | Test gaps: retry stop, empty after a redirect, empty heart post, no Location, HEAD through a redirect (code-review) | **Fixed**: 6 tests |

Tests: 106 → 112, all passing.

## 2026-11-29 — Gate 0 live fix, round 2 (commit 108bf6a)

Fresh reviewers on 46a358d..108bf6a: the `security-review` skill (no findings), a `code-review` high
agent (one material), an attacker agent (nothing material, six smaller items).

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | An empty 200 to the sign-in's password post, then a signed-out `/s/1`, read as `refused` (a wrong password) though it says nothing about the password (code-review, **material**) | **Fixed**: `visit` marks a page `empty`; that case is `busy`. Test, and a test that a real signed-out answer is still `refused` |
| 2 | Website routes' retries and redirects weren't charged to any limiter (attacker, code-review) | **Fixed**: every upstream fetch after a request's first, on every route, is charged to `ALL_LIMIT` per client (`metered` in index.ts); spent part way → 429 busy. 3 tests |
| 3 | A member's API sign-in retry was charged per client only, not per name or to the members' ceiling (attacker) | **Fixed**: a retry costs the same three as a sign-in. Test |
| 4 | A heart post that went up twice and then got a "no" read as `refused`; the first may have taken (attacker) | **Fixed**: `busy` when the post was retried. Test |
| 5 | `nonEmpty` skipped zero-length chunks without limit and waited for the first chunk without a timeout (attacker) | **Fixed**: more than 8 zero-length chunks count as empty; a first chunk later than 10 s is `503 busy`. 2 tests |
| 6 | The API `logout` was retried; its empty answer may already have ended the sid (code-review) | **Fixed**: sent once; an empty answer is busy, and the app's next sign-out finds the sid gone or not. Test |
| 7 | The storage redirect's target path wasn't checked like the asked-for path (attacker) | **Fixed**: the target must be a file path too (`files|thumbnails|usericons`, no `..` or `//`). Test |
| 8 | Docs: "login up to 7" upstream calls was wrong (more with redirects and retries) (attacker) | **Fixed**: PLAN §3 now says what bounds it: each fetch after the first is charged |
| 9 | (found while fixing) The "tampered session" test changed the wrong character, so about 1 run in 64 it tampered nothing and failed | **Fixed** the test |

Tests: 112 → 124, all passing.

## 2026-11-29 — Gate 0 live fix, round 3 (commit 2fac2e6)

Fresh reviewers on 46a358d..2fac2e6: the `security-review` skill (no findings), a `code-review` high
agent (3 material), an attacker agent (1 material, 4 minor). Merged where they overlap.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | A heart post answered 5xx (a 504 may have done the work) or a 403 page read as `refused` (attacker, **material**) | **Fixed**: `busyStatus` is any 5xx, 408 and 429; a 4xx or a page that isn't Inkbunny's JSON is `changed`; `refused` only for Inkbunny's own JSON "no". 3 tests |
| 2 | A page still an empty 200 after its retries (the sign-in form, `/s/<id>`, the sign-out's pages) read as `changed` (code-review, **material**) | **Fixed**: every page check treats it as `busy`. Test |
| 3 | A limit spent part way through a website route, after the password or heart was posted, lost the result: an orphaned session, a dropped rotated cookie (code-review **material**, attacker) | **Fixed**: once a form is posted, the follow-ups are still charged but always run (bounded by HOPS and EMPTY_RETRIES). Test |
| 4 | A retried API `login` can leave the first sid orphaned when only its answer was lost (code-review, material) | **Accepted**: that sid never reached anyone and expires; the app retrying would make the same second sid, and one try would fail ~4 in 10 sign-ins |
| 5 | A 4xx to the password post, then signed out, read as a wrong password (attacker) | **Fixed**: `refused` only after a 2xx answer and a plainly signed-out `/s/1`; otherwise `changed` (5xx `busy`). 2 tests |
| 6 | The signed-in test on `/s/<id>` can be fooled by a sign-out link in someone's description (attacker) | **Fixed**: a plain "no" from Inkbunny is checked against the fixed `/s/1` page; signed out there → `signed-out`. Test |
| 7 | Only the API's first chunk had a time limit: headers and website pages could wait forever (attacker, code-review) | **Fixed**: every upstream fetch gives up after 10 s without headers (`patient`, aborts the fetch), and a website page's body after 10 s (`inTime`): `503 busy`. A picture's body still streams as long as it takes. Declined: retrying a late first chunk (3 × 10 s is too long to make someone wait). 2 tests |
| 8 | The storage redirect refused %-escaped file names (code-review) | **Fixed**: a path may hold `%XX` escapes, and is checked for `..`, `//` and `\` both as sent and decoded. 2 tests |
| 9 | The sign-out link, and a post's redirect hop, were repeated on an empty answer, though the first may have ended the session (code-review) | **Fixed**: `visit`'s `repeatable` defaults to GET-only and the sign-out link passes false; hops of a post count as the post. 2 tests |
| 10 | If the password post always comes back empty, a wrong password reads `busy` every time (code-review) | **Accepted**: an empty answer says nothing; `busy` is the honest result |

Tests: 124 → 136, all passing. Round 3 still found material bugs, so a fourth round follows (GOAL §4:
at most four; still material after round 4 → QUESTIONS and the owner).

## 2026-11-29 — Gate 0 live fix, round 4 (commit 322782a; clean)

Fresh reviewers on 46a358d..322782a: the `security-review` skill (no findings), a `code-review` high
agent (5 minor, none material), an attacker agent (nothing material, 5 minor). **No material finding:
the live fix's review is closed** (GOAL §4). The minors change no result a user relies on and open no
path past a limit; they are left for the next Worker change, which gets its own rounds, so the code
deployed is the code reviewed.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | A heart post that redirects and whose landing page is empty retries the GET, not the post; the comment "a post's hops count as the post" is wrong for the heart (code-review) | **Deferred**: result is `busy` either way; fix the comment, or stop retries after a hop |
| 2 | A Busy (timeout or a spent limit before the post) mid-heart or mid-sign-in drops a rotated cookie or orphans a fresh session (both) | **Deferred**: self-healing (the next heart asks for a sign-in; sessions expire); fix by returning the jar with `busy` |
| 3 | The image path takes any `%XX`, control characters included (`%00`, `%0d%0a`), to the fixed file host (code-review) | **Deferred**: host fixed, no header or host reach; reject decoded control characters next time |
| 4 | After a web post, the follow-ups (up to ~5 per heart, ~20 per sign-in) run on a spent ALL_LIMIT (both) | **Accepted for now**: bounded by HOPS and EMPTY_RETRIES and gated per request by FAV_LIMIT / the sign-in limits |
| 5 | A retried add that took and then says "no" shows `busy`; a second tap may toggle (code-review) | **Deferred**: read the heart's state from `/s/<id>` after a retried post |
| 6 | `webLogout` says ok for a 2xx page without a sign-out link after following it (attacker) | **Deferred**: `/s/1` is checked first; re-check `/s/1` next time |
| 7 | ALL_LIMIT and FAV_LIMIT fail open if their binding goes missing (attacker) | **Deferred**: both bound in wrangler.jsonc; fail closed next time |
| 8 | `..` inside a file name (`a..b.png`) and `( ) ' ~ + ,` are refused (attacker) | **Watch**: only if a picture fails live |

## 2026-11-30 — Port to Vercel, round 1 (commit 5960cbf)

Fresh reviewers on f11e66d..5960cbf (PLAN §3b, the `/ib` routes in the app): the `security-review`
skill (no findings), a `code-review` high agent (6 minor, none material), an attacker agent (nothing
material, 6 minor). Merged where they overlap. Fixed anyway, since the port isn't deployed yet.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | Two route files (`api/[script]`, `web/[action]`) each had their own limiters, so every limit was doubled (both) | **Fixed**: one catch-all route `src/app/ib/[...path]` |
| 2 | The limiter's 10,000-key cap dropped the oldest live window, so a flood of new keys (many IPv6 /64s) reset a username's or the members' count (both) | **Fixed**: full of live windows, a new key is refused (fails closed). Test |
| 3 | `x-real-ip` / `x-forwarded-for` are whatever the client says off Vercel; all clients without them share `ip:unknown` (both) | **Fixed in part**: only a value that parses as an IP counts (`isIP`). Production's domain points straight at Vercel (checked: CNAME to Vercel, `server: Vercel`), which sets both headers. Kept: the shared `ip:unknown` bucket, only reachable off Vercel. Tests |
| 4 | `maxDuration` 60 s didn't cover the worst case (several visits × hops × 10 s + 10 s): the platform's bare 504 instead of `busy`, a sign-in or heart half done (code-review) | **Fixed**: a whole-request deadline. No new fetch after 45 s unless a form was posted, none after 270 s; `maxDuration` 300 s. 3 tests |
| 5 | A trickled request body had no time limit (attacker) | **Fixed**: each chunk within 10 s (`inTime`), else 503 busy |
| 6 | A timed-out page body wasn't cancelled, so its connection stayed open on a warm instance (code-review) | **Fixed**: `textInTime` reads the body itself and cancels it on timeout. 2 tests |
| 7 | The Q8 probe route could be abused on a preview without Vercel Authentication (attacker) | **Fixed**: deleted (its test is done) |
| 8 | Comments still said "Worker secret", `env-server.ts`, `index.ts`, `src/seal.ts` (code-review) | **Fixed** |
| 9 | The in-memory limits count per function instance, so they scale with how many instances run (attacker) | **Owner question**: QUESTIONS Q9 |

A second round follows (GOAL §4: at least two).

## 2026-11-30 — Port to Vercel, round 2 (commit d182925)

Fresh reviewers on f11e66d..d182925: the `security-review` skill (no findings), a `code-review` high
agent (2 rated important, 5 minor), an attacker agent (2 material, 7 minor; round-1 fixes confirmed).
Merged where they overlap.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | A request body dripped a byte every 9 s passed the per-chunk 10 s limit, so one request held a function for 300 s; 600 a minute per IP (attacker **material**, code-review) | **Fixed**: the whole body within 10 s, then 503 busy and the body cancelled. Test |
| 2 | A streamed API answer had no total time limit: a slow Inkbunny or a slow-reading client held the function to `maxDuration`, and the app got a cut-off body (attacker **material**, code-review important) | **Fixed**: the rest of the stream within 20 s in all (`STREAM_MS`), then it errors and the upstream body is cancelled. 2 tests |
| 3 | The routes would go live in production on merge, before the owner's yes (code-review important) | **Fixed**: in production the routes answer `off` until server env `IB_ON=1`; the kill switch still wins. Test |
| 4 | Website page text had no size cap (attacker) | **Fixed**: over 2 MB is busy. Test |
| 5 | A timed-out request body read wasn't cancelled (attacker) | **Fixed** with #1 |
| 6 | The page CSP still let scripts `connect` to the Worker, though calls are now same-origin (code-review) | **Fixed**: the Worker stays in `img-src`/`media-src` only |
| 7 | `Origin` is compared with `req.url`'s origin; if Vercel reported another scheme or host, every POST would be 403 (code-review) | **Check live**: the preview guest checks POST from a real browser; a 403 there points here |
| 8 | When the limiter is full of live keys (10,000 IPv6 /64s in a minute), every new client is refused (both) | **Accepted**: the fail-closed trade-off of round 1; e621 unaffected. With Q9 |
| 9 | Ten sign-ins a minute for a member's name (wrong passwords too) keep that name locked out; six IPs fill the members ceiling (attacker) | **Accepted, recorded**: per-name limits are the design; with Q9 (a WAF rule would sit in front) |
| 10 | In-memory limits scale with instance count (attacker) | **Owner question**: Q9 |
| 11 | A stolen sealed session is limited per IP only (attacker) | **Deferred**: a per-session limit, keyed on a hash of the blob |
| 12 | After the password post, an error (timeout, refused redirect) orphans the new website session (code-review; carried over from the Worker) | **Deferred**: as Worker round 4 #2, self-healing; the deadline makes it slightly likelier |
| 13 | Pin Vercel's `x-real-ip` behaviour; a proxy in front of Vercel would break it (attacker) | **Recorded**: client.ts says so; production is direct to Vercel |

Round 2 had material findings, so a third round follows.

## 2026-11-30 — Port to Vercel, round 3 (commit 1d43cff; clean)

Fresh reviewers on f11e66d..1d43cff: the `security-review` skill (no findings), a `code-review` high
agent (6 minor, none material), an attacker agent (nothing material, 3 minor; the round-2 fixes
confirmed). **No material finding: the port's review is closed** (GOAL §4). The minors are left for
the next change to these files, which gets its own rounds, so what the owner tests is what was reviewed.

| # | Finding (who) | Outcome |
|---|---|---|
| 1 | Limiter full of live keys refuses every new client; the expired-key scan runs on each new key at the cap (code-review) | **Accepted** (round 2 #8), with Q9 |
| 2 | A website sign-in that took, then a failed `/s/1` follow-up, loses the new session (code-review) | **Deferred** (round 2 #12) |
| 3 | Nothing in code makes Q9 come before production (code-review) | **Recorded**: STATE makes a Q9 answer a condition for setting `IB_ON=1` |
| 4 | `Origin` vs `req.url` on a LAN or proxied server (code-review) | **Check live** (round 2 #7): the preview checks, and the phone test on LAN |
| 5 | `maxDuration` 300 may be above the plan's cap (code-review) | **Checked**: the d182925 and 1d43cff previews built and deployed with it |
| 6 | `/dev/ib-check` and working `/ib` routes on every preview, gated by Vercel Authentication only (code-review) | **Accepted until Phase 6**, which deletes the page; previews stay protected |
| 7 | A self-hosted production build (no `VERCEL_ENV`) is open by default (attacker) | **Deferred**: production is Vercel; default closed unless dev or preview next time |
| 8 | The 10 s body window is generous for 16 KB (attacker) | **Deferred**: 2–3 s next time |
| 9 | An unknown script is refused only after the body is read (attacker) | **Deferred**: check SCRIPTS first next time |

## Dev page guest button (commit 4129bee), one code reviewer

Clean for the handler (every request accepted), for what the page shows (codes, counts, host names) and
for the buttons' states. Minors, accepted for a throwaway page (deleted in Phase 6):
1. The guest sid lives only in the run; if its final sign-out fails, Sign out can't retry it. The page
   shows the sign-out result, so a failure is visible; a guest sid carries no account.
2. Closing the tab mid-run leaves the guest sid until Inkbunny expires it. Same reasoning.
3. The doc comment said G1–G4; the button runs G1–G5 (fixed).

## Signed-in marker fix (commits fda80b5, then the follow-up), one code reviewer

Live O2 showed the website sign-in always answered `changed`: today's signed-in page has no `href` to
`logout_process.php` (Logout is `href="#"`, a script and a confirm). Fix: Inkbunny's own
`general-loggedin` input decides signed in or out; sign-out posts the page's token. Review: clean (the
callers' results hold, the sign-out post isn't repeated, the marker can't come from a description).
1. Minor, **fixed**: a sign-out answered by a 2xx page of another shape (say maintenance) read `ok`;
   now `ok` only on a page that plainly shows signed out, else `changed`.
2. Nit, accepted: the marker regex's `\bid=` also matches `data-id=`; the header's input comes first.

## Phase 3, round 1: UX (fresh general agent, UX.md v2)

15 findings (9 material, 6 minor). All checked against DESIGN.md; all taken. UX.md v3.

| # | Finding | Outcome |
|---|---|---|
| 1 | Theme follows a saved chip, so the tab bar and status bar flip colour on tab changes; the pressed switch recolours under the finger | **Fixed**: the tab bar, status bar and app mark stay e621's; only content re-themes, in one 200 ms fade with the content swap; theme decided before first paint |
| 2 | Both feeds, post pages and the player mix themes mid-flow | **Fixed**: the theme belongs to the feed or route, never the post; entry → theme table |
| 3 | Green on raised-hi (current tab, selected chip) 3.8:1 | **Fixed**: raised-hi `#464b4c` (green 4.6, white 8.9) |
| 4 | Accent green collides with score green (switch on, Following check, safe rating) | **Fixed**: those move to sky `#8fb4e0` in the Inkbunny theme |
| 5 | Tokens missing from the table (outline, glass, fav-on, goo, tag-artist) | **Fixed**: every token listed; fav-on lifted to `#6b3f70` (e621's plum matched raised's lightness on grey); Goo keeps its colours |
| 6 | Inkbunny card's score, Follow pill, menu, rating, blacklist undefined | **Fixed**: UX §15 |
| 7 | Signed-out states for Favorites and Artists; no sign-in matrix; can e621 be turned off | **Fixed**: UX §16 matrix; e621 always on (For You needs it) |
| 8 | Reading-only hearts unexplained, no retry, "visit" undefined | **Fixed**: "Reading only" in Sources with Try again; until the tab closes; the outlined pill keeps count and filled state |
| 9 | "Resting" used for every cause; the cap is a dead end; the player at the cap | **Fixed**: §12 table of five causes; the player at the cap; "Worker" gone from copy |
| 10 | Search site switch and shared history | **Fixed**: remembered; Recent and Saved per site; keywords open Inkbunny search |
| 11 | Sign-in sheet: lone ①, "check" Allowed IP Range, sheet theme jump | **Fixed**: plain line; "turn it off"; the sheet takes its screen's theme |
| 12 | Sources: turning on fails; turning off with a chip on Inkbunny | **Fixed** |
| 13 | Every multi-page submission called a comic; Play shows page one only | **Fixed**: "Comic" only for Inkbunny's Comic type; Play and the viewer step through pages |
| 14 | A double tap makes a public favorite with no undo | **Fixed**: the first heart of a visit says "(public) · Undo" |
| 15 | "Off means invisible" overstated; links where Inkbunny isn't set up | **Fixed**: rule reworded; "isn't available on this site yet" state |

## Phase 3, round 1: Plan (fresh Plan agent, ENGINEERING.md v2 against the code at 09baedc)

15 findings (10 material, 5 minor). Spot-checked against the code (`.env.local`, `playwright.config.ts`,
`Player.tsx:464`, `favs.ts` maps, `globals.css` navies, `layout.tsx` themeColor): all hold. All taken;
ENGINEERING.md v3.

| # | Finding | Outcome |
|---|---|---|
| 1 | e2e mock: a reused dev server ignores env; `.env.local` has the real Worker and key, so a missed `/ib/**` reaches Inkbunny unseen; the OR.1 class-name marker is minified away | **Fixed** §9: `IB_OFF=1` + test Worker origin, a fail-fast spec, any unmocked host fails, the unset case in unit tests; a string-literal chunk marker |
| 2 | P6 table misses every route writer (`play`, `view`, `read`, post and artist pushes) | **Fixed**: route helpers (§2) and the P6 rows |
| 3 | No page file for `/ib-artist`; `/search?site=ib&text=` parses to Search home | **Fixed** §5 |
| 4 | Inkbunny fav keys collide in the `Map<number>`s; direct overlay reader; e621-only gates | **Fixed**: `favKey` (negative Inkbunny key), `ibFlags`, site-aware gates |
| 5 | Two hearts race one sealed blob; a late reply restores a signed-out session; hearts on the read lane | **Fixed**: `webQueue` (serial, newest blob at send, epoch guard) |
| 6 | Guest renewal storms hit the 10/min sign-in limit; false "signed you out" after sign-out | **Fixed** §4: sid at send, one shared renewal, account epoch |
| 7 | Feed keys unspecified; Inkbunny account changes don't retire feeds; `clear()` doesn't cancel | **Fixed** §6 |
| 8 | Error map vs the handler: passed-through Inkbunny statuses, web busy as HTTP 200, fav `refused`, `off` for no key, 400 at sign-in is user input, no back-off on `off` | **Fixed** §7 rewritten |
| 9 | Picture errors carry no status; the player drops failing slides, so a Worker cap empties Inkbunny feeds | **Fixed** §4: count failures, probe one with `fetch` |
| 10 | Theme edges: ~15 literal navies and gold glows; `data-site` from an effect lands after the transition snapshot; custom properties don't animate | **Fixed** §8b: tokens first, set synchronously by the Shell, no colour animation (UX §14 updated) |
| 11 | The `number &` brand won't make `tsc` catch `String(p.id)` | **Fixed**: `E6Id` params on the e621 client, a lint rule, the table and the all-modules test as the guard |
| 12 | Descriptions go through e621 DText | **Fixed**: P6 row, plain text |
| 13 | A second lazy door from `favs`; `worker.ts` first-load not listed | **Fixed** §3: one door, `ibFlags`, measured with the env set |
| 14 | bigStorage has no TTL or prefix; `ib-seen` in session storage makes every visit a first sign-in | **Fixed** §6 |
| 15 | Post cache keyed by the e621 user | **Fixed** §6 |

## Phase 3, round 2: UX (fresh UX agent, UX.md v3)

11 findings (7 material, 4 minor, the minors bundling several small ones). All taken; UX.md v4,
ENGINEERING §8b aligned.

| # | Finding | Outcome |
|---|---|---|
| 1 | The scope rule ("feed or route") contradicts its own table and changes on reload | **Fixed**: the theme comes from the URL and the saved chip; every `/ib-*` route and Inkbunny post page is Inkbunny; only Both stays e621 |
| 2 | Gold current tab beside green content makes two accents; scrim, header, Play, divider, focus ring missing | **Fixed**: the whole screen follows, tab bar included, except the app mark; `theme-color` updated at runtime; tokens added |
| 3 | A sign-in sheet over another site's screen hides which site gets the password | **Fixed**: sign-in sheets always wear their own site's theme and name the site |
| 4 | Both's "missing" row ignores the five causes and signed-out | **Fixed**: the row comes from §12's table, plus "Inkbunny signed you out · Sign in" |
| 5 | Both's first paint waits on the slower site | **Fixed**: e621 keeps its saved first page; Inkbunny gets 1.5 s, then arrives behind the new-posts pill |
| 6 | Off while signed in leaves no way to sign out | **Fixed**: "Signed in as x · Sign out" under the switch |
| 7 | Cold links with Inkbunny off: footnote sends you to Settings; keywords and back undefined | **Fixed**: an inline switch with an Undo toast; keywords and sign-in turn it on with the toast; back goes to Following |
| 8 | Reading only: when it ends, Try again can't work without the password, toasts double, player and F key undefined | **Fixed**: lasts while there's no website session; "Sign in again" opens the sheet; one toast; player and F follow; the Sign in action finishes the heart |
| 9 | "Marked as seen here", Mark all in Both, zero watches, nag rows, chip memory | **Fixed**: "on this device"; one Both toast; a zero-watches state; "Not now" for 30 days; chip per screen |
| 10 | No way to watch; the bridge and favorites feeding For You undisclosed | **Fixed**: "Watch on Inkbunny ↗" in the menu; §17 |
| 11 | Avatar fallback, deleted post, single-page comic, cap counts, "Four causes", "Hide this artist", Content labels, plum contrast | **Fixed**: §3, §11, §6, §12, §15; fav-on `#432049` (heart 6.0, on/off 1.33), danger `#f3a5a5` (5.2) |

## Phase 3, round 2: Plan (fresh Plan agent, ENGINEERING.md v3 against the code at 41d2957)

12 findings (7 material, 5 minor). Spot-checked (`history.ts:21-30`, `Shell.tsx:255-319`,
`PostMenu.tsx:115`, `routes.ts:11,47-50`, `PostCard.tsx:151,161`, `layout.tsx:24,30`, no `createPortal`):
all hold. Round-1 fixes confirmed: blacklist sync only pulls, the theme override and lips, CSP and the
service worker, negative fav keys, the e2e env. All taken; ENGINEERING.md v4.

| # | Finding | Outcome |
|---|---|---|
| 1 | `data-site` on the content region misses the Player, Viewer, sign-in sheet, scrim and store toasts; the opener's theme isn't in history | **Fixed** §8b: set on `.shell` from the top entry; the opener case is gone since UX v4 takes the theme from the URL and chip (`themeFor`); the Player takes its feed's theme; no portals, so "portalled" dropped |
| 2 | UX §16's matrix has no home: Following, Favorites, Artists and the badge gate on e621; `ibFlags` is written by the chunk, so a cold load paints navy then flips | **Fixed**: `sourcesMode` and `themeFor` (first load, unit-tested), `ibFlags` hydrated at module init, `IbFollowing`/`IbFavorites`/`IbWatches`, `ibWatches` apart from `follows`, `newOnFollowing` per site |
| 3 | `ib:` blacklist lines never match; PostMenu blacklists the bare name; case; more e621-only metatags (`filesize` hides everything) | **Fixed** P6: `ib:<artist>` added at match time only, lower-cased keywords, a full per-site never-match table, PostMenu branched |
| 4 | Tag holds carry no site; unlisted call sites | **Fixed**: `onTag(tag, action, post)`, `tagTargets(site, category)`, P6 row with every site |
| 5 | Stepping through pages conflicts with the shared queue; the reader is pool-shaped | **Fixed** §5 "Pages": `ib.pages`, the player flattens with an index map, `Read` site-tagged, tests |
| 6 | The picture probe never sees feed cards | **Fixed** §4: `ibFlags.picture(ok)` from every Inkbunny media element; §8 decided: the Worker joins `connect-src` |
| 7 | An Inkbunny-on cold `/following` isn't measured | **Fixed** §3: a core chunk and a screens chunk; a second budget case; QUESTIONS if it can't fit |
| 8 | Three more e621 heart gates; one shared heart epoch; goo per page | **Fixed** P6: per-site gates, epochs, `changed`; goo by `favKey` |
| 9 | Epoch stamped at send lets guest tasks go out with the member sid; ignored replies leave `inflight` set | **Fixed** §4: stamped at enqueue, `AbortError` at send and on old replies |
| 10 | iOS status bar shows the ground; 12 literal link blues missing | **Fixed** §8b: accepted (UX "whole screen"); the literals added to S1's list |
| 11 | No keys for chips and the search site; history has no site; `/settings/sources` not a section | **Fixed** §6 keys, §2 `SETTINGS_SECTIONS` |
| 12 | The chunk marker only catches index imports; no home for inkbunny.net links | **Fixed** §3: an ESLint `no-restricted-imports` rule; `ibPageUrl`/`ibArtistUrl` in `ids.ts` |

## Phase 3, round 3: UX (fresh agent, UX.md v4)

16 findings (3 material, 13 minor). Contrast figures in §14 recomputed and confirmed. All taken; UX.md v5.

| # | Finding | Outcome |
|---|---|---|
| 1 | Reading only had three lifetimes (§1 reloads survive, §9 "until the tab closes", §2 "this visit") | **Fixed**: §1's rule everywhere; ends when a sign-in gets a website session; no Try again |
| 2 | The site chip decided in five places, differently | **Fixed**: one chip rule in §16 (Favorites whenever Inkbunny is on; Following only when both are signed in); the other sentences point there |
| 3 | §7's "only source on" landing can't happen and differs from §16; e621 following no one in Both | **Fixed**: §7 defers to §16; e621's first-run card becomes a row in Both |
| 4 | Three strings for one refusal; two toasts from a heart's Sign in | **Fixed**: one string per cause; the "(public)" toast replaces the sign-in toast |
| 5 | `panel-2` (comic placeholder) missing | **Fixed**: `#262c2d` |
| 6 | The app mark's gold on feed ends and the caught-up divider | **Fixed**: logo uses keep its colours; feed marks take the screen's accent (ENGINEERING §8b) |
| 7 | Footnote order: site first vs "Updated" first | **Fixed**: badge, then site |
| 8 | Cap "600 pictures" vs "counts posts" | **Fixed**: 600 posts |
| 9 | Remember undefined | **Fixed**: a switch starting from e621's; off = this tab's memory, as e621 |
| 10 | Sources: no row when not set up; a disabled switch; the busy footnote's trigger | **Fixed** |
| 11 | Both's order silently changes the sort key | **Fixed**: "Recently favorited" vs "Newest uploads" |
| 12 | Viewer from a Both slideshow flips | **Fixed**: the viewer keeps the player's theme |
| 13 | A chip tap recolours the tab bar under the finger | **Accepted**, stated in §14, and put to the owner on the screens page |
| 14 | Sky and heart below 4.5 on raised-hi | **Fixed**: a "no sky or heart text" note |
| 15 | rating-q yellow beside green | **Kept**, reason stated |
| 16 | Watch hidden in the menu | **Fixed**: a quiet "Watch on Inkbunny ↗" pill where Follow sits |

## Phase 3, round 3: Plan (fresh Plan agent, ENGINEERING.md v4 against the code at e056854)

19 findings (8 material, 11 minor). Every cited file:line checked by the reviewer; spot-checked here
(`FollowPill` at `Player.tsx:527`/`Viewer.tsx:826`/`PostCard.tsx:278`, `share.ts:15-26`,
`following/feed.ts:21`, PLAN P8). All taken; ENGINEERING.md v5, PLAN P8 points to it.

| # | Finding | Outcome |
|---|---|---|
| 1 | `cancel()` doesn't stop a dropped feed's later `ensure`, so member searches go out with a guest sid | **Fixed** §4: each `IbQueue` records its epoch; the lane rejects stale queues; terminal "account changed"; test |
| 2 | The e621 sheet can't be e621-themed inside an Inkbunny shell (tokens only on `:root`) | **Fixed** §8b: a generated `[data-site="e6"]` block, a token-list test, an e2e check |
| 3 | Search home's theme has no source; `themeFor` lacks sign-in state and overlays | **Fixed**: `themeFor(top, { chips, searchSite, mode })`, the Shell subscribes |
| 4 | Ratings never applied to Inkbunny posts (guest Adult on) | **Fixed** §4: `IbQueue` filters by rating; test |
| 5 | The Follow pill follows an e621 tag on Inkbunny posts | **Fixed**: P6 row, gated to e621 |
| 6 | Share on Inkbunny results builds an e621 link | **Fixed**: P6 row, `/search?site=ib&text=…` |
| 7 | Both has no engineering section; UX §10 contradicts PLAN P8 | **Fixed**: §10 Both (key, `MergedQueue`, 1.5 s path via the pill, rows, per-site `isNew`); P8 marked superseded in part |
| 8 | The probe and Save need `connect-src`, which waits on the Worker strip | **Fixed** §8: S1 starts with the Worker strip (with its rounds and the owner's yes) |
| 9–19 | P6 hearts row said `submissionOf`; page keys at four lookups and the controls; zoom/save; `#id`, score, avatar; grid tile errors; chunk at cold start while off; both chunks on Following; missing keys, cap row, pending heart; sign-out behind a heart; ESLint exemption and budget env; three more literals | **Fixed**, each in its section or the P6 table |

## Phase 3, round 4 (final): UX (fresh agent, UX.md v5)

10 findings (3 material, 7 minor). Every §14 contrast ratio recomputed and confirmed; no hard-coded
colours outside `globals.css`. All taken; UX.md v6. Round 4 is GOAL §4's last round.

| # | Finding | Outcome |
|---|---|---|
| 1 | §9 mixed a refused favorite with Reading only, against ENGINEERING §7; no copy for `changed` and `off` | **Fixed**: three rows (refused one favorite → roll back; session expired → sign in again; Reading only only from sign-in refusal, robot, `changed`, `off` on hearts), a §2 line for each cause |
| 2 | An "Open on Inkbunny" pill whose first tap only toasts; player and `F` unclear | **Fixed**: every tap opens Inkbunny; the first of a visit also shows the cause line |
| 3 | No default chip when neither side is signed in; impossible saved chips | **Fixed** §16: Both → signed-in side → e621, one fallback rule |
| 4–10 | §10 chip wording; several busy strings; §1 prose vs table; the fallback avatar's gold; a heart's sign-in ending in Reading only; §13 double toast and failed turn-on; "Also on Inkbunny" slot | **Fixed** |

## Phase 3, round 4 (final): Plan (fresh Plan agent, ENGINEERING.md v5 against the code at 2a0aba7)

6 findings (2 material, 4 minor) plus line drift. Round 3's fixes confirmed against the code (per-queue
epoch vs `bound()`, `themeFor` inputs, rating filter, the new P6 rows, §10, chunk membership; `.shell`
parents every overlay; the Shell never renders on the server, so `data-site` at render can't mismatch).
All taken; ENGINEERING.md v6.

| # | Finding | Outcome |
|---|---|---|
| 1 | No way for an Inkbunny feed's cause to reach the screen: e621 headings, e621 back-off, "That's everything" at the cap | **Fixed** §7: `SlideQueue.cause` and `site`; panels and back-off by cause; P6 row; an e2e per UX §12 row |
| 2 | The Display row missed most `#{post.id}`, score and avatar-seed sites | **Fixed**: `postLabel(post)`; every site listed; joins the O6.12 test |
| 3 | `@theme` tokens built from tokens resolve once on `:root` | **Fixed** §8b: `@theme inline`, covered by the token test |
| 4 | `api_logout` can't carry the member sid after the epoch bump | **Fixed** §2: explicit member sid, no epoch check |
| 5 | Leftovers: `themeFor(route, chip)`, "follow-up before launch", Save's file, Remember | **Fixed** |
| 6 | The per-site "new" test is needed in S2, not S4 | **Fixed** §2: S2 changes `isNew`/`dividerIndex`/`feedRows` to a predicate |

**Rounds closed.** GOAL §4 allows four. Round 4 found 2 material (Plan) and 3 material (UX), all fixed
above and not reviewed again as documents; each slice's own review rounds (S1–S4) check them against the
code they produce.

## Phase 4, S1 step 1: the Worker strip, round 1 (d0f1c35)

Three fresh reviewers: `code-review` high (inline), a security review, an attacker. **0 material.**

| # | Finding | Outcome |
|---|---|---|
| C1 | `JAR_KEY` stays as a Worker secret after the deploy | **Fixed**: the owner's deploy steps delete it (ENGINEERING "Worker notes") |
| C2 | Stale comments: `src/server/ib/handler.ts:3`, ENGINEERING "Worker notes", `worker/tsconfig.json` | **Fixed** |
| C3 | Literal `..` test paths are folded by the URL parser before `filePath` sees them | **Fixed**: a comment; the %-escaped cases exercise the check |
| S | Security review: nothing at confidence ≥ 8 (host and scheme fixed, traversal, header and redirect checks, inert responses, CORS) | — |
| A1 | Hotlinking is an Origin/Referer string check, so `curl` with our Origin works | **Accepted**, as in Gate 0 (PLAN §3: "hygiene, not security"); bounded by the limiter and the kill switch |
| A2 | `wrangler deploy` leaves secrets | Same as C1; the steps also run `wrangler secret list` |
| A3 | `FILE_HOST` accepts any `*.ib.metapix.net` label | **Declined**: reachable only by Inkbunny's own redirect, no credentials sent; narrowing needs the live node names |
| A4 | Unpinned edges: POST body read, query string, `%00`/`%2F`, OPTIONS under `IB_OFF`, OPTIONS and hotlinks vs the limiter | **Fixed**: four tests (35 now) |

## Phase 4, S1 step 1: the Worker strip, round 2 (07e13fc)

Two fresh reviewers: code (prove-or-break against the old picture route; typecheck, tests and a
`wrangler deploy --dry-run` run) and an attacker. **0 material.** The strip is reviewed clean
(two rounds, GOAL §4).

| # | Finding | Outcome |
|---|---|---|
| C1 | The 10 s header timeout isn't tested through `handle()` | **Fixed**: a fake-timer test, 503 `{result:"busy"}` with CORS |
| C2 | The preflight's changed `Allow-Headers` isn't asserted | **Fixed** |
| C3 | "costs nothing" used a literal `..` the URL parser folds | **Fixed**: `%2e%2e` |
| C4, C5 | ENGINEERING "Worker notes" read as still to do; a run-on comment in `src/server/ib/handler.ts` | **Fixed** |
| A1 | A double-escaped `..` (`%252e…`) passes the one-decode check | **Fixed**: `%25` refused, in requests and redirect targets |
| A2 | Inkbunny's `Cache-Control` passed on a 403/429/5xx | **Fixed**: kept for 200/206/304 only, else `no-store` |
| A3 | A missing `CF-Connecting-IP` shares one bucket | **Declined**: Cloudflare always sets it on the Worker |
| A4 | Cloudflare may add a `CF-Worker` header naming the account on subrequests | **Noted**: names the deploying account, no user data; nothing to change |
| A5 | `..` anywhere in a file name is refused | **Kept** (conservative); the app shows the picture as failed if a real name ever hits it |
| A6, A7 | Bandwidth abuse with a spoofed Origin; localhost and LAN origins | **Accepted** as A1 of round 1; the kill switch and a Cloudflare rule if it happens |

## Phase 4, S1a: the id brand, `ids.ts`, `sources.ts` (ccbc0ad)

Budget: first load 191.1 KB (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`; +0.4 KB).

### Round 1 (fresh reviewer, correctness; 0 material, 6 minor)

| # | Finding | Outcome |
|---|---|---|
| 1 | `loadFeedHead` took `Number(p.id)`, so a stored string id `"123"` passed where it used to be dropped | fixed: `Number.isSafeInteger(p.id)` first |
| 2 | `e6Number` let NaN and fractions through, and called a 0 "an Inkbunny id" | fixed: whole-number check, own message; test added |
| 3 | `readRuns` now drops 0 and fractions and would keep an Inkbunny key | accepted: better than before, harmless |
| 4 | `postSheet("post:0")` now null, not 0 | accepted: better |
| 5 | some id lookups (keys, `===`) carry no `// P6` marker | accepted: the marker is for reads of the number (order, arithmetic, `>`); lookups are site-safe |
| 6 | `e6Id(id) === post.id` in comics.tsx and Viewer.tsx would throw in render on a bad pool id | fixed: `idFrom(id)` |

### Round 2 (fresh reviewer, correctness; 0 material, 3 minor) — clean

Checked the paging cursor, Following's divider, For You's order, the player and Viewer index lookups,
keys and `data-post-id`, and sources.ts row by row: all unchanged or matching §16.

| # | Finding | Outcome |
|---|---|---|
| 1 | `byRank` computes the id difference on every compare, not only on ties | accepted: same result, trivial cost |
| 2 | `readRuns` keeps a stored Inkbunny key | accepted (round 1 #3) |
| 3 | the ~20 `// P6` `e6Number` reads throw at run time if an Inkbunny post reaches them | carried to S1b: each marked site is handled before Inkbunny posts can reach it |

## Phase 4, S1b: `ibFlags` and prefs, `theme.ts`, the `/ib-*` routes, `postParam`, the import rule (d5ffe17)

Budget: first load 192.1 KB (production build with the test Worker; +1.0 KB on S1a). e2e: 286 passed,
3 flaky under load (pass alone).

### Round 1 (fresh reviewer, correctness; 2 material, 6 minor)

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** `feedKeys` Enter wrote `play=` from `data-post-id` (the raw id: `-50000` for an Inkbunny card), which `paramId` can't read | fixed: `idFrom` → `postParam` |
| 2 | **material** (interim) a pasted `/search?site=ib&text=` showed e621's Results, empty-tag, in Inkbunny colours | fixed: `isIbResults` (site=ib, text, no tags) shared by routes, theme and Shell; the Shell shows not found until S1c |
| 3 | theme read `site=ib` from any results params | fixed by #2's rule: `tags=` is always e621's |
| 4 | `paramId` built a RegExp per call, called per post in `findIndex` | fixed: hoisted; `paramId` once per lookup in Player and Viewer |
| 5 | `view=007` opened a viewer that now reads as missing | fixed: `view=` parses only what `paramId` reads back; tests |
| 6 | two `view: String(pid)` writers (comic pages, e621) bypassed `postParam` | fixed: `postParam(e6Id(pid))` |
| 7 | `saveIbOn(false)` wrote `{ib:false}` | fixed: off removes the key; test |
| 8 | `/ib-post/5/1` canonicalises to `/ib-post/5` | accepted: by design (DECISIONS "S1b choices") |

Checks after the fixes: typecheck, lint, 555 unit tests; e2e desktop, goo, nav, settings, viewer and comics
87 passed, 1 flaky (settings Follow sign-in, 3/3 alone).

### Round 2 (fresh reviewer, correctness; 1 material, 4 minor)

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** Search home kept Inkbunny colours from a saved `search-site` after Inkbunny was turned off (UX §1: Search falls back to e621) | fixed: `ibShown(mode)` gate; tests for rows 1 and 4 |
| 2 | `view=0` / `007` / 11+ digits no longer open a viewer | accepted: round 1 #5, intended; no real id looks like that |
| 3 | the import rule matches `@/` aliases only | accepted: noted in eslint.config.mjs; the codebase imports across folders by alias |
| 4 | `ibFlags.on` differs between SSR (false) and the client | carried to S1c: the Shell wiring reads it with a server snapshot (STATE) |
| 5 | bare `/ib-post` gets Next's 404, not the Shell's | accepted: cosmetic |

### Round 3 (fresh reviewer, correctness; 0 material, 4 minor) — clean

Checked theme.ts against §14, §1 and §16 for every input, every e621 URL form, URLs that could throw,
and storage round-trips: all fine.

| # | Finding | Outcome |
|---|---|---|
| 1 | `/` was themed e621 though it boots into Following, so a cold load could flip colours | fixed: `/` without params takes Following's theme; tests |
| 2 | `view=ib…` reads "No post #ib1.0 on e621" until S1c | accepted: transitional, S1c's viewer replaces it |
| 3 | ENGINEERING §6 says both "nothing stays" and "always" for the chips and Search's site | fixed: the storage comment follows the table (kept, fall back while off) |
| 4 | the import rule is alias-only | accepted (round 2 #3) |

## Phase 4, S1c: the theme (tokens, site blocks, the Shell's `data-site` and `theme-color`)

Budget: first load 192.8 KB (+0.7 KB: `theme.ts`, `sources.ts` and the stores now reach the Shell). S1's
first-load parts total 2.1 KB, a little over ENGINEERING §3's < 2 KB target; 7.2 KB of the budget left.
Pixel diff of e621: identical at 1280; at 375, 1/255 inside the bottom scrim's gradient only (DECISIONS).
e2e: 291 passed; `following.spec.ts:283` (the new-posts pill after a tab hop) failed once in the full run
and once in 8 runs alone: timing-sensitive, watch it.

### Round 1 (fresh reviewer, `git show 943922c`)

Checked and fine: no colour token declared on `:root` from another colour token besides
`--shadow-sunk-art` (re-declared); every Inkbunny value matches UX §14; no portals (only `.goo-drop` on
`body`, which uses `--color-goo`, not per site); `data-site` changes in the same `flushSync` commit as the
screen; a sheet's own route is the top entry.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** the feed-end and caught-up app mark kept e621's gold and navy (UX §14, ENGINEERING §8b promise a prop) | fixed: `AppMark themed`, used by FeedView; the Bends fallback avatar left for S1e (DECISIONS) |
| 2 | TagInput's suggestions used literal tag colours | fixed: `var(--color-tag-…, literal)` like PostCard |
| 3 | the tab bar's blade stayed e621's pale blue | fixed: `--color-blade` per site (e621 unchanged) |
| 4 | the "no literal left" test listed 5 colours by hand | fixed: built from every e621 block value, hex and both rgb forms; a mutation (the old blade) fails it |
| 5 | contrast pairs missing; nothing asserted derived tokens are re-declared | fixed: 6 more pairs; a test over `@theme` and `@theme inline` derived tokens; e2e reads `--shadow-sunk-art` on both sites |
| 6 | e2e covers only addresses and a reload | partly: `--shadow-sunk-art` and the blade in e2e; player, Both, chip and sheet e2e wait for S1e (DECISIONS) |
| 7 | `.tg-bar[data-site]` reused the theme attribute | fixed: `data-site-bar` (TunePicture, CSS, foryou e2e) |
| 8 | `THEME_COLOR` duplicated layout's colour, untied to the CSS | fixed: in `theme.ts`, unit-tested against both grounds and `layout.tsx` |

Checks after: typecheck, lint, 561 unit tests, e2e ib-theme + foryou + following (43) pass. e621's colours
are unchanged (the mark's and suggestions' values equal the literals they replace).

### Round 2 (fresh reviewer, `git diff 943922c~1..31fd800`)

Checked and fine: every replaced literal equals its token on e621 (alphas, percentages, the 0% ends of
gradients); no `--color-*` declared outside `@theme` and the site blocks; the blocks' specificity and
layering; all Inkbunny values against the table (21 pairs ≥ 4.5:1); hook order and stable selectors in
`useSite`; `data-site` in the same `flushSync` commit as the screen.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** at 900 px and wider, `html, body { background: var(--color-ground) }` sits outside `.shell`, so the window behind the sidebar and the scrollbar stayed e621 navy on Inkbunny screens | fixed: `useSite` sets `data-site` on `<html>` too (removed on unmount); e2e at 1280 reads `html` and `body` on both sites |
| 2 | the tab bar cross-faded navy to grey over 250 ms on a site flip (UX §14: colours never animate) | fixed: `runTransition` records `data-site-was`; on a flip the bar's old snapshot is hidden and the new one shows at once; position still animates; e621 transitions untouched |
| 3 | round 1's `themed` mark and the sign-in sheet's `data-site` had no regression test | fixed: ib-theme-marks.test.ts renders `AppMark` both ways and checks FeedView's, the sidebar's and Settings' marks and the sign-in sheet; the reload e2e reads a token |
| 4 | only `--color-tag-general` per site: an Inkbunny artist tag would be e621's orange | fixed: `--color-tag-artist` in both blocks (Inkbunny: fg, UX §14) |
| 5 | the derived-token test is partly vacuous today | accepted: the e2e reads `--shadow-sunk-art` on both sites; a new derived token gets the same e2e pair |

### Round 3 (fresh reviewer, `git diff 943922c~1..a0c7fec`): clean

0 material. Checked and fine: `html[data-site]` changes no e621 value (the e6 block equals `@theme`; no
other rule reads a bare `[data-site]`); the two layout effects under StrictMode never leave the attribute
deleted; `html[data-site]` is set inside the `flushSync` commit, before the new snapshot; every §14 value.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | nothing tests `data-site-was` | fixed: ib-theme-css.test.ts checks both flip pairs and `runTransition`'s set and clears |
| 2 | two transitions in one task share the first's old site; at worst a flip cross-fades | accepted (cosmetic, rare); noted in `transition.ts` |
| 3 | the no-literal test reads only CSS, not TSX | accepted: the TSX literals left are Goo (its own colours, §14), the OG card, and the Bends palette (deferred to S1e) |

S1c is done: three rounds, the last clean.

### After round 3: found by S1d's full e2e

- `viewer.spec.ts:212` (Post info beside the picture, at 1280) failed every run once `<html>` carried
  `data-site="e6"`: the fixed player came out 15 px narrower (the scrollbar gutter), and passed with the
  attribute removed. Fixed: `<html>` carries `data-site="ib"` only, so e621's `<html>` is as before;
  `data-site-was` reads a missing attribute as e621. e2e checks e621's `<html>` has none.
- `viewer.spec.ts:185` (Save's failure toast centred at 640) fails 2 runs in 5 here and **5 in 5 at
  57db8a3, before S1c**: pre-existing in this environment (the same 7 px gutter), not the theme's.

## Phase 4, S1d: the core (adapter, lane, IbQueue, feeds) behind one door

Budget: first load 193.1 KB (+0.3 KB, the door). OR.1 proven by e2e/ib-chunk.spec.ts both ways.

### Round 1 (fresh reviewer, `git show 02815a5`)

Checked and fine: the pump never strands or double-runs a task; every task settles; the gap holds across
the renewal's calls; the epoch is checked at queue time, start, after renewal and after the reply; the sid
travels only in POST bodies; the error map matches `handler.ts` status for status; `ibImage` refuses
look-alike hosts, queries, `..`; the core is reachable only through `ibCore`; e621 matching is unchanged.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** `IbQueue` advanced the page (and could end the feed) before the details call succeeded: a failed `api_submissions` on a one-page artist left an empty, ended feed; on page 3, Try again skipped it | fixed: the page is committed after the posts are in hand; tests for Try again and a cancel in between (a mutation putting the old order back fails) |
| 2 | one submission with a null keyword threw and lost the page; a raw JS message could reach the screen | fixed: keywords read defensively, each submission adapted alone, only the lane's words reach `error` |
| 3 | after an expiry, shown pages cost a details call and counted against the 5-page bound, so a late expiry stalled | fixed: shown ids skip details; all-shown pages don't count (up to 50); test at page 6 |
| 4 | four tests didn't prove their names (blacklist score 0, `off` not pausing, aging, "shared" renewal) | fixed: every e621-only metatag that would hide all; `off` asserted; an aging test; the renewal test renamed to what a serial lane proves |
| 5 | artist tag lower-cased and page = sorted index, neither recorded | recorded (DECISIONS); `ids.ts` comment corrected |
| 6 | an old-epoch queue has no terminal state | recorded for S2 (nothing bumps the epoch before sign-in) |
| 7 | the cap double-counts a rebuilt feed | accepted (DECISIONS) |

### Round 2 (fresh reviewer, `git diff 02815a5~1..976612e`)

Checked and fine: `refill` ends in every branch (one expiry, ≤ 50 skipped, ≤ 5 counted, exhausted, cap);
a failed or aborted call neither loses nor repeats a page; a rid from a search whose details failed is
reused with the same page; `seen` keys equal what `acceptPost` adds; the lane, error map and adapter.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** without `AbortSignal.any` (Safari before 17.4) a call had no timeout: one hung request would hold the lane, and every Inkbunny feed, for good | fixed: one controller joins the caller's signal and a 20 s timer, covering the body; test with `any` removed (a mutation without the timer fails it). The e621 lane's same gap is a follow-up (DECISIONS) |
| 2 | posts dropped by the ratings never entered `seen`, so an expiry re-fetched them | fixed, with a test (ratings plus an expiry at page 6: one details call) |
| 3 | a cancelled refill's late error 4 reset the next refill's paging | fixed: a cancelled refill returns before touching it |
| 4 | the cancel test never reached the details call; three metatags weren't proven; "an error keeps the posts" had none | fixed: the cancel lands while details are in flight; every e621-only metatag is checked against the same post as e621's (which each one hides); the error test keeps 100 posts |
| 5 | a negated e621-only term never hits an Inkbunny post | recorded (DECISIONS): "never matches" both ways |

(dc8fd9e went in with a test type error and without these notes; the next commit fixes both.)


### Round 3 (fresh reviewer, `git diff 02815a5~1..03a1b37`): clean

0 material. Checked and fine: the timer is cleared on every path and made only after `paced`; the
caller's listener is removed in `finally`; a timer abort and a caller abort are labelled apart; a
timed-out guest renewal leaves no half-made guest; a refill's commit runs after its last `await`, behind
the abort check; the door (`ibCore` the only import of `@/lib/ib`; `getIbFlags` only in the idle
callback); e621 posts take the blacklist's old path.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | the 20 s client timeout fired before the route's own "busy" (three tries can take ~60 s), so a slow Inkbunny read as "unreachable", with no pause | fixed: 65 s, and a timeout pauses every feed too (DECISIONS); test |
| 2 | the timeout test never hung the body, aborted from the caller, or checked the listener | fixed: three tests (a body that never ends; a caller's abort is an AbortError with no listener left and no pause; a reply that arrived stands). Mutations caught: no back-off, abort as unreachable, listener kept, body not timed |
| 3 | `fav:me` reads an Inkbunny post's Inkbunny heart | kept, recorded (DECISIONS) |
| 4 | submissions the details call leaves out never entered `seen`, so each expiry asked for them again | fixed, with a test (half left out, expiry at page 6: one details call) |

## Phase 4, S1e: an Inkbunny post in every module (75d84e6)

Full e2e at 75d84e6: 289 passed, 6 failed. Two were this slice's (e621's accessible names, #1 below). The
other four fail on 546c930 (S1d) too, rerun in a clean checkout today, so they come from this machine
(scroll-bar width, about 15 px): screens-v6 :164 and :464, viewer :185 and :212. Unit: 632.
Budget (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`, 939dd96): first load 193.9 KB
(S1d 193.1); with idle prefetch 390.7 KB.

### Round 1 (fresh reviewer, `git diff 75d84e6~1..75d84e6`)

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** e621's accessible names changed ("Post 1150" → "Post #1150"); two e2e specs broke | fixed: `postRef` (no `#`) for aria-labels and sheet titles, `postLabel` for visible text; the card test asserts e621's names |
| 2 | **material** the Inkbunny heart still celebrated (goo, the mark's turn) in the player and viewer when e621 is signed in | fixed: `heartLands(post)` in favs.ts, used by the player, the viewer (both places) and the ⋯ menu |
| 3 | the card's pop and the double tap's burst still played on an Inkbunny post | fixed: e621 only |
| 4 | `post #0` in a description now threw (`e6Id`) | fixed: `idFrom`, nothing opens for a non-post; Post info checks before closing |
| 5 | a crafted `read=` on an Inkbunny post reached `e6Number` in `useComic` | fixed: an Inkbunny post is never an e621 pool's page |
| 6 | the stages and scroll restore were untested | fixed: every style renders an Inkbunny slide; `nearestOlder` (lib/feed/order.ts) tested per site and mixed; mutations caught |
| 7 | the SW test never checked that a reload of an Inkbunny screen still gets the shell | fixed: two cases |
| 8 | the post page's row said "Open on e621" for an Inkbunny post | fixed: by site |

### Round 2 (fresh reviewer, `git diff 75d84e6~1..939dd96`)

No e621 regression found (texts, names and celebration compared old against new).

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **material** the player's double tap still burst on an Inkbunny slide | fixed: e621 only, as the card and viewer |
| 2 | `heartLands` had no test | fixed: e621 signed out/in, Inkbunny; a mutation dropping the site check fails it |
| 3 | `nearestOlder` read a feed with two pages of one submission as unordered | fixed: an Inkbunny post's age is its submission (`<=`); test |
| 4 | the tile, ⋯ menu and Post info aren't rendered by a test | left: they need the screen context; S1f's e2e opens them on an Inkbunny feed |
| 5 | an avatar that failed before React listened kept the broken picture | fixed: checked on mount |
| 6 | Post info's held artist chip still blacklists the bare name | left for S1f's tag holds by site (DECISIONS) |

### Round 3 (fresh reviewer, `git diff 75d84e6~1..db05b56`): clean

0 material; full unit run 633. Checked and fine: the Avatar ref callback (no render loop, a cached 404
falls back, a new photo retries); `heartLands` equals the old creds check for e621 in every caller;
the remaining `e6Number` uses are behind e621-only screens or `comic`; `postLinks` round-trips.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | `nearestOlder` read a repeated e621 id as ordered (`<=`), unlike before | fixed: strict for e621, `<=` for Inkbunny pages only; test |
| 2 | a gone Inkbunny page skipped past its own submission's later pages | fixed: its next page first; test |
| 3 | the `heartLands` test left a fake e621 sign-in in the session | fixed: restored after the test |
| 4 | a failing assertion would leak the `localStorage` stub | fixed: unstubbed in `onTestFinished` |
| 5 | an SVG avatar with no size could read as broken | left: Inkbunny's avatars are raster |
| 6 | Post info's held artist chip blacklisted the bare name on an Inkbunny post | fixed: `ib:<name>`, as the ⋯ menu |

## Phase 4, S1f build log (575210f)

Full e2e (`E6_PORT=3631`, 4 workers): 307 passed, 2 failed, 6 skipped. The two: `follow.spec.ts:42` (flaky under
load; passes alone) and `ib-theme.spec.ts:14` (this slice's: it clicked the Not found screen's Home button,
which the Inkbunny artist page no longer shows; it now clicks the Following link; passes). The four known
environment failures (screens-v6 :164, :464, viewer :185, :212) passed on this run. New: `e2e/ib-screens.spec.ts`,
14 tests. Unit: 677 (S1e: 633; +26 in ib-screens.test.ts, +6 in ib-states.test.ts, +12 elsewhere in the run). `tsc` and `eslint` clean.
Budget (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`): first load 195.1 KB (S1e 193.9;
+1.2 KB: `SitePanel`'s wrapper, the Search switch, `IB_BACKOFF_MS`, the lazy doors, the history prefs); with idle
prefetch 394.2 KB.

Environment-only e2e failures on this machine (a scrollbar's width, also at 0dae98f before S1f): screens-v6 :164 and
:464, viewer :185 and :212, and comics :143 and :264, desktop :130.

## Phase 4, S1f review round 1

| # | Finding | Outcome |
|---|---------|---------|
| 1 | ESLint's import rule didn't cover `@/screens/ib` | fixed: path and pattern added; a temporary import in `SearchScreen` fails lint, and with the rule removed it passes (mutation) |
| 2 | a false "No Inkbunny artist called 'x'" | fixed: asked only for an empty Gallery with nothing counted against it, never for a name already seen (`learned`) or after the cap; "no" only when the lookup returns nothing at all, "unsure" (other names, not this one) is "Nothing here yet". No cheaper exact check exists: a `username=` search is an empty list for a missing user and a quiet one alike (DECISIONS). Tests: unit `userKnown` (mutation: unsure to no fails it), e2e (exactly 1 lookup; no lookup on Scraps; mutation: any segment fails it) |
| 3 | guest-blocked dead end | fixed: "This artist hides their work from guests" with Open on Inkbunny (TODO(S2) for Sign in); friends-only and hidden counted apart (`IbQueue.unavailable`); the note reads "N posts need you signed in to Inkbunny" on Inkbunny; e621's words unchanged |
| 4 | rating-filtered posts said "hasn't posted" | fixed, but counted in a new `stats.rated`, not `stats.hidden`: `hidden` prints "need you signed in", which would be a lie for a rating. Disagreement noted |
| 5 | artist names case-blind in the key | fixed: artist and favs names lower-cased in the key |
| 6 | blank `text=` opened Results | fixed: `isIbResults` needs non-blank text |
| 7 | autocomplete: last word, cache cap, blur timer, aria | fixed: the word being typed is the keyword (a picked one replaces it); 100 entries; timer cleared; `aria-activedescendant` and option ids |
| 8 | `SitePanel` ticked for every cause; countdown from mount | fixed: only busy ticks (`Countdown`); it counts to the lane's `pausedUntil` through `SlideQueue.resumeAt` |
| 9 | "e621 still works." under Off | fixed: UX §12's words only |
| 10 | Recent entry over 256 vanished on reload | fixed: cut to 256 on write |
| 11 | host check | fixed: an auto fixture (`test` in ib-mock.ts) for every test; no e621 host on an Inkbunny screen; localhost is this run's port |
| 12 | test hygiene | fixed: users set before `goto`; exactly 1 lookup; the field's behaviour in e2e (nothing under 3, a changed word cancels the queued call, no stale rows); the constants test and the `tagTargets` test say what they check |
| 13 | docs | O6.9, the S1f heading, this entry, the environment list |
| 14 | decisions | DECISIONS: Popular's span, the missing-artist rule |
| new | `/search?span=day|month` | Popular's span is in the URL; Week is left off; `Screen`'s `search` takes `params` (first load, 0.1 KB) |

Round 1 results: unit 686; `tsc` and `eslint` clean; full e2e 307 passed, 6 skipped, 8 failed: the 7 environment-only
ones, and `following.spec.ts:283` (a 30 s timeout under 4 workers; passes alone, the whole file passes on a rerun).
Budget: first load 195.2 KB (394.3 KB with idle prefetch).

## Phase 4, S3 library layer

Each round was a fresh subagent. Merged at 6375ac1, then the rest at 30ad658. Unit tests: 633 at 08bdafb, 800 now.

| Round | Findings | Outcome |
|---|---|---|
| 1 | two reviewers (bugs; spec and safety): 20 findings, 15 after merging duplicates, 8 important: a link-less row treated as confirmed; a short-name prefix flood; no in-flight dedupe; the rating blacklist skipped; the cache didn't follow ENGINEERING §6; e621 names unvalidated; the e6Id lost; first-wins on several rows | all fixed (186ee77) |
| 2 | 3 important (abort from the first caller; ambiguous rows cached as misses; the index orphaned on a failed read), 7 nits | fixed (94530dc) |
| 3 | 2 important (a Web Lock failure meant nothing was saved; a disk read that hangs), 7 nits | fixed (bc65d4a) |
| 4 | clean: no important findings; 7 nits | cleaned up (30ad658) |

Accepted: with the Web Lock unavailable past 5 s, two tabs can race on the index and orphan an entry beyond the cap.

### `getArtistsByUrl` review (3f3c1ce, 0dae98f)

2 important findings (a blank or all-`*` pattern matched every artist; an `http(s)://` pattern takes e621's directory walk) and 5 nits; fixed in 0dae98f. Follow-up, pre-existing and not done: `request()` in `src/lib/e621/client.ts` throws a raw SyntaxError on a non-JSON 200, such as a Cloudflare page.

## Phase 4, S1h build log

Slice: the Inkbunny post page and fetch by site (page and viewer), the missing / guest-blocked / friends-only states, cold links
with the "Show Inkbunny in the app" switch, "Inkbunny isn't available on this site yet", Zoom and Save through the Worker.
Unit: 821 (S1f: 800 at the base; +9 `ib-post.test.ts`, +4 `ib-cold.test.ts`, +8 in `ib-post-modules.test.ts`). `tsc` and `eslint` clean.
New e2e: `e2e/ib-post.spec.ts`, 14 tests. Full e2e (`E6_PORT=3641`, 4 workers): 324 passed, 6 skipped, 5 failed: comics :143 and :264,
desktop :130 and viewer :212 (environment-only), and `following.spec.ts:283` (a timeout under load; the file passes alone, 21/21).
Mutation checks: the adapter taking the full file for the picture fails 3 e2e and 10 unit tests; `fullUrl` returning the screen file
fails its unit test and the zoom e2e; the "isn't on Inkbunny" head changed fails the missing e2e; dropping the hidden-is-missing line fails its
unit test. All restored.
Budget (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`, port 3642): first load 195.3 KB (S1f 195.1; +0.2 KB: the three
`/ib-*` links parse in every build, the shell's unavailable guard, one lazy door); with idle prefetch 396.2 KB. Review rounds not run.

## Phase 4, S1h review round 1

Two reviewers. Fixed in the commit after ec6ad76.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **important** `plainDescription` deleted any bracketed word (`[WIP]`, `[Part 1 of 3]`) | fixed: Inkbunny's BBCode names only, `=value` without a space, `[img]…[/img]` whole. Tests; mutation (any tag name) fails the unit test |
| 2 | **important** a failed Inkbunny ask in the viewer read "This post isn't on Inkbunny" | fixed: `failure` beside `missing`, the cause's words, Try again unless `off`. e2e for 502 and `off`; mutation (e621's catch for both) fails it |
| 3 | **important** the post page's Inkbunny error well lacked Open on Inkbunny and had Try again for `off` | fixed: the well is a prop (`failed`), e621's unchanged. e2e |
| 4 | **important** an ask could be joined across an account epoch | fixed: the epoch is stored with the ask; one more ask after an abort the caller didn't cause. Unit tests (epoch change in flight; own abort not retried) |
| 5 | **important** UX §13: a keyword on a cold page didn't turn Inkbunny on first | fixed: `ensureInkbunnyOn` before `onIbTag`. e2e |
| 6 | a page past the last kept its own key and address | fixed: replaced by the first page's address. e2e |
| 7 | an `adaptSubmission` exception was cached as missing; `kept` unbounded | fixed: rejects; 200 cap, stale epochs dropped. Unit tests |
| 8 | Shell guard untested; a fixed 1.5 s wait | fixed: `ibLinkOut` (first load, tested) and a source-order check that the guard precedes the switch; the wait is `expect.poll` on the screen files requested |
| 9 | the failure footnote wasn't a live region; row after Undo and the busy dot undocumented | fixed: `aria-live` outside the label; DECISIONS says the row stays and the dot is deferred |
| 10 | docs: O6.7 over-claimed, O6.12 said the viewer fetch was unit-tested, "kill switch" misread | fixed in OBLIGATIONS, DECISIONS, STATE; the 200 page files recorded as deliberate |

Round 1 results: unit 826 (821 before); tsc and eslint clean; full e2e 328 passed, 6 skipped, 5 failed: comics :143 and :264, desktop :130, viewer :185 (environment-only), settings :76 (load flake; passes alone with viewer and settings, 24/24). Budget: first load 195.4 KB (S1h build 195.3), 396.7 KB with idle prefetch. Mutations: any bracketed word stripped fails the `plainDescription` test; the viewer reading every failure as missing fails its e2e.

## Phase 4, S1h review round 2

One important finding and nits; the reviewer confirmed round 1's five fixes (no loops, no double requests, no XSS path, nothing touching e621).

| # | Finding | Outcome |
|---|---------|---------|
| 1 | **important** the viewer's Post info showed the BBCode raw | fixed: `plainDescription` moved to `src/nav/postLinks.ts` (first load, shared by the page and the sheet), the sheet calls it. Unit tests; e2e on the sheet; mutation (the sheet using the raw text) fails it |
| 2 | the image-pair regex was quadratic on many unclosed `[img]` | fixed: an `indexOf` pass for closed pairs, the rest left to the tag pass; values bounded to 200 characters. Unit test (50 KB of `[img]`, of `[img=`, of `[b=`, of `[`); mutation (the old regex) fails it at 1.3 s |
| 3 | a space inside a tag's `=value` | fixed for whitelisted names (`[color=rgb(1, 2, 3)]`). No tag added that can't be confirmed; STATE lists it for the owner |
| 4 | the turn-on's `failed` never reset; a silent failure with no row; a tap during a turn-on did nothing | fixed: reset on mount; a toast when no row is on screen; a second tap joins the turn-on in flight |
| 5 | blacklist turned Inkbunny on | fixed: only open and search do |
| 6 | a failed chunk import or a surviving abort reached the user raw | fixed: `ibFailure` (page and viewer): "Couldn't reach Inkbunny" with Try again; an unreadable reply is an `IbError` "bug". Unit tests |
| 7 | the viewer's failure and missing words weren't announced | fixed: `role="alert"` and `role="status"` |
| 8 | the Shell guard's source-order check | kept, with a comment: a render test needs the DOM and the Next shell, which node-only vitest lacks |
| 9 | a unit test of `useViewedPost`'s failure branch | not added: it needs effects and a renderer; the e2e covers it and OBLIGATIONS says e2e only |
| 10 | the two hooks pass no signal | left; listed in STATE |

Round 2 results: unit 828 (826 before); tsc and eslint clean; full e2e 333 passed, 6 skipped, 1 failed (this slice's own new Post info test, which looked for two dialogs; fixed, `ib-post.spec.ts` 19/19, and mutation-checked). No environment-only failure appeared on that run. Budget: first load 195.7 KB (round 1 195.4; the shared description code is now first load), 397.0 KB with idle prefetch.


## Phase 4, S1h review round 3 (clean)

Nothing important; four nits fixed in one commit.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | the image pass searched a lower-cased copy but cut the original: "İ" shifts offsets | fixed: it scans the text itself with case-insensitive regexes. Unit test ("İ[img]u[/img]x" gives "İx") |
| 2 | `busy` stuck if `setOn` threw; a dangling rejected promise | fixed: `ensureInkbunnyOn` never rejects, `busy` clears in `finally`, a throw is "failed" |
| 3 | Post info's keyword or artist tap didn't turn Inkbunny on | fixed: open and search ask `ensureInkbunnyOn` first (the logic is now `src/screens/ibTurnOn.ts`, with no UI, shared by the page, the sheet and the row). e2e |
| 4 | no test for `ensureInkbunnyOn` | added `ib-turn-on.test.ts` (5 tests: on already, two calls join one, a failed load toasts with no row, the footnote with a row, storage refusing) |
| 5 | the page's and the viewer's busy states | left: S1g's shared busy panel replaces them in the merge |

Round 3 results: unit 833 (828 before); `tsc` and `eslint` clean; `e2e/ib-post.spec.ts` 20/20. Full e2e and the budget not re-run (the round-2 numbers stand; this adds one small UI-free module to the player's chunk).
## Phase 4, S1f review round 2

| # | Finding | Outcome |
|---|---------|---------|
| 1 | "hides their work from guests" and the friends-only state showed in Favorites, where the counts are other artists' posts | fixed: `emptyKind` (params.ts) gives those two only for Gallery and Scraps; Favorites gets the counted "N posts need you signed in to Inkbunny". Unit and e2e; mutation (`own = true`) fails both |
| 2 | a span tap mounted Search again (autofocus, scroll to top) | fixed: `screenKey` ignores Search's params, and the span replace keeps the place (`replaceScreen(…, keepPlace)`). e2e: the same input element before and after, not focused. Not kept: the scroll offset, since the Popular feed itself is replaced and restarts from the top, as an e621 chip change does |
| 3 | a pick appended after a trailing space or tab | fixed: `lastWord` and `pickKeyword` trim the end and split on whitespace; unit ("red fox ", "red\tfox") and e2e; mutation (no trim) fails both |
| 4 | `userKnown` said "no" for a short name or no list | fixed: "unsure" for under 3 characters (no call) and for a reply with no results array; "no" only for a present empty array |
| 5 | the end note and Popular's empty state ignored ratings | fixed: "N left out by your ratings" in the Inkbunny end note; Popular uses `ibNoMatch` when anything is counted |
| 6 | `StateBlock` always drew its paragraph | fixed: none for empty text; e621's panels render as before (unit) |
| 7 | `ibNoMatch` comma for two parts | fixed: "a and b"; three or more take the Oxford comma |
| 8 | blur timer not cleared on focus | fixed |
| 9 | Favorites of an unconfirmed name said "hasn't favorited anything" | fixed: the empty Favorites feed asks `userKnown` too: "no" is no such artist, "unsure" says "Inkbunny showed no favorites for this name.", only "yes" (or a name seen this visit) says "hasn't favorited anything" |
| 10 | no negative test of the host-check fixture | fixed: two `test.fail()` tests (a stranger host, e621 on an Inkbunny screen); they pass by failing |

Round 2 results: unit 803 (the parent's S3 tests are in it); `tsc` and `eslint` clean; full e2e 320 passed, 6 skipped, 2 failed:
`following.spec.ts:283` (known flaky under load) and `:392` (also load; both pass alone). The seven environment-only
failures passed this run. Budget: first load 195.3 KB (394.4 KB with idle prefetch).

## Phase 4, S1f review round 3 (clean)

One fresh reviewer on 1dd9095..4f2e7d4 (all of S1f read at 4f2e7d4). All ten round-2 claims verified; no
material findings; e621 with Inkbunny off unchanged; safety rules hold. Four nits:

| # | Finding | Handling |
|---|---|---|
| 1 | A chip or span change leaves the old feed's in-flight call running until eviction | Pre-existing (a remount did the same); STATE "Open follow-ups (S1f)" |
| 2 | Favorites departs from UX §4's "same feed states as §3" without saying so | DECISIONS "S1f review round 3" |
| 3 | `lastWord` split on three characters, not any whitespace (NBSP, `\r`) | `/\S*$/` after `trimEnd`; unit cases for NBSP and CRLF |
| 4 | The host check's `test.fail()` tests would pass on a timeout or setup error | `hostProblems()` exported; the fixture and two plain tests call it and assert the named host |

## Phase 4, S1g build log (player and comics)

Built on 1dd9095, branch `s1g-player`. The parent runs the review rounds; none ran here.

- **Tests**: unit 811 (`ib-player.test.ts` adds 11), `tsc` and `eslint` clean; `e2e/ib-player.spec.ts` 18, all passing
  (the cap test is the real 600, about 20 s of lane time). Full e2e (`E6_PORT=3651`): 328 passed, 6 skipped, 5 failed:
  `screens-v6.spec.ts:164`, `screens-v6.spec.ts:464`, `viewer.spec.ts:185`, `viewer.spec.ts:212` (the machine-only ones), and
  `settings.spec.ts:76` (a load flake: the file passes alone, 12 of 12). `comics.spec.ts:143` and `:264` and `desktop.spec.ts:130`
  passed this time.
- **Mutation checks** (broken, watched fail, restored): `moveTarget`'s page step made a post step: `ib-player.test.ts` (a page step goes
  page by page) and two e2e (page by page; the timer) fail. The cap counting pages (`shown += pageCount`): `ib-player.test.ts` (600
  four-page submissions) fails. The player's cap branch disabled: the cap e2e fails.
- **Found by the e2e, fixed**: aborting a submission ask on unmount took the shared guest sign-in with it and React's double effect in
  development then waited forever (DECISIONS S1g); an Inkbunny reader link asked e621 for a pool while its post was still loading
  (`useComic` now decides by the pool's sign too).
- **Budget** (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`, served on 3652, `e2e/budgets.spec.ts`): first load
  195.5 KB (S1f 195.1-195.2; +0.3 KB: the `read=ib` parse and `idFromRead` in `routes.ts`, `idNumber`, the card's guard); with idle prefetch
  398.4 KB (S1f 394.3). The server was stopped after.
- **Not verified against real Inkbunny** (no real requests): `type_name === "Comic"`.

## Phase 4, S1g review round 1

Two fresh reviewers read ea6e28f; no hard-rule break, no e621 regression.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important**: an account change mid-ask left the comic page and the viewer on their loader for good (the lane's AbortError was dropped) | fixed: `ibSubmission` asks again in the new account (3 times); unit tests `ib-submission.test.ts` (re-ask, give up, own abort); mutation-checked (re-ask removed: 2 tests fail). An e2e needs S2's sign-in |
| 2 | **important**: the comic page's error state ignored UX §12 | fixed: `IbAskFailed` (`SitePanel` by cause, Try now, Open on Inkbunny always), busy asks again when the wait is up; e2e busy, unreachable, off |
| 3 | **important**: the viewer/reader cold link treated an error as missing, no words or retry | fixed: error and missing kept apart; error: §12's panel with Try again (re-runs the ask), Open on Inkbunny; missing: §11's words; e2e; mutation-checked (error as missing: the e2e fails) |
| 4 | **important**: a blocked comic gave no explanation; the tile label said "guests" for friends-only | fixed: `IbBlocked` by `ib.blocked`, tile and reader words by kind (`ibBlockedWords`); e2e guest and friends. The compact Sign in waits for S2 (DECISIONS) |
| 5 | **important**: O6.10 had no test that could fail; a "Back" claim never pressed Back | fixed: e2e records `/pools.json` over the comic, the reader, the viewer and the Pages sheet and expects none; mutation-checked (the negative-pool guards in `usePool` and `useComic` removed: it fails); the Back claim is dropped; OBLIGATIONS rows say so |
| 6 | nit: Refresh was a no-op after the first load; an empty description was asked again | fixed: `AskOpts.fresh`; kept as `described: describe` |
| 7 | nit: `owned` cleared owners for any epoch; stale accounts' posts served | fixed: ignore an older epoch, clear on account change |
| 8 | nit: the shared ask took the first caller's signal | fixed: the ask is never cancelled, each caller's signal stops its own wait; the lane is the first caller's (documented) |
| 9 | nit: after the cap, Play re-ran the end and re-toasted; the e2e matched the block; Next jumps to the block | fixed: capped means paused (`togglePause`, `next`, `running`); the e2e counts the real `[data-sonner-toast]` and presses Play and → after; the Next jump noted in DECISIONS; the title says what it tests |
| 10 | doubt on viewer 185/212 and screens-v6 164/464 | environmental on this machine (same on base 0dae98f) |

Round 1 results: see the commit's report (unit, e2e, budget below).

Round 1 results: unit 816 (`ib-submission.test.ts` adds 5); `tsc` and `eslint` clean; full e2e (`E6_PORT=3651`) 340 passed, 6 skipped,
0 failed (`ib-player.spec.ts` 25); mutation checks for 1, 3 and 5 caught and restored. Budget (production build, test Worker,
3652, server stopped): first load 195.5 KB (unchanged); with idle prefetch 403.0 KB.

## Phase 4, S1g review round 2

One reviewer: confirmed round 1's #4-#9, the lane, submission and cap logic, the hard rules.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important**: round 1's `pointer-events: auto` on `.player-center` for a missing post took the whole overlay, e621's note included: swipe-down, tap and double tap no longer reached the stage | fixed: `.player-center` stays none; `.ib-ask-hit` on the Inkbunny panels only; e2e `an e621 link to a post that isn't there keeps the stage under its note`; mutation-checked (the centre made clickable: it fails) |
| 2 | **important**: the comic page's busy cycle kept a stale "Trying again in 1 s" and a stale countdown on a second busy answer | fixed: the panel is keyed by the answer and counts its own `until`; the retry resets the panel; at most 5 busy answers in a row then Try now (DECISIONS); e2e `busy twice in a row` (fake clock) |
| 3 | **important**: the viewer and reader cold links had no self re-ask, no `until` | fixed: the timer and the cap live in `IbAskFailed`, both hooks pass `until` and `auto`; e2e `busy on a viewer cold link … loads by itself`; mutation-checked (the timer off: both busy e2e fail) |
| 4 | nit: two `next()` calls could both toast at the cap | fixed: `cappedNow` ref |
| 5 | nit: exhausted re-asks threw an AbortError the screens swallow | fixed: `IbError("unreachable")`; the unit test says so |
| 6 | nit: `IbAskPanel` importing `StatePanels` | confirmed no first-load weight: `ib-chunk.spec.ts` and the budget re-run |

Round 2 results: unit 816; `tsc` and `eslint` clean; full e2e (`E6_PORT=3651`) 342 passed, 6 skipped, 1 failed (`comics.spec.ts:264`, on the machine-only list);
`ib-chunk.spec.ts` passes; `ib-player.spec.ts` 28. Mutation checks: the centre made clickable (e2e fails), the self re-ask off (both busy e2e fail), both restored.
Budget (3652, test Worker, server stopped): first load 195.5 KB (unchanged), with idle prefetch 403.6 KB.

## Phase 4, S1g review round 3 (clean)

Nothing important. Four nits, all fixed: the busy-run count is per submission; `askError` stores `until || null`; the viewer's `ibPausedUntil` read can't
strand the panel; `BUSY_AUTO_MAX`, the retry timer and the cap-once guard are tested (`ib-busy.test.ts`, 4; mutation-checked: the constant and `capOnce` broken
fail it). Two concurrent `next()` calls in the player itself stay untested (DECISIONS). Unit 820; `tsc` and `eslint` clean; `ib-player.spec.ts` 28 passed.

## Phase 4, S1h merge with S1g (3504413) and one fetcher

Merge of `claude/pensive-williams-51e2d7` (S1g, 3b37eb5): conflicts in the docs (both kept), `e2e/ib-mock.ts` (both slices' fields),
`Shell.tsx` (the `ibLinkOut` guard ahead of S1g's `ibComic` case and the `ibPost` case) and `Viewer.tsx` (S1g's cold-link path
taken whole; Zoom/Save's `fullUrl` kept). The merge commit builds with both fetchers in place; the next commit removes S1h's.
Unification: DECISIONS "S1h: merged with S1g". Mutation checks: the e621 missing note made clickable fails S1g's hit-test e2e; the
viewer reading a failed ask as missing fails the viewer-ask e2e; a second `submission_ids` call site fails the one-fetcher scan.
Results are in the commit's message and STATE.

Merge results: unit 845 (S1g's side 856 at the merge commit, which still held both fetchers); `tsc` and `eslint` clean; full e2e 366 passed, 6 skipped, 5 failed: screens-v6 :164 and :464, viewer :185 and :212 (environment-only) and `foryou.spec.ts:54` (a flake; the file passes alone, 19/19). Budget: first load 195.9 KB, 406.9 KB with idle prefetch.

## Phase 4, S1h merge review fixes (the final tree)

Fixed after the merge review: O6.12's cited tests; the unreachable `NotFoundScreen` after `ibPost`; a hidden post, page or comic reads
"isn't on Inkbunny" everywhere (`ibBlockedWords`); `keep()` is the one writer of the kept submissions (the cap of 800 and other accounts'
entries, for an ask and a feed's hand-over; a hand-over no longer replaces a described owner, so a retry makes no extra call); the DECISIONS
"S1h" header says it is superseded; `index.ts`'s comment.
Results on the final tree: unit 849; `tsc` and `eslint` clean; full e2e 364 passed, 6 skipped, 7 failed, exactly the environment-only ones
(comics :143 and :264, desktop :130, screens-v6 :164 and :464, viewer :185 and :212); budget (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`)
first load 195.9 KB, 406.9 KB with idle prefetch. The earlier "845 / 366 / 195.9" results were the merge commit's.

## Phase 4, S1g and S1h merged here (72dbd77)

S1g merged first (3b37eb5); s1h-post then merged that in and moved both slices onto one fetcher
(`ibSubmission`), reviewed (0 important in code; fixed in 2b2bb41), and merged here (72dbd77).
On 72dbd77: unit 849, `tsc` and `eslint` clean; full e2e 364 passed, 6 skipped, 7 failed, exactly the
environment-only set (comics:143, :264, desktop:130, screens-v6:164, :464, viewer:185, :212); Inkbunny
e2e 61/61 on the S1g merge. Budget on a production build with `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`:
first load 195.9 KB of 200 (406.8 KB with idle prefetch). `e2e/ib-shots.spec.ts` (skipped unless
`E6_SHOTS` is set) takes every Inkbunny guest screen at 375×812 and 1280 for the S1 UX and design rounds.

## S1 UX and design round 1

The UX and design reviews of the S1 guest screens (screenshots of every screen at 375 and 1280, `e2e/ib-shots.spec.ts`). The findings are
numbered as the fix list gave them: 1-6 important, 7-12 nits; three more were declined. Retaken screenshots: `shots-s1-r2` (28 screens a size).

| # | Finding | Outcome |
|---|---|---|
| 1 | **important**: no screen says which site a post is from (UX §0.3): the footnote lacks the bold "Inkbunny" | fixed: `SiteWord` (`src/components/PostFoot.tsx`) first on the line after any New badge, on the card, the post page header (and its gate), the viewer and player bars and Post info; an e621 post gets "e621 ·" only while Inkbunny is on (`ibFlags.on`), so with it off e621's footnote is byte for byte what it was; e2e `an Inkbunny card's footnote starts with a bold Inkbunny…`, `with Inkbunny off the footnote is exactly as before: no 'e621 ·'`, `with Inkbunny on it says e621 ·`, and the bars, Post info, player, a one-page post; unit (`ib-post-modules`: the card's markup, e621's has no `post-site`) |
| 2 | **important**: `postLabel()` put " · page N of M" inside the mono `.post-id` | fixed: `postLabelParts()` returns the id and the page words apart; the card and the post page set only the number in mono; Post info's Inkbunny line is footnote text with only the number in mono (e621's stays mono throughout, as it was); the bars were already one face, and keep "page 2 of 3" together (`.nowrap`); `postLabel()` stays for the strings (aria-labels, the toast); unit `postLabelParts` |
| 3 | **important**: Post info: keywords labelled "General"; 800×600 where the page says 1600×1200; a green ring on the artist row | fixed: "Keywords" as the post page; the full file's dimensions in both (Inkbunny sends no byte size, so none shows in either); the ring: measured, a pointer open leaves the row `:focus` and not `:focus-visible` (the browser's own rule), only a keyboard open shows it, and e621's Post info is the same sheet, so nothing to change (DECISIONS); e2e `the viewer's bar and Post info say Inkbunny; keywords are 'Keywords'; the file is the full one` |
| 4 | **important**: Open on Inkbunny a broken inline link (24 px icon over the words); outside `.state-acts`; the failure panel spans both columns at 1280; no way out on the feed panels; "Your feed is fine" contradicts a blank feed | fixed: `a.btn-quiet` is an inline-flex 44 button with the 18 `state-icon`; `SitePanel` takes `extra` (a node in its own `.state-acts`, 4 under the main action, the only one when the cause has none: off, cap); `IbAskFailed` passes it; the artist page's busy, unreachable and off panels get Open on Inkbunny to the artist's page (`FeedView.siteOut`); at 1280 a failure or missing state on the post and comic page keeps the 600 column; unreachable says "Inkbunny didn't answer." (e621's line untouched); Search and Popular have no obvious Inkbunny page, so none (DECISIONS); e2e (the panel's actions and sizes, off alone, the 600 column, the artist panels), unit (`ib-states`) |
| 5 | **important**: the friends-only comic: the block between the title and the artist card touching it, straddling both columns, Open on Inkbunny twice | fixed: the block is the top of the pages column (where the Pages grid starts), 8 above and 24 below, with a sentence; its own Open on Inkbunny is the one way out, and the links row is not drawn for a locked comic; e2e `friends-only: one state block…` (left column, spaced from the artist, one link) |
| 6 | **important**: the comic header says "A series" | fixed: "Comic · N pages" when Inkbunny types it a Comic, else "N pages" (UX §6's words); neither §6 nor e621's comic page has a Read action beyond Play (which Inkbunny's page has), so none invented; e2e `its words…`; ib-player's old expectation updated |
| 7 | nit: the lock well's heading and sentence break badly (375-10, 375-11) | fixed: `text-wrap: balance` on `.post-gate b` and `small` |
| 8 | nit: the artist's name changes case between screens | fixed: `artistLabel(post, tag)` (the username's own case, underscores as spaces) on the card, the post page header, chips and gate, the ⋯ sheet, the viewer and player bars, Post info (and its blacklist label), and the search suggestions; e621's tag names are untouched (the helper only reads `uploader_name` when the post has `ib`) |
| 9 | nit: at 1280 the comic page's side column lines up with nothing | fixed: an Inkbunny comic's side starts level with the first row of pages (36 under the title row), or level with a locked comic's state block; e621's comic page is unchanged (scoped by `data-site="ib"`); e2e |
| 10 | nit: the cold-link row is below the fold and its line truncates | fixed: "Its posts and search join your feeds."; on a narrow screen the row sits directly under the picture (`:has`, the side column's children reordered), in the side column from 1280; the line may take two lines; e2e |
| 11 | nit: the player's comic capsule truncates the title at 1280 | fixed: an Inkbunny capsule's title keeps what is left of the capsule and the hint gives way first; e621's capsule is unchanged; e2e |
| 12 | nit: the shots lack some screens | fixed: `ib-shots.spec.ts` adds 25 an empty artist, 26 an artist not found, 27 the post page's ⋯ menu, 28 the cold-link page scrolled to the switch row, and waits for Popular's cards and for the artist rows and "Favorites of" |
| D1 | declined: a "Sign in" button on guest-blocked posts and the guest heart's Sign in | S2 builds Inkbunny sign-in, and the feature ships only after S4 (the `TODO(S2)` stays) |
| D2 | declined: the Settings › Sources row | PLAN §8 and GOAL put it in S4 |
| D3 | declined: relabelling the 1280 sidebar's e621 account chip on Inkbunny screens | S2 adds the Inkbunny account |

Round 1 results: see STATE (unit, e2e, budget).

## S1 UX and design round 2

Three fresh reviewers read 6df4899: UX, design, and a code review for e621 regressions (none found). Findings are numbered as the fix list gave them.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important**: the ⋯ head's line is all mono and has no site word | fixed: `SheetContext.line` takes a node; the head is `SiteWord` + `PostIdWords` (only the `#id` mono for Inkbunny, the page words plain); e621's head with Inkbunny off is the same text in the same face; e2e `the ⋯ head…` |
| 2 | **important**: Post info's site word not bold | fixed: `.post-site` is 700 everywhere; the order stays "site · #id · page · time" (e621's line is "#id · time", so the two match with the site word in front); with Inkbunny on, e621's word is 12 px beside its 12 px mono id (the ⋯ head and Post info); e2e bold check |
| 3 | **important**: Inkbunny suggestions only as wide as the input at 375; the footnote peeks out | fixed: for the Inkbunny form only (`.search-form[data-ib]`) the list hangs from the whole row, back button to Search; the footnote is hidden while it is open (`:has(.suggest)`); e621's TagInput list is untouched (its names truncate the same way at 375: see STATE follow-ups); e2e |
| 4 | nit: `.post-gate small` 26ch splits a line that fits | fixed: 36ch for an Inkbunny gate (`data-site="ib"`); e621's gate keeps 26ch; e2e one line |
| 5 | nit: the ⋯ popover wraps "Open on Inkbunny" | fixed: a popover holding an Inkbunny row is 320 wide (`:has([data-site-link="ib"])`); e621's stays 300; e2e |
| 6 | nit: "Submission #8970" | fixed: "Post #8970" |
| 7 | nit: the locked comic uses the Goo "?"; tiles are portrait | fixed: the lock block of the post page (`.post-gate`); when every page is locked there is no "Pages" header and no tiles; a tile with no picture (a partly locked comic) takes the thumbnail aspect (4:3) instead of portrait; ib-player e2e updated |
| 8 | nit: page words repeated and truncated | fixed: dropped from feed cards, the viewer and player bars; kept on the post page header, Post info and the ⋯ head; `postLabel` for aria-labels and toasts as it was |
| 9 | nit: the player's comic pill truncates its hint at 1280 | fixed: an Inkbunny capsule sizes to its content, up to 320; e2e |
| 10 | nit: Open on Inkbunny twice on a blocked post page | fixed: only the page's row; the well has none (the comic page's block keeps its own: the links row is gone there, round 1 #5) |
| 11 | nit: the artist's avatar flips between photo and Bends | found: only timing and data. The header reads the avatar from the artist's own posts, so it shows the Bends mark until the first post has arrived, in the busy, unreachable and empty states (no post, nothing to read), and in Favorites (other people's posts). The shots now wait for the cards and the photo. No fallback to the autosuggest icon: it is asked only for an empty gallery, and a second ask per artist page costs a lane slot (DECISIONS) |
| 12 | code nits | fixed: where a footnote names its site the lead ("New · e621 · 2h ·") takes the ellipsis and the number stays whole (`.post-when:has(.post-site)`, a flex row; without a site word the markup renders as before); e2e: an e621 post's Post info line has no site word while Inkbunny is off |
| 13 | shots | added 29 the guest-blocked artist, 30 the end-of-feed gap, 31 Popular empty for "today"; the 600-post cap shot skipped (the e2e needs 2 minutes of scrolling) |
| 14 | the sidebar lights Following on Search, Popular and Results | left: e621's Search is the same (`activeTab` lights the tab a pushed screen was opened from) |
| D1 | declined: the guest heart's toast with no action | UX §9's words are in; its Sign in action is S2's |
| D2 | declined: Popular's heading and the chip's green ring | UX §5's words; the ring is DESIGN's selected state |
| D3 | declined: co-credited artists in lower case | only the uploader's case is known |
| D4 | declined: Results without the site switch | not in the spec; the theme and the footnote carry it |

## S1 UX and design round 3

| # | Finding | Outcome |
|---|---|---|
| 1 | the artist-not-found Search lands on e621 search with Inkbunny off | fixed: it goes through `ensureInkbunnyOn` (the "Inkbunny turned on · Undo" toast), then opens Inkbunny search; e2e from a cold `/ib-artist/Nobody_Here`; shots 32 and 33 |
| 2 | blocked post: Open on Inkbunny in the lock well, no row under the info panel | fixed for guest and friends-only posts (`blockedWell`); the wording stays: UX §11 fixes "Sign in to Inkbunny to see this post" (its Sign in button is S2's, the `TODO(S2)` stays), so `ibBlockedWords` and its tests are unchanged; e2e (`ib-post`, `ib-round1`) |
| 3 | the row's subtitle carries page words | fixed: "Post #9000" (`postLabelParts().id`); e621's reads as before; e2e |
| 4 | a quiet button never stands alone | fixed: `OpenOnInkbunny` has `tonal`; used for the missing post, the locked comic, the post-page well, and a panel with no main action (off, cap: `SitePanel.extra` may be a function of "no main action", the artist feed's too); quiet under Try now / Try again; comment fixed; e2e |
| 5 | shots 28 and 30 | fixed: 28 removed (the row is in view in 23 at both sizes); 30 scrolls to the end, "That's everything" and "2 posts need you signed in to Inkbunny" above the tab bar |
| 6 | show the title | fixed: an Inkbunny post's title is the info panel's first line (`post-title`); e2e |
| 7 | Popular-empty button label | fixed: "Show this week" / "Show this month"; e2e |
| 8 | empty artist mood and wording | fixed: snooze Goo for the default empty; "scraps" lower case; the name is spaced ("Quiet Person") |
| 9 | non-breaking hyphen | fixed: "signed‑in members"; e2e |
| 10 | curly quotes | fixed: “X” in the not-found head and the Results empty sentence; tests updated |
| 11 | chips on the guests block | fixed: hidden there only; every other empty state keeps them, as e621's artist page does; e2e |
| 12 | code nits | fixed: (a) the note is `visibility: hidden` while suggestions are open, so nothing jumps; (b) an e621 ⋯ head test opens ⋯ and asserts exactly `#1149`, mono, no `data-plain`; (c) the player test asserts "page 2" in the pill after →; (d) a test for `pageWords = tagless` (feed card without, post page with) |
| D1 | two ⋯ / Share paths on the post page; Post info opening on the artist row; the Play FAB over the first chip at 375; the 1280 single column for Artist, Popular and Search | declined: each is the same code as e621's (`PostFrame`, `Sheet`, `PlayFab`, the 600 column of e621's artist page); follow-ups in STATE |
| D2 | Popular grid toggle; the switch row's position at 1280 vs 375 | declined: UX.md asks for neither; follow-ups |

## S1 UX and design round 4 (the last; on c439637, shots-s1-r4)

Three fresh reviewers: UX (mobile critique), design (DESIGN.md + UX §0, §14), code (13e3990..c439637).

- **Code: clean** (0 important). Nits: a shadowed `who` in `emptyState` → renamed `display` (fixed); chips
  hide only once the feed settles as "guests" (accepted: a one-time settle); a deferred Search push after
  turning Inkbunny on if the user left meanwhile (accepted: load-time only); an unindented JSX block (fixed by
  the edit below).
- **UX: clean** (0 important), 8 nits. #3 = design #1, fixed. Follow-ups (STATE): artist-not-found Search
  could carry the name into the field; server-side `off` wording vs the user's own switch (needs a UX §7/§12
  edit — owner's call); a chevron on the comic page's artist row and Open on Inkbunny in the comic ⋯ sheet;
  Popular-empty at Month has no action; the turn-on toast over the first card. Inherited: the reader chip's
  chevron direction. S2: the guest heart's way out.
- **Design: 1 important, fixed.** The guests-hidden artist's Open on Inkbunny was hand-rolled without the
  external-link glyph → now the shared `OpenOnInkbunny` (tonal); e2e asserts tonal + glyph. Nit #2 fixed:
  Post info's Inkbunny line in the footnote order ("Inkbunny · 1m · #9000 · page 2 of 3", UX §0.3; page words
  kept per round 2); e621's unchanged. Nit #3 (toast over the fav pill) = the UX follow-up above.
- Every round-3 claim checked by the design reviewer: 13 of 13 match.

Round 4 ends with code and UX clean and the one design important fixed in place, so S1's review rounds are
closed (GOAL §4: at most four).

## S2a review round 1

Build before the round: unit 899, e2e (port 3642) 401 passed, 22 skipped, 9 failed: the 7 environment-only ones, `desktop.spec.ts:315` (a flake, passes alone) and
`screens-v6.spec.ts:25` (mine: Settings now has the Sources row; the test now expects 5 rows). Budget on a production build with
`NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`: first load 196.5 KB of 200 (S1 left it at 196.3), 411.2 KB with idle prefetch; server stopped.
Reviewers (fresh general agents): code and obligations; security (attacker on the sign-in path). Neither found anything material.

| # | Finding | Outcome |
|---|---|---|
| C1 | `useIbSubmission` returned the old account's answer until the re-ask landed (a blocked gate lingering after sign-in, a member-only post after sign-out) | fixed: the answer carries its account and is ignored for another |
| C2 | O3.2's tests didn't prove "once" or the epoch gate | declined in part: the hook fires per dead call by design, the store's `sid` guard makes it one event; the epoch gate has its own lane test (a call queued before an account change is refused). Added: a sign-in over a sign-in ends the old web session and sid; another tab's newer sign-in is not removed |
| C3 | Two tabs with Remember: tab B's sign-out erased tab A's newer `ib-creds` | fixed: only the sign-in being left is removed from the device |
| C4 | A sign-in waits out the lane's 30 s back-off with the sheet locked | declined: bounded at 30 s, the "can take a little while" line shows at 5 s, Back leaves; a sign-in jumping the pause would be the one request sent while Inkbunny asked for quiet |
| C5 | A login that times out after Inkbunny accepted it leaks a session | declined: not fixable client-side (the sid is never seen); it expires on Inkbunny |
| C6 | `loadIbUser` has no callers | fixed: removed |
| C7 | Focus isn't returned to the password field after a refusal | declined: the error is a `role=alert`; revisit with the UX round |
| S1 | Remember starts on for a first Inkbunny sign-in when e621 is signed out | declined: UX §2 says it starts as e621's, whose sheet starts on; the switch is in the sheet. Logged in DECISIONS |
| S2 | Scroll places (`e6ss:anchor:ib:…`) named the account's queries and outlived an Inkbunny sign-out | fixed: `forget()` calls `dropAnchors()` as e621's sign-out does |
| S3 | A tab closed without Remember leaves sessions on Inkbunny | declined: nothing secret stays; they expire; a `pagehide` beacon was not asked for |
| S4 | The sign-in form has no `method` | fixed: `method="post"`, so a regression could never put the password in a URL (the scan test forbids `action` and `method="get"`) |
| S5 | `signOut` of a signed-out store doesn't cancel a sign-in | declined: unreachable from the UI (Sign out shows only with a sign-in held) |
| S6 | "Show" stays on after a refusal | fixed: it turns off |
| S1 + C8 | the Remember default, as above | one entry |

## S2a review round 2 (clean: nothing material)

Fresh code and security reviewers again. No material findings. Minor and nit findings, all checked against the code:

| # | Finding | Outcome |
|---|---|---|
| 1 | A sign-in without Remember in one tab removed another tab's remembered sign-in (the round 1 fix covered only sign-out) | fixed: `persist` removes only the sign-in this tab held (or none) |
| 2 | Sign-out ended the website session, then the API sid: a hung website delayed `api_logout` | fixed: both at once (`Promise.allSettled`); the test proves the API logout goes out while the website never answers |
| 3 | `WEB_TIMEOUT_MS` (120 s) contradicted its comment ("longer than the server's 270 s") | fixed: the comment says what it is; a session sealed after the client gave up is left to expire |
| 4 | Every `bug` at sign-in read "Check the username and password" (a ban code, a reply without a sid) | fixed: a new `error` reason, "Something went wrong. Try again."; `check` is only the pre-send check |
| 5 | A sheet closed with Back while Inkbunny answered: success toasted, failure was silent | fixed: the failure is toasted |
| 6 | The password field lacked `autoCapitalize`/`autoCorrect` off (Show makes it text) | fixed |
| 7 | Two "Sign out" buttons share a name on the computer's one-page Settings | fixed: `aria-label="Sign out of Inkbunny"` |
| 8 | `Sheet`'s lock ref was set after paint | fixed: a layout effect |
| 9 | Focus after a refusal, the Tab trap with a disabled submit, `role=status` that appears and goes | declined for S2a (the e621 sheet has the same pattern); on the list for the UX round |
| 10 | The signed-out hook's `sid` guard is nearly unreachable (a second call is already epoch-gated); O3.2's "once" test proves it by the epoch | kept: the guard is cheap; the epoch gate has its own lane test |
| 11 | "Sign in again" opens an empty username after a dead session | declined: the name is forgotten with the session on purpose; prefill is a UX-round question |
| 12 | `readGuest` doesn't validate the stored guest sid; the Sources "Couldn't sign out" toast is unreachable | declined (S1 code, same-origin storage; harmless) |
| 13 | A busy answer after the website form posted can leave a session no one holds; two-tab and closed-tab orphans | declined: not fixable in the client (the server could end it; a Worker/route change is outside S2a) |
| 14 | Device-wide `comicPlaces` and the artist-bridge cache | noted for S2b/S2c: nothing S2a stores names an account |

Final tree: unit 902; `tsc` and `eslint` clean; the Inkbunny e2e specs (ib-signin 14, ib-post, ib-chunk) pass.

## S2a merge review (0e24181)

One fresh code reviewer: **clean** (0 important). Nits: (1) the sign-in sheet's `off` line kept the old "turned off
for now" (S2a branched before DECISIONS 2026-11-30) → fixed; (2) a signed-in user whose post still comes back
guest-blocked reads "Sign in to Inkbunny to see this post" with a tonal Open on Inkbunny — only on an odd answer,
the way out is there → accepted.

## S3a review round 1 (on 6bd4... the S3a tip before fixes; two fresh reviewers: code, and "prove or break the obligations")

Findings, checked against the code, all fixed unless noted:
- **Material, fixed**: another e621 account's favorite flag stayed on posts already loaded (`ib.e6Stats` now carries its `reader`; `heartOf` ignores a flag read by another account and takes it out of the count).
- **Material, fixed**: an Inkbunny artist named like an object key (`constructor`, `__proto__`) read an inherited value as an answer (`Object.hasOwn`; test).
- **Material, fixed**: a late twin could overwrite a newer kept answer and its description (skipped unless the ask's own answer is still what is kept; test, mutation-checked).
- **Material, fixed**: goo counted under the Inkbunny id (now `heartOf(post).id` at all five sites); the card celebrates a matched post's heart; the player and viewer labels read e621's count (`heartLabelCount`).
- **Material (unproven), fixed**: `heartPops`/`heartLands` gates had no test (favs-heart-gates.test.ts); the cancelled-feed test now ignores the signal so only the queue's own guard holds; a failed tag lookup is asked again (test).
- The e2e host check failed 35 Inkbunny specs (the artist bridge asks e621 on an Inkbunny screen by design): `isBridgeRequest` sets aside only `/artists.json`, `/tags.json` and `md5:` searches; any other e621 request still fails.
- Nits fixed: stale in-memory artist answers after storage came back; `MEMO_MAX` 1,500; the twin lookup for a user-opened page is in the `user` lane; the UX §9 second pill is marked S2 (OBLIGATIONS OD.5).
- Nits accepted (DECISIONS): a cold page waits up to 2.5 s for e621 and a late twin shows on the next open; no in-flight sharing between a feed's lookup and a page's; the post-info stat rows still show Inkbunny's count.

## S3a review round 2 (one fresh reviewer on the whole diff; 0 material)

Round-1 fixes verified in the code. Nits, fixed: a lookup across an account change returned memo hits read as the old account (now empty); a late match is held to your ratings again (test); the late-twin test was too weak to reach its guard (now mutation-checked). Accepted/recorded: a feed looks up page 1 of a multi-page submission only, so page 2+ in the viewer/player shows Inkbunny's heart (DECISIONS "known S3a limit"); the bridge asks in the `page` lane even for a feed's first page; integer-like artist names evict first in the answer store (≤300, harmless); DECISIONS' memo size corrected.
Mutation checks (broken, watched fail, restored): the queue's `bridged()` call (5 failed); `heartOf` returning the post (5); a failed lookup remembered as a miss (1); the late-twin guard (1).
Round 2 ends with nothing material, so S3a's review rounds are closed.

Final numbers: unit 900; `tsc` and `eslint` clean; full e2e (3651) 409 passed, 20 skipped, 8 failed: the 7 environment-only ones plus `screens-v6.spec.ts:454` (the filter sheet's chunk failing to load in dev; the same family as :164, not touched by this diff); the Inkbunny specs 128/128 after the last fix. Budget (production build, port 3652, stopped): first load 196.9 KB of 200 (was 196.3), 409.2 KB with idle prefetch.

## S3a merge review (96c1c32)

One fresh code reviewer, looking for semantic conflicts between S3a (bridge UI) and S2a (sign-in): **1 important,
2 nits, all fixed**.
1. A post blocked for guests has no file hash, so the lookup asked nothing and kept "e621 has none"; after an
   Inkbunny sign-in brought its file, the memo still said none (no e621 tags for the blacklist, no "Also on
   e621", no e621 heart). Fixed: a post with no hash isn't kept as a miss (`bridgeFeed.ts`); unit test, which
   fails with the fix reverted.
2. An unmatched Inkbunny post's heart said "Sign in to Inkbunny to favorite" with no way in, and said it to a
   signed-in user too. Now: signed out, the toast's Sign in opens Inkbunny's sheet (e2e); signed in, "Favorite it
   on Inkbunny for now" until S2c builds the heart.
3. Stale "waits for S2's sign-in" comments in `favs.ts` → S2c.
4. After the merge, `screens-v6` "if the filter menus can't load" failed every run: S3a's new lazy imports of
   `actions.ts` and `toastLook.tsx` made the dev bundler put FilterSheets in a shared chunk (`src_0resul0…`),
   so the test's `route(/FilterSheets/)` no longer caught it. Not a user-facing change. The test now aborts
   whichever chunk *defines* the module (its Turbopack definition marker), so a chunk's name doesn't matter.

## S2b review round 1 (code, fresh reviewer)

2 important, 6 nits. Fixed: (1) after an expired search the re-search appended posts that entered the inbox meanwhile below older ones and raised `inboxTop`: the queue now holds a `cutoff` (the inbox's newest time before the re-search), leaves later arrivals out and leaves `inboxTop` alone; the pill brings them in (test: ib-inbox.test.ts › posts that entered the inbox during an expired search); (2) a share link's borrowed e621 sign-in chose the site: Following now decides by `creds !== null && !link`; nits: `<InboxFeed key={user}>`, `mark(top, user)` ignores an account that left, a forced mark with nothing to move says so, the e621 title count ignores an Inkbunny badge, `countNewer`'s `more` needs a full page. Accepted: countNewer counts rows the ratings would hide; a stale sidebar badge after signing out and back in as the same account; the site chip isn't arrow-key navigable (the `Seg` markup without its handler, to keep v6 out of the first load).

## S2b review round 2 (code, fresh reviewer)

0 important, 4 nits; verdict clean. Fixed: a refresh clears the failed-mark hold. Accepted: a second bg search when the mark's check finds newer posts; "All caught up" after a mark even if the pill later brings newer ones (the same rule as e621's); an unreadable inbox time can end the New run early (malformed data only).

Results on the final tree: unit 933; typecheck and lint clean; full e2e 431 passed, 23 skipped, 9 failed: the 7 known environment-only ones (comics 143, 264, desktop 130, screens-v6 Dropdowns and Top bar, viewer 185, 212), the known flake states-v6:61, and the sign-out test of ib-following.spec.ts, which failed only while source was edited under the running dev server (passes alone and in three later runs, 22/22).


## S2b merge review (e8bde87)

One fresh code reviewer: **clean** (0 important). The bridge keeps the inbox's order, stamps (`ib.inbox`,
`ib.again`), `inboxTop`/`countNewer` and M/T marking (they read the raw search page). Nits: (1) the "asks e621 for
nothing" wording → fixed (DECISIONS 2026-11-30, the mock's comment); (2) a late twin that settles in the few ticks
between the 4 s cap and the page push misses those posts until the next bridging (pre-existing in S3a) →
follow-up in STATE; (3) the first inbox page can wait up to 4 s on a slow e621 (bounded; accepted); (4) a late
twin's tags change a card's height (S3a behaviour; accepted).
Full e2e: 446 passed + the 7 environment-only + settings:76 (passes alone). First load 198.0 KB e621-only;
250.5 KB with Inkbunny on and signed in (QUESTIONS Q10, the owner's call).

## S2c review round 1 (2026-11-30; fresh code reviewer and fresh security reviewer, on 6f95bd8..f8c4daa)

Security: no leak of the sealed session or sid (URLs, logs, toasts), no cross-account write through the epochs, no injection or open redirect, no new Inkbunny call but read-only `api_watchlist`. Code: e621's heart, reset and celebrate unchanged; the chunk rule holds.

Fixed:
1. **A heart left lit when another heart's answer changed the website session** (both reviewers, medium-high): hearts for different posts run together; one answering robot/changed/off/expired bumps the queue's epoch, the others come back `stale` and were left lit with nothing sent. `runIb` now rolls a `stale` heart back (the account's own change still returns, its overlay having been wiped). Test: ib-heart.test.ts › a heart whose website session changed under it.
2. **An expired website session turned every heart into "Open on Inkbunny" with no explanation** (code, medium; UX §9 lists only four causes for Reading only): an expired session now drops the blob and leaves `hearts: "ok"`, so the next heart asks for the sign-in again; the causes robot, changed and off still make Reading only. (After a reload, which knows only that there is no session, it is Reading only, as UX §1 says.) e2e and ibSession test changed to say so.
3. **A pending heart could fire later** (both, medium-low): the window is 60 s (was 5 minutes) and an account switch drops it.
4. **The empty inbox said "None of the artists you watch…" before the list was known, or when it failed** (code, low-medium): now "Nothing new since you looked." until the list is ready.
5. **A stalled heart held every heart and the website logout for 120 s** (code): hearts have their own 30 s limit (`FAV_TIMEOUT_MS`).
6. `window.open` for Reading only gets `noreferrer` too; the Open on Inkbunny link's label says it opens a new tab and whether it is favorited; your favorites' id is re-checked in `searchFields`.

Not changed, and why: the player's and viewer's heart keep `aria-pressed` in Reading only (a separate, larger change to those bars; noted for the owner walk); `readingOnly` doesn't end the dropped session on Inkbunny (a robot check would stop the logout too; it expires); a client cooldown after busy (the server's limits bound it); `changed` stays one counter (a Favorites reload after any heart is correct, just early); the Sort chip on Artists with only Inkbunny signed in does nothing to Inkbunny's rows (they are A to Z, listed in DECISIONS).

## S2c review round 2 (2026-11-30; fresh code and security reviewers, on 6f95bd8..754eec7)

Security: clean (no high or medium; no leak, cross-account write, injection or settings call). Code: no confirmed bug in the production code; e621's paths unchanged.

Fixed (tests that did not prove their claim, code reviewer, medium):
1. The e2e "signing out forgets the hearts" used `page.goto`, which wipes memory anyway: the wiring is now proved in `src/state/__tests__/favs-reset.test.ts` (an Inkbunny sign-out or another account resets Inkbunny's hearts through `getFavs()`), and the e2e is renamed to what it shows.
2. The e2e "a heart given elsewhere shows up in Favorites" was vacuous: it now hearts a post, goes to Favorites in the same page session and expects the card. That found a real gap: `IbFavorites` kept its last-seen heart count in a ref, lost when the screen remounted, so a remounted screen showed its cached list; the count is now module-level.

Declined, with reasons: a pending heart after the sheet was closed (two reviewers, low): it needs the user's own tap on that heart and on the toast's Sign in, and lapses after 60 s and on an account switch; there is no clean close signal for a sheet (DECISIONS). A heart that timed out at 30 s may have gone through on Inkbunny (low): noted in DECISIONS; the next load shows the truth. A retry after a sign-in sends `add` from a stale post (low; the form with `stars=1` is an add, not a toggle). Heart B lost silently when heart A found the session dead (low; rolled back, A's toast says what to do).

## S2c merge review (0b7586a; fresh reviewer, on 3b2b426..0b7586a)

Merged onto the owner-walk fixes (commas in `IB_SID`, Inkbunny's code on a sign-in error, videos play their full file).
Conflicts: DECISIONS and TESTING only (both sides kept). The reviewer checked where S2c meets those fixes: `IB_SID`
is still the only sid check (S2c parses no sids); a heart's "Sign in again" goes through the same sheet, so
`failureLine` covers it; the e2e mock's `startsWith("member-sid-")` still matches a comma sid; nothing in S2c reads a
video's URL for its bytes. **No findings.** Checks on the merge: typecheck, lint, 1016 unit, e2e 469 passed + the 7
environment-only failures, first load 199.2 KB (e621 only) / 254.2 KB (Inkbunny on, signed in).

## One heart per post (4a72cbd; fresh reviewer)

No bugs: every heart caller (card, menu, player, viewer, F key, goo) now keys an Inkbunny post's heart by its
submission; the new tests fail under the old twin swap. Six leftovers, all fixed: stale comments in favs-heart-gates,
globals.css, types.ts, bridge.ts, queue.ts and submission.ts; a dead `.fav-pill-out[aria-pressed]` selector; a weak
test in favs-bridged (covered with an e621 session by favs-heart-gates) dropped; DECISIONS' two-pill notes marked
superseded. Checks: 1012 unit; Inkbunny, viewer and player e2e 196 passed + the 2 environment-only viewer failures.


## S2 UX and design round 1

Two fresh reviewers (UX, design) read 100 screenshots at 375 and 1280 (`e2e/ib-shots.spec.ts`, the "S2" tests: Sources, the sign-in sheet and its failures, the inbox, the heart, watched artists,
Favorites, the blocked wells) against UX.md and DESIGN.md; session folders `shots-s2-r1` (before) and `shots-s2-r2` (after). 29 findings in all (UX 15, design 14); the table groups the ones both made.
10 important (of 14 important findings counting both reviewers), 16 nits in the table. Numbers are mine; U = the UX reviewer's, D = the design reviewer's.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (U1, D1): 375 Sources, the sign-out question squeezed to "Sig..." / "Your ..." by the two buttons beside it | fixed: the row wraps while asking (`data-asking`), the words keep the row and the buttons sit under them; e2e (text not cut, buttons below, inside 375) |
| 2 | **important** (U2): the empty inbox's "Find more artists" opens Search on whichever site it was last left on | fixed: it sets Search to Inkbunny first (`EmptyInbox`); e2e with Search saved on e621 |
| 3 | **important** (U3): "Or sign in to Inkbunny" sits above e621's landing card, so "Or" has nothing before it | declined: the words and the place are UX §16 row 2 ("e621's landing, plus a row 'Or sign in to Inkbunny'"); the landing and Popular are one component, a row between them would be a new slot. **For the owner**: drop "Or", or move the row under the landing's card |
| 4 | **important** (U4): an Inkbunny-only Following says Inkbunny only by colour and card footnotes; "Sign in" in the e621 row does not name e621 | declined: the row's own sentence names e621 ("Sign in with e621 to add e621 posts") and the sheet it opens is e621-titled; the title is "Following" on both sites (UX §7's wireframe) |
| 5 | **important** (U5): the caught-up footnote is "Older unread posts from Inkbunny are below." until marked, where UX §7 gives "Inkbunny still shows them as unread" | declined: both lines are in the build in the order the user meets them (the older-posts note is the one-time footnote of a first run, replaced by the other as soon as the marker moves); showing both would put two lines in a divider that is one line high |
| 6 | **important** (D5): the compact Sign in on a guest-blocked well is 36 tall, with no hit area to 44 | fixed: every compact tonal and gold button reaches 44 with a `::before` (as `.follow-pill` does); e2e on the well's Sign in. (Its grey tonal vs the green gold on the guests-hidden panel stays: a post's well is quiet, a panel's action is the main one, DESIGN's rule) |
| 7 | **important** (D4, U7): 375 Sources "Sign in to Inkbunny" row's line cut mid-word ("For your inbox, favorites an...") | fixed: "Inbox, favorites and hearts"; e2e (not cut) |
| 8 | **important** (D6): the Sign in to Inkbunny row on e621's Following wraps "Not now" alone onto a second line and starts 16 right of the title | fixed: the words give way (`flex: 1 1 0`), so both buttons stay on one line, and `.ib-nag` / `.ib-note` sit on the title's own edge (padding 0); e2e (one line). The row stays between the title and the count: the count belongs to the feed, a row inside it would be a second slot |
| 9 | **important** (D3): the "N new posts" pill at scroll top sits over the first post's title when a sheet is open | declined: it is `.top-pill-row`, e621's own sticky row in the flow, the same at scroll top on both sites (inherited, not Inkbunny's) |
| 10 | **important** (D2): a white smear on the tab bar after a heart tap (375-90..92) | declined for now: not a DOM leak (`.drip` is the pill's, absolutely placed); it is the tab bar's goo caught mid-flight by the shot's `animations: "disabled"`; follow-up for the owner's eye on a real device |
| 11 | nit (U6): "This can't be undone." on Mark all as seen (the inbox marker is this device's only) | fixed: on the inbox the sheet says "Inkbunny's own inbox isn't changed."; e621's keeps its words; e2e |
| 12 | nit (U9): Reading only row "Hearts open Inkbunny until you do" has no referent | fixed: "Until then, hearts open Inkbunny" (UX §1 already allowed wording); e2e |
| 13 | nit (U10, D9): the sign-in sheet's setup line reads as a second heading, not a link | fixed: Inkbunny's sheet underlines it (`[data-site=ib] .signin-link`); e2e |
| 14 | nit (D7): a disabled Sign in is Panel on a Panel sheet and disappears | fixed: `.signin-go:disabled` takes the Well; e2e (differs from the sheet) |
| 15 | nit (D8): the Remember switch is blue on Inkbunny's sheet (the score colour is Inkbunny's blue) | fixed: `[data-site=ib] .switch:checked` is the green |
| 16 | nit (D10): `.ib-nag` / `.ib-note` 16 inside the title's edge | fixed with 8 |
| 17 | nit (U12): the shot named "watch on Inkbunny" showed a not-found; "Reading only pill" shot showed a feed | fixed in the shot spec (Otter_Inks is a known user; 91/92 settle longer). The pill itself is in 92; the three-page row at 375 remains unshot |
| 18 | nit (U11): the password empties on a wrong password but not on the other failures | declined: e621's sheet clears it on a wrong password too; it is the one failure where the password is known wrong |
| 19 | nit (U13): the heart above the refused toast is still filled | declined: that is the other post (the first heart of the shot); the refused one is below the fold |
| 20 | nit (U8): Sources off-but-signed-in row says "Signed in", not "Signed in as someone" | declined: the name is the row's title, the footnote under it is UX §1's |
| 21 | nit (U14): the 1280 sidebar footer reads "Not signed in" on Inkbunny screens | declined (S1 round 1 D3): it is the e621 account, and Inkbunny's is in Sources; naming it "e621" is the owner's call. **For the owner** |
| 22 | nit (U15): no shot of Hide favorited's empty state | declined: the state is the shared "No posts match" panel, tested in ib-heart |
| 23 | nit (D11): the resting state is a bordered panel and the empty states are bare | declined: DESIGN: an error sits in a panel, an empty state is bare |
| 24 | nit (D12): long toasts are full width and left-aligned | declined: e621's toast, the same |
| 25 | nit (D13): the Play FAB covers a toast's left end | declined: e621's, the same |
| 26 | nit (D14): watched-artist rows have no chevron, only an "Inkbunny" footnote | declined: the footnote is UX §7's mark, and e621's follow rows have none either |

Round 1 results: see STATE.

## S3b review round 1 (2026-11-30)

One fresh general reviewer on `6e4cce8..92da9de` (brief: the diff, PLAN P10, UX §16–§17, OBLIGATIONS; prove or break each obligation). Hard rules held (no Inkbunny id reaches e621; off or signed out unchanged; lazy-chunk rule; lanes; stored profile e621-only). 8 findings, 1 material:

| # | Finding | Outcome |
|---|---|---|
| 1 | **Material**: without Remember, every `setSeeds` change started a full e621 favorites re-read (`loaded` was null with no Remember) | Fixed: a sync with nothing kept starts from this visit's own last profile (`own`); test `rec-seeds.test.ts` (321 favorites: 3 requests, not 4) |
| 2 | `favKey` and `signatureOf` can't tell two seed sets of one size apart (a stale fit or saved ranking treated as current) | Fixed: `seedKey(ib)` folded into both only when seeds exist; the e621-only key is unchanged (test pins `me:2:3`) |
| 3 | A last page answered after the e621 account changed could be kept as "no matches" | Fixed: `readSeeds` throws an abort after `match` when the signal is aborted |
| 4 | A sign-in as the same member bumps Inkbunny's epoch and silently kills a read in flight | Fixed: one more read after an abort that isn't ours (test) |
| 5 | Kept seeds of member A stay on the device after a direct switch to member B | Fixed: the key is deleted whenever the member changes, not only on sign-out (test) |
| 6 | Counts elsewhere (the Tune picture's "N read", loading steps, artists) and the picture's newest-favorites thumbnails include seeds when e621 favorites are few | Declined, recorded in DECISIONS "S3b": seeds are part of what the profile holds; the thumbnails are e621 posts the member did favor on Inkbunny |
| 7 | 500 seeds enter the shared 1,500-entry bridge memo and can evict a third of what feeds had | Declined: the memo is per visit and a lookup costs one cheap request; a feed re-asks only what it lost |
| 8 | `keptSeeds` checked only that `tags` was an object | Fixed: lists of strings only, at most 2,000 seeds (tests) |

After the fixes: unit 1079, `tsc` and `eslint` clean.

## S3b review round 2 (2026-11-30)

A second fresh reviewer on `6e4cce8..43ba0e6`, not shown round 1. 6 findings, 1 material; the hard rules held again.

| # | Finding | Outcome |
|---|---|---|
| 1 | **Material**: round 1's fix #1 did nothing for real users: with IndexedDB available and no Remember, `covers(storedFeats, …)` is false (no stored features), so `start` is null and the favorites were still read again; its test mocked IndexedDB away, so it passed vacuously | Fixed: without Remember the visit's own features are kept in memory too (`ownFeats`); the test now runs with IndexedDB on and was mutation-checked (removing `ownFeats` fails it) |
| 2 | No integration test that seeds' features reach the learned fit (every `rec` test had IndexedDB off) | Fixed: a Map-backed IndexedDB; a test that the kept features hold the seeds' (id, tags, rating) and the stored fit's key is the seeded profile's |
| 3 | A read that found nothing to search (a name that is no name, no user id) or no search id for a longer list was kept for a day as "no favorites" | Fixed: both are `complete: false` (used, not kept) |
| 4 | `setSeeds` compares ids only: same ids with edited e621 tags are dropped for the tab | Declined: tags change rarely; the cache on disk updates and the next visit has them |
| 5 | The cache write read `remember` from a snapshot taken before the awaits | Fixed: read when written |
| 6 | `useIbSeedsWait` has only a source-scan unit test (its behaviour rests on e2e); `done` never resets | Declined: the e2e covers the off/signed-out/kept paths; a second wait being skipped is harmless |

After the fixes: unit 1080, `tsc` and `eslint` clean.

## S3b review round 3 (2026-11-30)

A third fresh reviewer on `6e4cce8..de3e301`, told to hunt real bugs and vacuous tests. **No material findings.** 6 minors: #1 fixed (`lookupMatches` marks every asked post `failed` when the e621 account changed during the lookup, so a page is never kept as complete then); #2 (`setSeeds` compares ids only) declined as in round 2; #3 (`keptSeeds` accepts any category key from the device's own cache; only a tampered cache) declined; #4 (`again` relies on the cancelled guard) is correct today, noted; #5 (a second and third sync when seeds arrive late) is by design and recorded in DECISIONS; #6 as round 2. Round 3 is clean: three rounds, the last without a material finding.

Final tree (`s3b-foryou`): unit 1080; `tsc` and `eslint` clean; full e2e (port 3681) 486 passed, 23 skipped, 0 failed (the environment-only failures did not occur on this machine); budget on a production build with `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test` (port 3682, stopped): first load **199.0 KB** e621-only (199.2 before; 1.0 KB room), 416.5 KB with idle prefetch, 255.7 KB with Inkbunny on and signed in.

## S3b merge review (`9dadbce`, 2026-11-30)

S3b (`s3b-foryou` at `e41d3da`) merged onto `10c5f66` (one heart, the S2 UX round 1). DECISIONS and REVIEWS conflicted (both appended); both sides kept. A fresh reviewer read the merge for integration faults (the one-heart `favs.ts` against S3b's seeds, the Favorites chip, the lazy-chunk rule): **no findings**. Unit 1080; `tsc` and `eslint` clean; full e2e (port 3633) **494 passed, 0 failed**; budget (port 3634, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`): first load 199.0 KB e621-only, 255.7 KB Inkbunny on and signed in.


## S2 UX and design round 2

Two fresh reviewers (UX, design) read 104 screenshots at 375 and 1280 (`e2e/ib-shots.spec.ts` "S2", now with the three-page card's Reading only pill and Hide favorited's empty state) against UX.md and DESIGN.md; session folders `shots-s2-r3` (before) and `shots-s2-r4` (after). Round 1's declined items were given as settled. 14 findings (UX 6, design 8), 11 rows below; 3 important (one found by both). Numbers are mine; U = UX, D = design.
The owner also answered the two copy questions left by round 1 (rows 12, 13).

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (U1, D1): 375-93/95 Reading only on a multi-page post: the copy-link chip, "3 pages" and "120 Open on Inkbunny ↗" need ~381 px in a 343 row; the link chip is pushed off the card | fixed: under 480 px the pill reads "120 · Open ↗" (the aria-label keeps the words); e2e (every footer child inside the card, no overflow) |
| 2 | **important** (D2): 375 sign-in sheet's Show button is 32 tall with no hit area to 44 | fixed: `.signin-paste::before` reaches 44 (e621's Paste shares it); e2e |
| 3 | nit (U2): the count runs into the words ("120 Open on Inkbunny") | fixed: a muted middot between them, at every width |
| 4 | nit (U3): 375-77 "You don't watch anyone" with the subtitle "All caught up" | fixed: no subtitle while the watch list is known empty; e2e |
| 5 | nit (U4, D4): Search on Inkbunny, "Popular this week" indented 16 | fixed: `[data-testid="ib-popular"] > .list-label` has no left padding; e2e |
| 6 | nit (D5): the slow-sign-in hint touches the button and is indented 14 | fixed: 8 under the button, centred (CSS only; no test) |
| 7 | nit (U5): Reading only's account row says only "Reading only"; the cause is gone with the toast | declined: UX §1's words; the cause isn't stored (nothing keeps it past the toast) |
| 8 | nit (U6, D3): the Inkbunny nag row sits above the subtitle on e621's Following, e621's below the chips on the inbox | declined: round 1 #8 (the row stays between title and count); the Inkbunny inbox's e621 row sits in the feed on purpose (UX §16) |
| 9 | nit (D6): Cancel and Sign out are the same tonal button | declined: signing out only ends this app's session and asks first; e621's is the same |
| 10 | nit (D7): the Remember row shows a darker band after the tap | declined: pressed/focus state under `animations: "disabled"`; not reproduced as a stuck state |
| 11 | nit (D8): toast height differs with the Play FAB | declined: e621's behaviour (round 1 #24, #25) |
| 12 | owner (2026-11-30): "Or sign in to Inkbunny" | done: moved under e621's landing card, above Popular, words kept; UX §16 row 2; e2e (order) |
| 13 | owner (2026-11-30): the 1280 sidebar footer | done: "e621: Not signed in" only while Inkbunny is on; unchanged with it off; e2e both |

Round 2 results: not clean (2 important, both fixed); a round 3 needs to find nothing important. See STATE. Unit 1012; typecheck and lint clean; full e2e (3691) 488 passed + the known flakes (following:283, ib-following:243/333 passed alone); first load 198.9 KB e621-only, 254.1 KB with Inkbunny on and signed in.

## S2 UX round 2 merge (`e0254b4`, 2026-11-30)

`s2-ux-r2` (`2335a0d`) merged onto the S3b merge (`fdafa2e`); DECISIONS and REVIEWS conflicted (both appended), both sides kept; no code conflicts. `tsc`, `eslint`, unit clean; full e2e (port 3633) 498 passed, 1 failed: ib-following:333 (a known flake; 3 of 3 passed alone). Budget on a fresh production build (port 3634): first load 199.0 KB e621-only, 255.7 KB Inkbunny on and signed in.


## S2 UX and design round 3

Two fresh reviewers (UX, design) read 104 screenshots at 375 and 1280 (`e2e/ib-shots.spec.ts` "S2"; session folder `shots-s2-r5`), given only the settled list (every item declined in rounds 1 and 2, and the owner's two answers). 20 findings (UX 11, design 8, one found by both); 1 important, found by both. U = UX, D = design.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (U1, D1): the 1280 sidebar footer "e621: Not signed in" is cut to "e621: Not signe..." (nowrap and ellipsis) | fixed: that one string wraps (`[data-wrap]`); e2e (not cut, at most two lines). Round 4 found the plain wrap left "in" alone, so `text-wrap: balance` was added |
| 2 | nit (U2): the sign-in sheet's "off" failure empties the password and offers no Try again | declined: not a credentials error, but the sheet is e621's pattern; the failure is rare |
| 3 | nit (U3): the empty inbox's "Find more artists" is not labelled by site | declined: round 1 #2 makes it open Inkbunny's Search |
| 4 | nit (U4): Reading only pill says "Open ↗" at 375 | declined: round 2 #1 (the aria-label has the words; no room at 375) |
| 5 | nit (U5): text-link rows look under 44 tall | declined: the hit area reaches 44 with `::before` (round 1 #6) |
| 6 | nit (U6): "Or sign in to Inkbunny" small and muted | declined: owner placed it (round 2 #12); it uses the muted token |
| 7 | nit (U7): an artist with no posts keeps the chips | declined: the chips are the screen's frame; hiding them would shift the layout when posts load |
| 8 | nit (U8): Hide favorited's empty subtitle "All caught up" | declined: settled (round 1 #22) |
| 9 | nit (U9, U10): the tab lit on direct-URL shots; the post-member bottom row under the tab bar | declined: shot flow only; the page pads for the tab bar |
| 10 | nit (U11): Inkbunny-only Following has only colour and footnotes to say which site | declined: round 1 #4 |
| 11 | nit (D2): Sources' For You footnote leaves "You." alone at 375 | fixed: `text-wrap: balance` |
| 12 | nit (D3): the "Sign in with e621" row sits loose | declined: its 44 px buttons are the hit area; trimming would shrink them |
| 13 | nit (D4): Popular's label and the Week chip repeat | declined: e621's Popular does the same |
| 14 | nit (D5, D6): the robot toast's tone and its small action pill; a lighter Inkbunny row after the tap | declined: e621's toast; pressed state under `animations: "disabled"` (round 2 #10) |
| 15 | nit (D7): the 1280 gate well is tall | declined: the post panel's height is e621's |
| 16 | nit (D8): the watched list uses e621's chrome | declined: chrome follows the tab (no action asked) |

Round 3 results: not clean (1 important, fixed). A round 4 follows.

## S2 UX and design round 4

Two new fresh reviewers on `shots-s2-r6` with the settled list grown by round 3's declines. UX: **no important** (9 nits). Design: 3 marked important, 6 findings.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (D1): round 3's fix wrapped "e621: Not signed in" leaving "in" alone and pushed "Sign in" to a third line | fixed: `text-wrap: balance` ("e621: Not / signed in"); e2e (two lines at most, balanced) |
| 2 | **important** (D2): the robot-check and Reading only toasts are 4 to 5 lines at 375 | declined: the words are UX.md's and the toast is e621's component; a toast action pill is e621's too |
| 3 | **important** (D3): no danger ring on the password field after a wrong password | declined: e621's sign-in sheet (the shared sheet) shows the message under the field without a ring; the message is the cue. Recorded for the owner |
| 4 | nit (D4, D5, D6): the setup link's arrow floats; "Sign in" not "Try again" after an error code; the toast pill's hit area | declined: shared with e621's sheet / the pill's hit area is e621's |
| 5 | nit (U1, U8): Inkbunny-only Following and Artists do not say Inkbunny in the title | declined: round 1 #4 |
| 6 | nit (U2): Hide favorited does not say which site's favorites | declined: Inkbunny's screen hides Inkbunny's favorites (the heart is Inkbunny's, S2) |
| 7 | nit (U3, U4, U6, U7, U9) | declined: toasts and gated wells are inherited; the For You footnote is now balanced (round 3 #11) |

Round 4 was the last round allowed. Left: D2 and D3 (marked important by the design reviewer, declined as inherited from e621's toast and sign-in sheet; for the owner's eye). The UX reviewer found nothing important in rounds 3 (after the sidebar fix) or 4.

Results (rounds 3 and 4): unit 1080; tsc and eslint clean; full e2e (3691) 499 passed, 89 skipped, 1 failed (following:283, a known flake; passes alone); first load 199.0 KB e621-only, 255.7 KB Inkbunny on and signed in, 416.6 KB with idle prefetch.

## S4a review round 1 (2026-11-30, e7416da)

Two fresh reviewers in parallel: the `code-review` skill at `high`, and a general agent briefed to prove or break each obligation (ENGINEERING, P8/P9, OBLIGATIONS). Budget at the build: 199.1 KB e621-only, 258.3 KB Inkbunny on and signed in.

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** (both): `BothRow`'s busy timer restarts on every render (a new `retry` closure each time), so the 30 s auto-retry never fires; it also read `window.scrollY` on a hidden screen | fixed: a stable ref, an interval, gated on the screen being visible, position from `nav/scroll`'s `scrollY()` |
| 2 | **material** (both): one site failed and the other has no posts: `exhausted` with 0 posts reads "No favorites yet" under the row | fixed: `error` is now "a failed side with nothing from the other, which is done too"; while the other is still loading it is not an error; test |
| 3 | **material**: a child whose `ensure` throws rejects the whole fill | fixed: it becomes a dead child (`bug`), the other's posts go on; test |
| 4 | **material**: a twin whose e621 side isn't loaded yet shows twice (P9's "wherever it lands" is not literally true) | declined as a bug, recorded as the known limit (DECISIONS "S4 split": a later e621 page); O9.1's wording is "within what is loaded" |
| 5 | nit: the buffer-twin map cached by list identity and length could go stale after an in-place removal | fixed: read afresh at each Inkbunny take (no cache) |
| 6 | nit: a buffered e621 twin that is later hidden takes both copies | declined: inherent to the buffer rule (same as an emitted one hidden by a new blacklist line); recorded |
| 7 | nit: `twinOf`/`dropped` have no UI reader | S4b builds "Also on Inkbunny" and the heart on them |
| 8 | nit: Favorites offered Both to a share-link e621 session | fixed: `!s.link`, as Sources and Following |
| 9 | nit: a Both feed survives an e621 key change | fixed: `dropWhere("both:")` with `dropKept` on an e621 account change |
| 10 | nit: Following shows the Both chip on e621's feed until S4b | accepted as the interim (S4b is next) |
| 11 | nit: `NO_KEY` ("") for a post with no time sorts last and can block its lane | accepted: malformed data only |
| 12 | note: the bridge's e621 lookups run per Inkbunny page in Both | accepted: the lane bounds them; they feed the blacklist and hearts |

Unit 1105; typecheck and lint clean. Round 2 below.

## S4a review round 2 (2026-11-30, bf12b00)

Two fresh reviewers again (the `code-review` skill at `high`; a general agent proving or breaking the obligations). Both read the S4b scaffolding that rode in bf12b00 too.

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** (both): the 1.5 s patience marked Inkbunny late even when nothing else could fill the feed (e621 empty, exhausted or failed), leaving an empty "exhausted" feed | fixed: a child is late only when posts are shown or another child holds a head (`othersCanFill`); else the feed waits; test |
| 2 | **material** (S4b path): `MergedQueue`'s constructor threw when a child announced itself while the children were being made (a seeded e621 head calls `onChange`) | fixed: lanes start empty, the callback is a no-op until they exist; test |
| 3 | **material** (S4b path): `bothFollowingKey` left out the e621 query's order/date/score filters | fixed: the e621 feed key (the query) is in it |
| 4 | **material**: a cross-post whose e621 copy is not loaded yet shows twice | declined again: the recorded limit (DECISIONS "S4 split") |
| 5 | **material**: a dropped Inkbunny twin is lost when the e621 copy that justified it later leaves (a media failure, a new rule); its MD5 stayed in `shown` | partly fixed: `shown` is rebuilt from the e621 posts still in the feed whenever one leaves, so later copies are not dropped for it; the already-dropped one stays dropped (principle 2: nothing slots in) and is recorded as a limit |
| 6 | nit: read-ahead `ensure` unguarded; `within` leaked its timer when the child rejected | fixed (`finally`, a caught promise) |
| 7 | nit: a dropped twin's heart state on its e621 survivor went stale | fixed: `twinsOf` keeps the Inkbunny post's id; the survivor's `both` is read from the Inkbunny child's latest post at every sync; test |
| 8 | nit: `seenWith` rescans the e621 buffer per Inkbunny post | accepted: at most a few hundred posts per take, off the render path |
| 9 | nit: row words differ from UX §12's Both column ("Inkbunny asked us to slow down · Retry", the cap's words) | accepted: the same words the Inkbunny feeds use (§12's table); UX §10 names no other |
| 10 | nit: a stale queue's late `retry()` could drop a fresh feed under the same key | not reachable (the screen passes the current queue) |
| 11 | nit: Following showed the Both chip over e621's feed | fixed by S4b |

Unit 1119 after the S4b work below.

## S4b review round 1 (2026-12-01, f8be160)

Two fresh reviewers (the `code-review` skill at `high`; a general agent proving or breaking the obligations over the whole S4 diff). Budget at f8be160: 199.3 KB e621-only; 262.2 KB Inkbunny on and signed in (ceiling moved 260 to 265, QUESTIONS Q10).

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** (both): Inkbunny the only live child and slower than 1.5 s: the fill gave up, leaving an idle empty feed | fixed: past its patience with nothing else to show, the fill waits for it; test |
| 2 | **material** (both): Retry after e621's marker failed rebuilt the same failed side forever (thresholds and failure frozen) | fixed: Retry re-reads e621's marker and remounts the feed with fresh thresholds; e2e (marker down, then up, Retry) |
| 3 | **material** (both): the sign-in retry of a heart did a fresh `toggle`, un-favoriting e621 and never favoriting Inkbunny | fixed: the retry repeats that site's own half (`side(…, want, …)`); test |
| 4 | **material**: Inkbunny's marker could move for posts never shown (a late child counted as live) | fixed: a late child is not markable; |
| 5 | **material**: the mark's toast could say "nothing was marked" after one marker moved, twice | fixed: Inkbunny's newer-check runs first, then e621's; one toast; nothing moves if either side has newer posts |
| 6 | nit: a late child that came in empty offered a pill for nothing | fixed: not listed |
| 7 | nit: a multi-page post's `both` (e621 matches per page, a heart is per submission) | fixed: only single-page posts carry `both`; test |
| 8 | nit: patience spent on the first fill iteration only | accepted: only when e621 has no saved head and is slower than 1.5 s itself |
| 9 | nit: the saved head is read once per mount (TTL not re-checked on a later rebuild) | accepted: a rebuild repaints from a head that was fresh at mount; the pill still counts newer |
| 10 | nit: a cross-post new on both sites counts twice in the pill; count inflated after switching chips with one side marked; `seenWith` rescans; seeded-head twins | accepted (cosmetic or bounded) |

Unit 1124; e2e ib-both 11/11. Round 2 next.

## S4b review round 2 (2026-12-01, fc90e89)

Two fresh reviewers again (`code-review` at `high` on the round-1 diff; a general agent over the whole S4 diff).

| # | Finding | Outcome |
|---|---|---|
| 1 | **material** (both): Retry did nothing when e621's marker was slow and then arrived (the failure is frozen), and with a hung request it blanked the feed | fixed: Retry remounts the feed (a counter in its key) so it reads what is known now; the e621 marker is re-requested only when it errored; the feed stays mounted while the request is still hanging |
| 2 | **material**: with no e621 follows the e621 child might ask for the unfiltered `search:subscriptions` | fixed: no follows means an empty, finished e621 side (`emptyQueue`), never a request; in the key; test |
| 3 | nit: Retry restarted e621's marker for an Inkbunny failure | fixed: only an e621 failure takes that path |
| 4 | nit: a late child that came in empty with the cap made the cap invisible; `live()` kept it live so `seen` never cleared | fixed: `failures` lists the cap for a late child; a side that came in empty is not live |
| 5 | nit: Inkbunny's newer-check failing skipped e621's mark | fixed: its failure leaves only Inkbunny's marker alone |
| 6 | nit: "Not favorited on Inkbunny" shown when un-favoriting a post Inkbunny never held | fixed: the other site already at the wanted state is skipped before any message |
| 7 | nit: a sign-in toast's heart (up to 60 s later) re-applies a stale intent | accepted: the existing S2c rule (a minute, one sign-in), unchanged by Both |
| 8 | nit: marking: e621's own failure toast plus our "on this device" toast; an abort rejecting the Inkbunny check; the near-duplicate long conditions in `fill`; a stale comment in Following | accepted (two toasts name different things), the abort is caught, the comment fixed |

Unit 1124. A round 3 on the fixes follows.

## S4b review round 3 (2026-12-01, 67c356e)

| # | Finding | Outcome |
|---|---|---|
| 1 | **material**: a side with nothing New (e621 at its marker, or an inbox older than T) is never "marked", so the counts, badge and Mark all stayed up after the other side was marked | fixed: a live side with nothing newer to move counts as seen; e2e |
| 2 | minor (both): Retry with e621's marker failed and Inkbunny failing too only re-read the marker | fixed: both paths run |
| 3 | minor: a cancel during the first paint disabled the 1.5 s patience | fixed: `first` is restored while nothing is shown |
| 4 | minor: Inkbunny's newer-check failing set no back-off | fixed: `failedAt` |
| 5 | nits: `live()` also skips a side that came in empty for another reason (a filter hiding the first page); `e6Follows` frozen per mount; a buffered e621 twin removed before being shown | accepted (bounded; recorded) |

Round 4 (the last allowed) checks these.

## S4b review round 4 (2026-12-01, 2b5ea0d): clean

One fresh reviewer on the round-3 fixes: no material findings (three accepted-class nits). Final tree: unit 1124; typecheck and lint clean; full e2e (3701) 504 passed + the 7 known environment-only failures (comics:143, comics:264, desktop:130, screens-v6 Dropdowns and Top bar, viewer:185, viewer:212); first load 199.3 KB e621-only, 262.5 KB Inkbunny on and signed in (ceiling 265). S4a's rounds: 1 (4 material, fixed), 2 (material, fixed), and its code was re-read in S4b rounds 1 to 4 (clean at round 4).

## S4 merge review (`f6c5085`, 2026-12-01)

S4 (`s4-both` at `613402d`) onto `77871d5`. S4a's round-2 fixes had no round of their own, so the whole slice (`e0254b4..613402d`) got one more round: the `code-review` skill at `high` and a fresh obligations reviewer, neither shown earlier findings. 1 important, 10 minor; fixed in `6fea3e7`.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important**: the "You don't follow anyone on e621 yet · Find artists" row in Both could never show (gated on `live("e6")`, but no follows makes e621 an empty, exhausted child) | fixed: gated on `!e6Follows && e6Failed === null`; e2e |
| 2 | the mark-all sheet always said "on e621 and on this device", also when only one side is live | fixed: the words follow the live sides; e2e (e621 follows no one: "on this device") |
| 3 | Retry when e621's marker was only slow rebuilt the same Inkbunny-only feed | fixed: Retry clears `late`, so the feed waits for the marker again (its 10 s start over) |
| 4 | a child whose `ensure` throws after `cancel`/`dispose` was marked a failed side ("posts are missing") | fixed: the catch ignores a stale run; unit test, mutation-checked |
| 5 | Favorites excluded share-link sessions from e621 (`!s.link`) while the theme didn't: a link user lost e621's default with Inkbunny signed in | fixed: `sourcesMode({ link })`: a share link's e621 is never half of Both (mode 5: e621 by default, Inkbunny a choice), in Favorites and the theme alike; unit |
| 6 | the Inkbunny-on ceiling was raised 260 → 265 with the growth, so it guarded nothing | fixed: 263, just above the 262.5 measured; Q10 stays the owner's |
| 7 | a dropped twin whose buffered e621 copy is then removed (a new rule, a media failure) is gone from Both | declined: the recorded limit (DECISIONS "S4a"); rare, and the post is still on Inkbunny's chip |
| 8 | read-ahead fetches a page per fill for a lane near its end even when the reader is far away | declined: one page, through the lane; no lane breach |
| 9 | the sign-in retry closure captures `want` | declined: not a regression (S2c's rule) |
| 10 | `fresh` and thresholds are frozen at mount | declined: by design (a marker must not swap the feed under the reader) |
| 11 | obligations O8.2 (marking with a failed side), O9.2/O9.3 (`twins.ts`) unread by the reviewer | noted: covered by `ib-both.spec.ts` and `ib-merge.test.ts` |

After the fixes: unit 1126; `tsc`, `eslint` clean. Full e2e (port 3633) ran under a machine load of 46–58 (system daemons), 51 min: 489 passed; besides the 7 environment-only failures, 16 timed out; those 16 plus all of `ib-both.spec.ts` rerun with 2 workers: 60 of 60 passed. Budget (fresh production build, port 3634): first load **199.3 KB** e621-only, 417.0 KB with idle prefetch, **262.5 KB** Inkbunny on and signed in (ceiling 263).

## S4 UX and design round 1

Two fresh reviewers (UX: general agent; design: `impeccable-finish-reviewer`) read 50 screenshots at 375 and 1280 (`e2e/ib-shots.spec.ts`, the "S4" tests: Both's chip on Favorites and Following, Favorites on Both with a cross-post survivor, Following on Both with New of both sites, the divider, "Loading Inkbunny…" and the pill, each failed-side row, the e621-follows-no-one row, the mark-all sheet and toast, the one heart (lit, and both partial-success lines), Sources, a post opened from Both); folders `shots-s4-r1` (before) and `shots-s4-r2` (after). UX 7 important, design 6 important. Numbers are mine; the table groups what both said.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (both): "Also on Inkbunny / Also on e621" ran on after the number with no space, and at 375 the ellipsis ate the age | fixed: in a card the words sit in the footnote's lead after the age (`AlsoWords`, `PostIdWords also={false}`); the viewer and post page keep their order; e2e (words in the lead, the number whole at 700) |
| 2 | **important** (design): the mark-all toast ("Marked as seen on e621 and on this de…") and "Not favorited on Inkbunny: sign in agai…" cut at 375 against DESIGN's two-line toast | fixed: the message, then a Link Blue footnote ("On e621 and on this device"; "Sign in again to favorite there"); e2e on both |
| 3 | **important** (design): the divider's older-posts note named Inkbunny above an e621 post | fixed: Both's note is "Older unread posts are below." (round 3 made it "Older posts are below."); e2e |
| 4 | **important** (both): the shot for "e621 refused" showed the 0.5 s auto-mark toast, not the refusal | shot bug: now forces e621's POST to fail and waits for "Favorite failed"; the code was right |
| 5 | **important** (both): "Loading Inkbunny…" not in the shot | shot bug: the capture waited for network idle, past the row; it now takes the frame while the row is up |
| 6 | **important** (design): "Find artists" is gold, 13 px text | declined: the same `.ib-nag-go` as Inkbunny's other nag rows (S2 accepted), 44 tall |
| 7 | **important** (UX): a half-failed heart leaves the heart lit; no Retry on the toast; "e621 only" marker wanted | declined: decided (DECISIONS "How a partial success shows"): each site says what it did, the favorite that went through stands |
| 8 | **important** (UX): no shot of "Inkbunny signed you out" on Following, no both-failed shot | shot added (213); both-failed is the stock error panel (O8.2), unchanged |
| 9 | **important** (UX): failure-row wording is vague | declined: UX §10's words; the cause wording stays with the Inkbunny-only panels |
| 10 | nit (design): failure rows sit 16 inside the cards' edge; Retry on Inkbunny's failure is grey | fixed: the row is on the cards' edge; no site theme on the row (`data-failed`); e2e |
| 11 | nit (both): posts keep gold New dots after Mark all | declined: UX §7 (they clear on refresh) |
| 12 | nit (UX): Sources wording; hard wrap | declined (wording stands; the heart's both-sites reach added in round 2) |
| 13 | nit (UX): the shot named "Inkbunny post opened" shows an artist page | declined: a tap on the picture opens the artist; the post page is not reachable from a card in the mock |
| 14 | nit (both): Both has no Sort/Score and no Follow pill | declined: decided in S4a (UX §8: "Newest uploads" is a static chip) |

## S4 UX and design round 2

Fresh reviewers on `shots-s4-r2`: UX 3 important, design 1 important.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (both): on a New card at 375 the ellipsis fell on "Also on Inkbu…" | fixed: the lead no longer shrinks; the number gives way and on a phone (≤ 480) is not drawn on a card that says "Also on …" (no "#" stub); e2e (the words whole; the number back at 700) |
| 2 | **important** (UX): "Not favorited on Inkbunny" has no Sign in action | declined: S4b decided "no tab, no sign-in toast mid-heart"; the line now says what to do |
| 3 | **important** (UX): nothing says a heart in Both favorites on both (public) | fixed: Sources' footnote says "There, a heart on a post found on both sites favorites it on both."; e2e |
| 4 | nit (UX, design): signed-out nag and toast together; status rows' sizes; "Loading Inkbunny…" bare; the heart toast copy; Follow pill in Both | declined: shared row classes, settled S2 placement, e621's own toast wording, S4a decision |

## S4 UX and design round 3

Fresh reviewers on `shots-s4-r3`: UX 3 important, design 1 important.

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (design): "Newest uploads" is drawn as a live capsule (it is a `span aria-disabled`) | fixed: `.chip[aria-disabled="true"]` is muted text with no fill and no press; e2e (no fill, pointer-events none); looked at 375-200 |
| 2 | **important** (UX): the divider says "Older unread posts are below." above an e621 post | fixed: "Older posts are below." in Both; e2e |
| 3 | **important** (UX): shot 230 shows two cards each saying "Also on …" | declined: they are two different posts (an Inkbunny post whose file e621 has under a post that is not followed, and a dropped twin's survivor), as the fixture says; not a bug |
| 4 | **important** (UX): Favorites keeps no trace of Both after Inkbunny signs out | declined: UX §16 (the chip falls back to e621; Sources shows the signed-out account) |
| 5 | nits (UX): partial count; Hide favorited's scope; sheet's single count; 14 px gap above the follows-no-one row; theme flip on an artist page; two sign-in prompts | declined: shared rows, §14, S2 placement; none a defect |

## S4 UX and design round 4

Fresh reviewers on `shots-s4-r4`: **UX 3 important, design 0.** The round is not clean, and 4 is the last allowed; what is left (all for the owner, none a defect against UX.md):

| # | Finding | Outcome |
|---|---|---|
| 1 | **important** (UX): the one heart does not say, on the card, that it favorites two sites (only Sources says so); a one-time "Favorited on e621 and Inkbunny" toast, or a label on the heart, would | left for the owner: a success toast is against UX §9 ("a heart that works shows nothing"); first-load bytes are at the budget. **Owner call** |
| 2 | **important** (UX): shots for both sides failed, both empty, Inkbunny watching no one with e621 posts, a slow e621 | left: each is covered by e2e (ib-both, ib-following) and the stock panels; no shot yet |
| 3 | **important** (UX): the site is told apart in Both only by the footnote's site word (cards share the surface) | left for the owner: UX §10 says the word, the Inkbunny avatar and the theme on Inkbunny pages; a glyph or tint on the word is a design change. **Owner call** |
| 4 | nits (UX): the count ignores a missing side; the failure row scrolls away; the heart count after a half failure; no "Recently favorited" label on Inkbunny's Favorites; mixed tags on a cross-post | declined or left: each is a decided behaviour or a small next-slice item |
| 5 | nits (design): a half-failed heart looks whole; two sign-in prompts; the Inkbunny-led twin shows no e621 score; Retry 32 px in a capture | declined (decided / settled); the hit area is 44 |

**Results:** unit 1126 (86 files); e2e full run under a load average of 100 to 350: 429 passed, 90 failed, then 74 of 90 on a `--workers 2` rerun; the rest pass alone (nav:33, foryou:54, text-spacing, ib-bridge:184) or are known flakes (following:283, ib-following:243), or fail the same without this slice's source changes (ib-both:209, ib-heart:207, ib-screens:153, checked by reverting `src`); the new `ib-round-s4.spec.ts` and `ib-both` pass; first load 199.5 KB (e621-only, limit 200), 262.7 KB (Inkbunny on and signed in, ceiling 263); shots in `scratchpad/shots-s4-r1` to `r4`.

## S4 UX rounds merge (`s4-ux` at `d023bda`, 2026-12-01)

The four S4 UX/design rounds (above) fast-forwarded onto `d64e281`. Round 4 left three UX "important" items that are the owner's calls, not bugs (the one heart gives no on-card cue that it favorites both sites; sites are told apart by the footnote word alone; no shots of rare states such as both sides failed). Checking the merge on a quieter machine found four test problems and one product gap, fixed in `08d48f1` and the commit after it:

| # | Finding | Outcome |
|---|---|---|
| 1 | ib-both "Following on Both" and "marking seen" raced: Inkbunny's inbox (more than one request on its 1 req/s lane) sits at the 1.5 s first paint, so it often came late (behind the pill) and e621 was marked seen alone | fixed (test): both hold e621's first page back 2.5 s, so the merge waits for Inkbunny ("never an empty feed"); 3 of 3 repeats pass. **For the owner (B6)**: on the real site Inkbunny's posts will often come behind the pill rather than in the first paint |
| 2 | ib-heart "a matched post has one heart" counted any e621 `favorites.json` request; since S3b, the Inkbunny chunk starts `getIbSeeds()` → `getRec()`, whose profile sync GETs the member's e621 favorites | fixed (test): counts POST/DELETE only. The background sync is a follow-up (STATE) |
| 3 | **product gap** (pre-existing since S2b): a signed-in e621 user who follows no one gets e621's first run, which dropped the "Sign in to Inkbunny" row (UX §16 row 5); the row flashed while follows loaded, then went | fixed: `FirstRun`'s head carries the row in mode 5; ib-following:243 waits for the first run and is mutation-checked (fails on the old Following) |
| 4 | ib-following "signed in to both" still asserted S2b's e621 default with no Inkbunny search; S4 made Both the default | fixed (test): Both checked first, then e621 and Inkbunny picked and kept |

Full e2e ran under a load of 30–65 (system daemons), 18 min: 493 passed; the failures rerun with 2 workers, then 1: all pass but the known flake following:283 and the four above (fixed). Unit 1126; `tsc`, `eslint` clean. Budget (fresh production build): first load **199.5 KB** e621-only, 417.2 KB with idle prefetch, **262.7 KB** Inkbunny on and signed in (ceiling 263).

## Merge of main (2026-12-01)

`origin/main` at `9566172` (nine e621 changes: #62 comic Play steps aside, #63 "Artists you might like", #64 the artist card, #65 Back to top and the toast on Play's line, #66 a mark that sticks and marked posts lose their dots, #68/#69 search indexing, #70 a video in the viewer, #71 marks after 0.5 s) merged into the Inkbunny branch (`91942e4`). Thirteen files conflicted; the docs did not. Decisions are in DECISIONS ("Merge of main, 2026-12-01").

| File | How resolved |
|---|---|
| `src/app/globals.css` | both sides' tail blocks kept (Inkbunny's guest-screen rules, main's crawler-page rules) |
| `src/feed/FeedView.tsx`, `src/lib/feed/layout.ts` | `run` stays a `PostId`; main's `suggest` prop and `{ kind: "suggest" }` row added |
| `src/feed/PostCard.tsx` | Inkbunny's imports plus main's `handVideo` (a tap on a video hands its moment to the viewer; `intent.ts` retyped to `PostId`) |
| `src/player/Player.tsx` | `running` keeps `!capped`; main's paused-video bar and Shift-arrow seek; `key` is `String(current.id)` |
| `src/player/Viewer.tsx` (5 hunks) | main's video viewer and removal of the "video goes to the player" redirect, with Inkbunny's `ibAsk`/`missing`/`ibPost`; hand-off read by `paramId`; the failed video's toast names the site |
| `src/player/save.ts` | Inkbunny's `fullUrl` and Worker path; e621 videos save via `/media` (main); an Inkbunny video's Save still offers Open |
| `src/screens/Features.tsx` | `featuresData.ts` (main) with `postParam`/`PostId` (Inkbunny) |
| `src/screens/Following.tsx`, `src/state/following.ts`, the unit test | main's `seenTo`/sticking/`keepHere` with Inkbunny's `PostId`/site guards in the play effect and `quiet`; `show` handles the `suggest` row |
| `src/screens/feedParts.tsx` | `FeedBody` takes both `siteOut` and `suggest` |
| `src/shell/Shell.tsx` | imports of both sides (`BackToTop`, `SITE_NAME`, the Inkbunny screens and sheet) |

**Beyond the conflicts**: Inkbunny's inbox and Both Following take main's marking rules (per-post marks, newer posts waiting do not stop the mark, marked posts lose their dots, the divider and folds keep the feed's starting thresholds; 0.5 s was shared already); Both's start thresholds move to the marks when a feed starts afresh. `.sugg-tiles`' colour literal went onto `--color-ground`. Three Inkbunny toasts with a word action moved to `act(...)` (main's glyph buttons).

**Review** (a fresh `code-review` at `high` on the resolution, no edits by the reviewer): 3 important, 2 nits.

| # | Finding | Outcome |
|---|---|---|
| 1 | important: the inbox's Mark all as seen stayed disabled after the first mark (`!fs.marked`) | fixed: `canMark={newCount > 0}` |
| 2 | important: on Both after a mark and a refresh, the merge order used the frozen start thresholds while the divider and dots used the marks, so the divider could sit above an unseen post | fixed: one set of start thresholds per feed (`e6T`, `ibT`, in state), moved to the marks by the pill, a refresh and a filter change |
| 3 | important: three Inkbunny toasts passed a word as the action label, which main's 28 round button cannot hold ("Undo" on "Inkbunny turned on"; "Sign in again" twice, one losing its class) | fixed: `act("Undo")`, `act("Sign in again")` (new glyph), `classNames` merged |
| 4 | nit: an Inkbunny video's "Save video" always ends in the Open toast | declined: DECISIONS (Zoom and Save) says a video opens instead; for the owner whether the Worker's `/img/` route should allow whole-file video fetches |
| 5 | nit: UX §7 still said the dots stay all session | fixed: UX.md says the divider stays, marked posts lose their dots, newer posts waiting only bring the pill |

**Results**: `tsc` and `eslint` clean; unit 1133 (86 files; three tests' toast mocks gained `act`, `ib-cold` reads the glyph button's name). E2E full run (3 workers, load 20 to 90): 548 passed, 11 failed, 119 skipped; on a rerun of the 11 with 2 workers, 7 pass, and the rest are: following:315 (fails the same on `origin/main` itself in this environment: the sidebar link is named "Following, 10 new"), ib-screens:153 (failed the same before this merge; REVIEWS S4 round 4), and phase5:371 at 375 and 1280, which asserted that an Inkbunny video does not open the viewer and now asserts that it does, with its bar (fixed, passes). Tests changed for the new rules: ib-following (dots clear after a mark; newer posts waiting are marked, with the toast and the pill, then "1 new"), and three that open ⋯ › Mark all as seen or Refresh on a short list now turn a filter on first, because at 0.5 s at rest the list marked itself before the menu opened.

**Budget** (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`): first load **201.1 KB** e621-only (limit 200; the branch alone was 199.5, **`origin/main` alone is 192.2**), **264.2 KB** with Inkbunny on and signed in (ceiling 263; was 262.7). Both rise by about 1.5 KB, which is what main's own new first-load code (Back to top, the wider toasts, the video hand-off in the card, the viewer's bar wiring in the shell, the features and artist-card changes) adds on top of the branch's Inkbunny share; the merge's own additions are the "Sign in again" glyph and three `act` calls, a few hundred bytes. Not trimmed and the ceilings not raised: for the owner.

## Phase 6 final review (2026-12-01)

Three reviews of the whole branch: code (`high`), security, and integration with the e621 features. The code review's four findings are fixed here; the fifth (Post info's Search on an e621 tag) was fixed in 5bcef60.

### Code review (high)

| # | Finding | Outcome |
|---|---|---|
| 1 | important: an Inkbunny card's held tags ran e621 actions on Inkbunny's Following and Favorites and on Both (Search opened e621 Results, Open on an artist chip an e621 artist page, Blacklist added a bare name instead of `ib:<name>`) | fixed: the two Inkbunny-only screens use `onIbTag`; the Both screens use `onSiteTag` (`src/screens/ib/tags.ts`), which reads the post the tag was held on (the card passes `post.id` through the hold and the overlay's `onAction` as a fourth, optional argument) and calls `onIbTag` for an Inkbunny post and `onFeedTag` for an e621 one. Post info's Inkbunny Search now adds the keyword to Recent searches on Inkbunny, as `openIbResults` does (`getPrefs().addIbHistory` in `sheets.tsx`, no import of an Inkbunny screen) |
| 2 | important: the player stopped preloading when its queue grew in place (the effect depended on `slides`, which for e621 is the queue's own array; origin/main depended on `posts.length`) | fixed: `posts.length` is back in the preload effect's dependencies |
| 3 | nit: an Inkbunny heart made e621's Favorites read again | fixed: `FavState` has `changed` (e621) and `changedIb`; e621 Favorites reads the first, Inkbunny's the second, Both's their sum |
| 4 | nit: For You's seeds wait never started again (`done` stayed true after a sign-out and a sign-in in the same visit) | fixed: `done` resets when the wait stops applying |
| 5 | e621 Post info's Search lost Recent searches and the saved search defaults | fixed in 5bcef60 (it goes through `openResults` again) |

Tests (each fails with its fix undone): `src/screens/ib/__tests__/tags-site.test.ts`, `src/state/__tests__/favs-changed-by-site.test.ts`, `src/lib/__tests__/ib-seeds-wait.test.ts`, and `e2e/ib-review-fixes.spec.ts` (held tag in Inkbunny's Following and Favorites, on Both by card, Post info's Recent search, a cold player preloading as posts arrive).

### Security review

No finding at 8/10 or above. Worth hardening, not fixed:

- (a) the `/ib` login routes work as a guessing relay: the limiters are per instance, in memory. Tracked as Q9; `IB_ON` stays off in production until there is a shared limiter.
- (b) the memory limiter fails closed at 10,000 keys: the same fix as (a).
- (c) `script-src 'unsafe-inline'`: Q6.
- (d) Inkbunny links lack `noreferrer`: moot, since no Referrer-Policy is set and browsers then send only the origin cross-site.
- (e) `/dev/ib-check`: deleted in 9837f38.

### Integration review (e621 features)

One important finding (Post info's Search on an e621 tag, the same as code review #5, fixed in 5bcef60). Nits: first-load bytes (a budget trim is under way elsewhere); two extra boolean store subscriptions per card (no re-renders); a hand-written `ib:` blacklist line now means an Inkbunny artist (accepted). Checked clean: storage, ids, hearts, Following, For You, PWA and SEO, share links.

## Budget trim after the main merge (2026-12-01)

After the merge of `origin/main` two budgets were over: the e621-only first load at **201.1 KB** (limit 200; `origin/main` alone is 192.2) and Inkbunny on and signed in at **264.2 KB** (ceiling 263). Neither limit was touched and nothing behaves differently; Inkbunny code that rode in the first load moved behind `src/shell/lazy.ts`, and one chunk was split. Production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`, `e2e/budgets.spec.ts`.

| Budget | Before | After |
|---|---|---|
| First load, e621 only (limit 200) | 201.1 KB | **199.8 KB** |
| Inkbunny on and signed in (ceiling 263) | 264.2 KB | **226.1 KB** |

**What moved, and where it went**

| Was in the first load | Now |
|---|---|
| `getArtistsByUrl` and its row types (e621 client, only the artist bridge asks) | `src/lib/e621/artists.ts` (`request` is exported from the client for it) |
| `plainDescription` and the BBCode scanner (`postLinks.ts`; only the post page, the comic and Post info read it) | `src/nav/description.ts` |
| `resultsScreen`, `sitePostUrl`, `siteArtistUrl` (only lazy screens write them) | `src/nav/siteLinks.ts` |
| `seedKey` and `withSeeds` (For You's profile, `profile.ts` is first load) | `src/lib/recommend/seeds.ts` |
| Following's "Sign in to Inkbunny" row and the "Sign in with e621" row | `src/screens/ib/Nags.tsx`, `IbNag` / `SignInE621Row` in `lazy.ts` (`<Suspense fallback={null}>`) |
| The Reading only heart pill (an outlined link) | `src/screens/ib/OpenPill.tsx`, `IbOpenPill` |
| The artist's own avatar photo markup | `src/screens/ib/PhotoMark.tsx`; the Bends mark is the Suspense fallback and what a failed photo falls back to, as before |
| The heart's sign-in toast, its long-line split, "Sign in again"'s glyph (`LogIn` in `toastLook.tsx`) | `heartSignInOffer`, `heartNote` in `src/lib/ib/heart.ts`, `src/lib/ib/toastAct.ts` (`act` takes a glyph for a word it doesn't know) |
| `getFavs()`'s Inkbunny wiring: an account change resets Inkbunny's hearts, a sign-in that a heart asked for does that heart (`pending`) | `src/lib/ib/heartWire.ts`, started by `src/lib/ib/boot.ts` as any Inkbunny chunk loads, before the session is made (only the chunk changes the account) |
| `heartLabelCount` (viewer and player only) | `src/player/heartLabel.ts` |
| `matchesParam` (only a test called it) | removed; the test reads `paramId` |
| `dropKept` and `dropWhere` (two copies of one loop) | one `dropMatching` |
| The 14 `lazy(() => ibCore().then(...))` lines | `ibPart(name)`, typed by the core's exports |

**The chunk split (the Inkbunny-on number)**: Following's inbox no longer drags the whole core. `src/lib/ib/inbox.ts` (`IbFollowingScreen`, the two rows, the heart pill, the avatar photo, each from its own file, not the screens' barrel) is its own entry, `ibInbox()` in `lazy.ts`; the core (`index.ts`, with the artist, search, comic and sign-in screens) still comes with the idle prefetch and for anything else Inkbunny. Both entries start the same things as they load (`boot.ts`: the heart wiring, the session, the seeds). With Inkbunny off nothing changed (OR.1: neither entry is fetched).

Tests changed for the moves: imports in `e621-artists`, `foryou-seeds`, `ib-post-modules`, `ib-routes` (the `matchesParam` lines), and `favs-reset`, which wires the chunk's `wireHearts()` itself, since `getFavs()` no longer does; `ib-post-modules`' card test renders once, lets the inbox chunk load, and renders again (the avatar photo is a lazy part now).

**Checks**: `tsc`, `eslint` clean; unit 1133 pass; e2e on a dev server (3742): ib-chunk, ib-heart, ib-signin, ib-following, ib-both, ib-bridge, ib-foryou, ib-round-*, ib-player, ib-post, ib-screens, ib-theme, phase5 (244 pass), and following, foryou, goo, toast, feeds, post-panel, artists, post-page, nav (119 pass, 1 fail: following:315, the known environment failure).

For the owner: the Inkbunny-on ceiling of 263 now sits 37 KB above what is measured, so it no longer guards anything; it could come down to about 228.

## S5 round 1 (the switch; code review and UX/design review, fresh agents)

**Code** (10 findings; diff `26f591e...HEAD`). Fixed: (1) the secret Goo tab and its ink copy showed through the switch: the tabs' track `dt` now ends at the divider (`tube.ts`), the Goo ink copy is left out while the switch is there; (2) picking with the keyboard lost focus (it goes back to the switch); (4) a wrong "For You because…" line on Popular's Inkbunny posts (`sheets.tsx` now asks for an e621 post); (5) a flick slower than 200 ms became a press-slide (moving past 14 cancels the hold; a slow sideways move is nothing); (6) Inkbunny's favorites count is tied to the account (`favTotals`); (7) the scrim closes on click, so the tap does not reach what is behind; (8) ArrowUp from nothing lands on the last bubble; (10) stale shots spec, dead `.ib-site-chip` CSS, ENGINEERING §2/§6/§8b, UX section numbers. Declined: (3) a share-link visitor signed in to Inkbunny starts on eLicks21 (the link's e621 account is the sharer's; the switch flips it; recorded in DECISIONS for the owner); (9) the 640 ms rule is overridden by the 150 ms group rule, harmless (the new-root animation sets the length); Tab leaving the open menu and Home/End (nit).
**UX and design** (on 14 screenshots at 375 and 1280; the build matches the drawing on a phone). Fixed: the computer's bubbles covered the sidebar's tabs (they open to the right of the sidebar now); the cap's divider is the outline colour; the marks have a faint rim so the navy half holds on the navy bar; the Popular Week chip has the accent ring only when it is not Week. Left to the owner (DECISIONS): Search on Both's control and wording, the muted parts of the names, 320 px, Both with one side signed out, the sidebar's switch row look (the designer drew none), "Inkbunny ·" on stInkBunny's cards (kept: existing site rule).
**Checks**: tsc, eslint clean; unit 1144; full e2e on a dev server (3792): 580 passed, 119 skipped (screenshot specs), 0 failed.

## S5 round 3 (code review, fresh agent): nothing material

Geometry of the bar proved by algebra (tabs 65.5, 6 to the divider, the switch 66 flush with the track's end, the secret tab clipped at rest and at tab 3's place when open; with no switch every formula is the old one), the open-bar reset, and every sign-in mode × switch position. Four lows, fixed: a share-link visitor signed in to Inkbunny saw a false "Only e621 is showing" on Favorites on Both (the banner now needs Inkbunny signed out); a slow sideways press opened the bubbles (any movement past 14 cancels the hold); the reset left a stale spring velocity (`o.v = 0`); stale words in comments and DECISIONS. Added unit tests for the cap geometry. Left: preloading the switch's code from Settings still waits for idle (the grow-in may start a moment late; budget); a flick sets the roll before the transition commits (nit); on a first arrival with a kept Inkbunny sign-in or a migrated chip the app can land on Both or stInkBunny, not eLicks21 (§16's default; for the owner). (Logged above round 2 by an edit slip; it ran after it.)

## S5 round 2 (code review, fresh agent, after the owner updates: favorites row, Both with one site, first arrival)

No correctness or data bugs; e621-only users unchanged. Findings and outcomes:
1. **Tab sizes only in CSS; goo ink copies and the first tab off** (medium): fixed. The correction is in `tube.ts` now (the room the switch takes is 66 + 6; tabs 65.5; `capAngle` places the switch at the far end), the CSS override is gone, so the ink copies, the spurt and the lit pill agree with the tabs.
2. **Goo lands on the switch** (medium, a design call): left, recorded for the owner (DECISIONS): the bead and first drops pile up where the switch stands; no ink copy of the switch.
3. Goo's ink copy left out while the switch is on (low): fixed, always included (its resting place is past the track now).
4. **Opening the secret Goo tab leaves a switch-wide gap in the middle of the bar** (low, a design call): left, recorded for the owner.
5. Toggling the switch while the bar is open left it half-scrolled (low): fixed (the open bar keeps to the new end).
6. The switch could be late, so the arrival might not play (low): from Settings the switch's code now loads with Inkbunny's (`ibTurnOn.ts`), and the arrival flag lasts 2 s. A cold load still waits for idle (the budget).
7. The welcome toast says "at the end of the bar" on a computer too (low): left, the owner's words; recorded.
Nits left: keyboard order Settings, Goo, switch opens the secret; the lit pill slides behind its tab when Inkbunny is turned off or on away from Settings; Artists on Both with one site signed in still offers Suggested.
**Checks** (a very loaded machine: the full run was cut at about 40 specs, and the affected specs run in groups): tsc, eslint clean; unit 1143; e2e ib-*, phase5, following, foryou, goo, artists, desktop, nav, settings (see STATE).

## S5 arrival follow-up (code review, fresh agent)
No race left the app broken or `fading` stuck (off then on, Undo, a second off, reduced motion all hold). Fixed: (1) the sidebar's sweep ended at 1500 px, short on windows over about 1440 wide: it now ends at 250vw; (2) the sidebar row said `aria-haspopup="menu"` over a dialog: now "dialog" on a computer; (3) the switch's chunk waited for idle with no limit, so a cold load could show the app's mark in Inkbunny's colours for long: idle now has a 300 ms timeout; (4) the sidebar row stayed clickable during the 160 ms fade: it ignores the pointer then. Left: the Dropdown is not a history entry (Back doesn't close it; the bubbles weren't either); the fade has no fade-back if a turn-on cancels it (cosmetic); a flick within 2 s of arrival replays the grow (cosmetic); no unit test of the fade timers (the e2e covers the sequence and its mutants). Not a regression, found on the way: `video.spec` "the buttons leave" raced the same on `26f591e`; see DECISIONS ("the viewer's controls could stay up"): a stale `hovering` flag; fixed in `Viewer.tsx`, 12/12.

## S6 round 1 (code review high + UX/design review, fresh agents; branch s6-mixed-search)

**Code (8):** fixed: (1, important) in Most favorited an e621 copy arriving pages after its Inkbunny twin was shown twice, so `MergedQueue` now drops an e621 post whose bytes match an emitted single-page Inkbunny post (`ibShown`; unit test); (4) a failed site's partial suggestion answer is no longer cached; (5) a Both link with no e621 word opens Search, not e621's whole feed, in a build without Inkbunny; (7) dead `.search-site` CSS. (2) budget measured: e621-only first load 200.4 KB (limit 200, the owner raises it to 210; S5 was 200.0), Inkbunny on 227.5 KB (limit 228). Declined: (3) turn-taking loses a slot when a head is dropped or removed (a rare, cosmetic two-in-a-row); (6) brackets as e621-only (`fox_(x)` tags are real plain words that Inkbunny should get too); (8) empty-state wording when Inkbunny wasn't asked (the line above says why).
**UX/design (10):** fixed: (1, important) Results' pill shows the words as e621's does ("red fox · -comic"); (4) the shots spec has a shared word and an Inkbunny match; (7) the cheatsheet link reads "e621 search cheatsheet" on Both. Recorded as deviations in DECISIONS: (2, important) no save star on Both's Results (Saved searches are e621's; a Both search has no saved form; for the owner), (5) chip order (Media first, as the app's Results). Left: (3, important) Inkbunny's rows reach the list 2.6-3.6 s after e621's on first use, since the guest login, `userrating` and two autosuggests run on its one-a-second lane, and they push the artist rows down: for the owner on a real phone (a possible fix: start the guest session when Search on Both opens); (6) spacing, (8) a long Recent chip runs off the edge and (10) Clear's hit area (both exist on eLicks21 too), (9) the failure row's words (S4's).

## S6 round 2 (code high + UX/design)

**Code (5):** fixed: (1, important, rare) a Both link with no e621 word opened e621's whole feed when Inkbunny is off in a build that has it: the Shell now opens Search, as the parser does; (2) the reverse twin drop forgets an Inkbunny post that left the feed (`sync`, `lostIb`); (5) more than three `order:` words are counted. Recorded: (3) the reverse drop applies to every Both feed (Following, Favorites too), which is the intent; (4) `ibShown` is not capped (four short hashes a post, session long; small).
**UX/design (6):** fixed: (1, important) the "artist on Inkbunny" rows were below the list's seven visible rows: the words now give way (3 to 6 words) so every artist row shows; (2, important) with both sites failed the three Retry buttons: the per-site rows are hidden when the whole feed is an error, one card remains (it names the first failure; for the owner); (3) a space between a count's site and number for screen readers; (4) the info mark is the score green as drawn; (5) the empty state shows the words formatted. Left for the owner: (6) at 320 px two big counts leave the name about 11 characters.

## S6 round 3 (code high + UX/design)

**Code (4 nits):** fixed: `_` is sent to Inkbunny as a space (unconfirmed that Inkbunny does it itself; DECISIONS), the highlight is kept by row key, empty answers are cached too. Left: the cache key splits on whether names were asked (one extra Inkbunny keyword call for a `-word` already looked up; within the lane). **UX/design (1 important, 4 nits):** fixed: (important) the keyboard highlight jumped when the other site's rows arrived; one artist a site as drawn; the line names four words and counts from two left over; the shots spec's Inkbunny match. Left: the no-plain-word line's two sentences that start "Inkbunny" (3 lines at 320, kept for clarity). Round 3 had one important, so a fourth round checks the fixes.

## S5 goo beside the switch (code review, fresh agent)
Nothing broken: `trackPath` geometry, every `tabAngle` consumer, the id scheme, the budget placement all checked. Fixed: (1) on arrival the cut track clipped Settings' old place at the first frame: the round-ended track now holds for 450 ms (`--clip-di`, `sw-clip`), the cut after; (2) a 2.25 px strip of the secret tab inside the cut took a tap: it takes none while the bar is shut (and the e2e probes inside the strip); (3) a failed chunk for the decorative ink reached the error boundary and a rejected import was cached for good: the ink falls back to nothing and the next mount retries; (4) a sideways wheel on the switch fell through to the browser's back swipe: it is prevented; (5) the ink copy ignored the switch's arrival and leave: it fades in with the divider and out with the switch; (7) the track test now checks the cut's angle at three widths. Left: no pixel test that the ink shows through (the DOM, colours and mask are tested; the mutants of the clip, the guards and the ink die); a tab-focused Goo moves into view as before.

## S5 press, slide, let go: the 1-in-6 failure
Both: the test measured the bubble while it was still rising (420 ms), slid to where it was, and the bubble then settled elsewhere with no further pointer move to light it; and the code only set the lit bubble on a pointer move, so a thumb held still while a bubble (or the Menu) arrived under it lit nothing until it moved again, which a slow device could show too. Fixed in `SiteSwitch.tsx`: the pointer's last place is kept while pressed and the lit bubble is worked out again when an animation ends (`animationend`); the test waits for the bubbles to settle before it aims. 20 runs on each of the phone and computer variants (40) pass with 2 workers; the full ib-switch spec passes.

## S5 goo ink on stInkBunny (owner: Grey)
Checked by tests and four mutants (the old grey, the lit copy's colour, the ears missing, the ears on every side): `#555753` / `#2E3436` on stInkBunny, navy `#35527F` / `#0A1D3B` on eLicks21 and Both, two ears only on stInkBunny's copy, Popular's flame as the second tab's copy. No new review round (colours and one small SVG group); Inkbunny-on budget re-measured below in the report.

## S6 warm-up (code review high, one round)

No important findings. Nits: fixed the e2e bound (1.9 s; the call lands at about 0.4 s with the warm-up, about 2.7 s without, measured in the mock with a 1.5 s login) and the docstring (no signal, on purpose). Left: a sign-in in flight can still cost one guest login (harmless, paced); a kept but expired guest sid skips the warm-up (the first call renews as before); no unit test of `warmIbGuest` beyond the e2e.

## S5 the switch's name, brighter (CSS only; no review round)
Tested by e2e on both sites (computed colours: main = text colour, soft = Link at opacity 1 in the bar, the bubbles, the sidebar row and every Menu row; the lit bubble's soft part at 0.85) and three mutants (soft part dimmed again, main in the label colour, lit soft at 72%). A fresh review was skipped as optional for a stylesheet change.

## Owner's sign-in on local prod (2026-12-01)

The owner signed in to Inkbunny on `localhost:3640` and on the phone over the LAN and saw "Something went wrong.
Try again." Cause: `next start -H 0.0.0.0` gives route handlers a request URL of `http://0.0.0.0:3640`, so the
same-origin check (`Origin === url.origin`) answered 403 to every real page; the client reads a bare 403 as "bug".
Vercel was unaffected (its request URL carries the real host), which is why O1–O7 passed from a preview. Fix
(eab954f): the page's own origin is also `<protocol>//<Host>`. Test: routes.test.ts "a server bound to 0.0.0.0 …"
(mutation-checked); checked on the rebuilt server with an unlisted script (no Inkbunny call): localhost and LAN
origins reach the route, another origin still gets 403.

## S5 the narrow switch (code review, fresh agent)
No bugs found. Three nits, all taken: the e2e now also checks a tab's width at 359 and 360 (not only 320), the `.tube-ind::before` comment says what happens under 360, and the mark's size is read from its layout width (`offsetWidth`): its bounding box is turned with the bar's end and measured 27.4. The reviewer's expected tab width at 359 (about 56.5) was wrong: measured 67, as the geometry says (`tubeWidth(359)` is 327, just under the line). 52 e2e pass (ib-switch, ib-goo, video); 12 tube unit tests. Not checked: a real phone under 360.

## Artist page "0 posts" on an aliased name (owner's report, 2026-12-01; code review, fresh agent)
The owner opened `/artist/cobaltsnow` from an Inkbunny artist and saw "0 posts". e621 keeps an aliased-away tag at 0 posts (`cobaltsnow` → `cobalt_snow`, 567). Fix: when the tag reads 0, the page asks `/tag_aliases.json` and shows the count and kind of the tag it points to, keeping the typed name (Follow, links and the feed use it, and e621 resolves the alias). Review findings taken: the alias call is anonymous (no Authorization, no CORS preflight; the e2e checks it); a failed alias lookup isn't cached (asked again next visit); the handle stays the typed name (it showed the consequent while Follow used the typed one). Left: an empty unaliased tag costs one more request. Follow-ups noted: the bridge's own check (`src/lib/ib/artistLink.ts` `isArtistTag`, `post_count > 0`) and the comic page's count don't follow aliases either. e2e: 21 pass (artist-page, ib-bridge); the new test fails without the fix ("0 posts").

## The bridge's "Same artist on e621?" follows aliases too (owner: "Yes, fix both"; code review, fresh agent)
`artistLink.ts` offered a same-name e621 artist only when its own tag had posts, so an aliased name (`cobaltsnow`) was never offered. It now asks with empty tags shown, follows `/tag_aliases.json` on a 0 count, and offers the tag the alias points to if it is an artist with posts; a failed alias lookup is asked again. The question's second line says "On e621 this name leads to x." when the offered name isn't the Inkbunny one (the review's one nit). Not changed: the comic page's count, which reads its artist from a post's own tags (e621 applies aliases there, so it never meets an aliased name). Review: no bugs. 17 unit tests (three fail with the alias step removed); 21 e2e (ib-bridge, artist-page).

## Following remembers inbox posts (code review, fresh agent)
Round 1, on 6ea4229. Eight findings, all taken.

| # | Finding | Outcome |
|---|---|---|
| 1 | On the last page, or an empty unread inbox, every remembered id (up to 1000) was fetched in one refill: about 10 sequential details calls before first paint and a 1000-post bridge lookup | Fixed: a refill takes at most 100 ids (unread plus remembered); the rest of the window is carried to the next turn; `exhausted` only once the search is over and the window drained; IB_CAP applies. Test: 1000 remembered, empty unread: first refill is one call of 100, paging goes on to the cap (`cause` "cap") |
| 2 | Session expiry wiped the memory (`clearInboxMemory` ran in the shared `forget()`, also on `onIbSignedOut`) | Fixed: cleared only on a deliberate sign-out and when another account signs in over it. Tests in `ibSession.test.ts`: sign-out clears, a switch clears the old account only, expiry keeps |
| 3 | An unwatched artist's remembered posts were forgotten from storage | Fixed: hidden, never forgotten; only when the watch list is read and not empty (`knownWatching`; empty or malformed is unknown); `pruneUnwatched` removes from the list only; ids any unread page listed are never remembered-only (`unreadIds`, also covers the boundary tie). Tests: empty list hides nothing, watching again restores on the next feed, an unread post is never hidden |
| 4 | A parse failure or an empty reply could forget an id | Fixed: forgotten only when a non-empty reply lacks the id. Test with an empty reply and an unparsable submission |
| 5 | `remember` rewrote storage when nothing changed after the cap | Fixed: compares the capped result with what was there. Test spies on `setItem` |
| 6 | Remembered posts newer than the marker count as New | Kept, as e621's Following (New is the app's marker); one line added to DECISIONS |
| 7 | Missing tests | Added: a page whose unread times are all null (no window until the search is over), storage that throws at queue level (the feed works), `inboxTop` is the remembered post's time when it is newer than every unread one (what `markIfDue` marks) |
| 8 | This log | This table |

Not checked: a real account.
## Both sign-ins on the Account page (code review, fresh agent, one round; 223e46a)
Findings and what was done: (1) with e621 out and Inkbunny in then off, nothing opened Account and Sources' row was
gated on "on", so the sign-in and its sealed website session could not be removed: Settings' row now opens Account
for either sign-in ("Signed in to Inkbunny") and Sources' row shows while on or signed in; e2e for e621 out with
Inkbunny in, on and off. (2) A sign-out sheet left open when its sign-in went away rendered nothing but kept its
history entry: it now calls Back (e2e: reload onto the open sheet with the key gone). (3) Account was blank while
e621's key was unverified: only e621's parts wait for `ready` now. (4) Two buttons both named "Sign in": given
aria-labels. (5) Added e2e: Back closes each sheet, Back from Account returns to Sources, a shared-link session's
Sign out, and the Inkbunny sign-out leaving no sealed session in storage. (6) Sources' For You note wrapped at half
width (a `text-wrap: balance`): removed, with a width test. Left: the numeric "1,284 on e621 · 312 on Inkbunny"
line still has no e2e (its count is read only after Inkbunny's favorites are opened).
## The hour's limit (code review, fresh agent, round 1 on 45f4419)
Findings and outcome:
1. Both's Retry-at-the-time restarted the whole merge under the reader (principle 2). **Fixed**: `MergedQueue.lift("ib")` resumes the capped child in place; test: capped Inkbunny side, lift, posts already shown unchanged, new ones after, no restart.
2. Resuming admitted one post and capped again ("More in 1 min." repeating, a toast per slide in the Player). **Fixed**: `resumeAt` = the `IB_RESUME_SLOTS` (100)-th oldest count plus an hour; test with counts a second apart.
3. Held posts skipped a new blacklist rule. **Fixed**: `setRules` filters `held` too and counts them; test.
4. A 3-minute reused post could show an old heart. **Fixed**: `patch` marks the kept entry stale; test (a second feed asks for that one). Left: `favs.ts` is not changed (the favs overlay already decides what a heart shows, and the module must stay out of the Inkbunny chunk).
5. The lift timers ignored whether the screen shows. **Fixed**: FeedView and BothRow wait for `visible`, the Player for `document.hidden` false; each fires at once when it comes back late. Left: no unit test of the timers (e2e only covers the words).
6. "More in 1 min." after the time passed. **Fixed**: "More in a moment."; test.
## stInkBunny's mark centred (code review, fresh agent)
Nothing serious. Every stInkBunny mark goes through `SiteMark` (the one CSS rule) or `CapInk` (the goo); the press's scale is on the span and the new transform on the svg, so they compose; reduced motion leaves it alone; the goo's mask follows the scaled group. Taken: the test now checks the 44 field and the 20 mark it measures in, and the hexagon's share of the box to two places. Left: the hexagon's foot now passes the box by about 1.5 at 20 (nothing found that clips there; the bubbles and the bar looked right in the 375 screenshots); the fixed 700 ms wait for the side change to settle.
## Cross-posts once by any page or a source link (code review, fresh agent)
Eight findings. Fixed: (1) in Following on Both a New e621 post could be dropped for a multi-page copy among the seen Inkbunny posts (and the reverse for a single-page post and a buffered e621 copy): a child now names its part of the order (`MergeChild.bucket`, New or not), and a copy stands in only within the same part; mutation-checked. (4) the survivor's shared heart was a snapshot of the dropped e621 post: it is read from e621's child and re-decorated on sync. (6) `isCopyOf` takes the cited ids computed once per e621 post. (7) tests added: an emitted (taken) submission is not "ahead", a late Inkbunny side never stands in, Following's parts, the heart following e621's side. Not changed, logged in DECISIONS: (2) a copy dropped for a post that later leaves (a media failure, a new rule) is not restored; (3) an e621 edit or colourisation that cites the original submission as its source counts as the same art (the owner's rule); (5) only the first e621 copy of a single-page post shares its heart; (8) `AlsoWords` accepts any Inkbunny post with `both` (only the bridge and a dropped copy set it).
## W: Watch on an Inkbunny artist's page, round 1 (code review and attacker, fresh agent)
Attacker: nothing exploitable. `name` and `user_id` are checked before use (no path, header or CRLF injection; `visit` refuses redirects off inkbunny.net); only `{name, icon}` pairs leave the server, the icon checked on both sides; the session is resealed with its first time; forged sessions send nothing; the heart's limits and Origin check apply. Noted, not changed: a profile page with no form token answers `changed` (Reading only), as the heart does for a submission page; the id comes from an exact-name lookup, so it is rare.
Correctness, all fixed:
1. **A list re-read could take back a watch just made** (every `useWatching` mount asked again at once, and the read replaced the list). `ibWatches` now reads again a minute after a write, and a read that lands within 3 minutes without the write keeps it (`touched`). Unit test rewritten to prove both.
2. **Undo during the first watch's id lookup** let the watch's late step put it back on the list. Each name's latest write wins (`latest` in watch.ts): an older one in flight changes neither the list nor the toasts.
3. **Suggestions could open after Undo.** Each tap and Undo counts; suggestions from an earlier tap open nothing. New e2e: Undo before Inkbunny answers.
4. **Undo of an unwatch looked the id up again.** The list's id is kept by name.
5. **Suggestions belonged to the screen, not the artist.** Kept with the name they came for.
Tests: unit 1194; e2e ib-watch (10), ib-heart, ib-screens, ib-chunk, settings: 75 pass; budgets: e621-only first load 201.0 KB (210).
Full Inkbunny e2e set (ib-*.spec.ts, artist-page): 318 passed, 1 failed: `ib-switch.spec.ts:409` (the switch's arrival timing). Not this change: it fails 2 times in 5 on plain main as well (a timing flake under load).
## The switch is its mark alone on every phone (owner: "Yes, every phone"; code review, fresh agent)
No bugs found. Nits, all taken: the `capAngle` comment no longer says 66; the centring folded into `.tube-cap` and the "narrower than 360" rule went; the dead `.goo-ink-cap text` and `.sw-face .wm` size rules went; the `.sw-face` comment now says the bar shows the mark alone; UX.md §16 says 46 and the new tab widths; `markOnly` became `bar`. e2e (ib-switch, ib-goo, video) and 12 tube unit tests pass. Not checked: a real phone.
## Waiting pictures wear the band; the artist page's wells, round 1 (code review, fresh agent)
Ten findings.
1. **Fixed.** The band's `[data-wait]` also hit the viewer's `.video-disc[data-wait]`, sweeping `.player-center` while a video buffers. The band's attribute is now `data-pic-wait` (and `data-pic-in`); e2e checks the disc has no `::after` animation.
2. **Fixed.** Lazy tiles ran their 20 s off-screen. The band now needs `data-pic-view`, set by one shared IntersectionObserver (`watchWell`) the first time a well is on screen and let go of then (and when the picture answers); the 14 laps count from there. E2e: a tile below the fold waits without a band, and has one once scrolled to.
3. **Fixed.** `usePicWait` counts the 200 ms from when this `src` was first drawn and drops `data-pic-in` when `src` changes (unit tested).
4. **Fixed by 1.** The `img[data-in]` fade also hit the viewer's sharp copy.
5. **Decided: the spinner stays.** DESIGN.md "A waiting picture wears the band" lists no viewer, and says nothing of dropping a Loader; the band's well is the picture's own shape under the existing spinner (it appears after 600 ms).
6. **Accepted, locked.** The stats wells' widths change as numbers arrive (the three flex to share the panel); the owner locked the drawing, which keeps height, not width.
7. **Fixed.** A waiting well's value holds a visually hidden "loading".
8. **Fixed.** `Avatar`'s Suspense fallback for an Inkbunny photo is the same waiting disc, so there is no mark, then disc, then photo.
9. **Fixed (small, pre-existing).** The viewer's image has `onError`: the band and the spinner stop and the still well stays.
10. **Tests added.** Viewer well appearing, clearing and failing; the video disc; below the fold; a failed picture; a cached one; stats when the newest read fails; unit tests for `usePicWait` and `WaitImg` (error, cached, a reused element given another src). The trivial `.hero-stats-wait` count check is gone.
## The viewer's and the slideshow's waiting picture, round 1 (code review, fresh agent)
Ten findings on d6d1ad8..7c279c9; one commit.
1. **Fixed.** A pinch dropped before the picture was in left the stand-in dimmed and shifted: the last finger up now puts it back (`paint(FIT)`).
2. **Fixed.** The wheel, +/- and a double tap zoomed a picture not yet there: `zoomAt` waits for `loaded` (a video has none to wait for).
3. **Fixed.** The slide's place fell out in 240 ms while the real picture was still fading in, so the stage dipped to black. The place now waits for the picture to be opaque (`--place-after`, the Stage Transition) and then fades out. Test samples every frame.
4. **Fixed.** A slide's place came in with a cut over the last slide: it fades in over the Transition (`--place-in`).
5. **Fixed.** A preloaded or quick slide fetched the small file for nothing: the place is mounted 150 ms late, in script (not CSS), so it never draws or fetches. Test: a MutationObserver counts zero places on preloaded slides.
6. **Fixed.** An Inkbunny post with no thumbnail would blur its own big file: the small img is skipped when it is the file being waited for.
7. **Fixed.** The ref callback ran on every render; it is a stable `useCallback`, deciding "cached" once at mount.
8. **Fixed.** `.viewer-small` lost to `.viewer-pic img` rules: raised to match.
9. **Fixed.** Reduced motion: the place's fades are off; the band holds the steady tone.
10. **Tests added** (shared `e2e/hold.ts`): the pinch, wheel and keys, an Inkbunny post's viewer, no mounts when preloaded, rapid Next x5 held, no dip, a swipe on the comic reader while waiting, Collage, Prints and Ken Burns waiting slides.
Seen in Collage, Prints and Ken Burns: the place is the picture's own shape at "contain" (a centred Well rectangle behind the controls), no spinner, controls work; it is an approximation of each style's own framing, for the designer.
## Style framing, round 1 (code review, fresh agent)
Seven findings on 006acaa.
1. **Fixed.** Reduce motion: the place's fade-out lost its delay and went while Ken Burns' layer (1200 ms) and Collage's Media (400 ms) were still near 0. Under reduce motion those layers now appear at once (`reducedMotion()` in PicturePlace.tsx), and so does Classic's Media (and its outgoing layer). Mutation-checked: Collage with the fade back fails the new reduced-motion no-dip test.
2. **Fixed by 3.** The stand-in now rides inside Ken Burns' own layer, so under reduce motion (where `.kenburns` has no animation) it is at identity with the picture: no pose to apply, no zoom jump.
3. **Fixed.** At a 5 s interval the picture had panned about 29% by the time its 1200 ms fade let it show. Now when the stand-in is drawn the layer is opaque under it, with no fade, held at the starting pose; the pan and the slide's time start when the picture is in; the stand-in fades out over 240 ms. It sits inside the panning layer, so it is the picture's own box at every moment. A preloaded slide draws none and keeps its 1200 ms crossfade. Test at `intervalSec: 5`: at the swap the stand-in and the picture agree within 2 px and the picture is within 2 px of where it waited.
4. **Fixed.** Reflections' "plate is up" state is reset when the post changes (so does Ken Burns'), so Next to C then Prev to B (unloaded) slides B in with its own stand-in.
5. **Accepted, noted.** Rapid Next while a stand-in is up cuts it: the next slide's place is drawn 150 ms after it, and the last one's goes at once. (The PR text says so.) Test: rapid Next and Previous in every style: one stand-in at a time, no spinner, all gone when the pictures come.
6. **Noted, deliberate.** Collage's new tile no longer holds a binary 500 ms opacity gate: the picture's own 400 ms fade replaces it, and a video's poster shows while it buffers. `container-type: size` is on the front tile only (`.collage-front`).
7. **Tests.** Reduced-motion runs of the no-dip check in all four styles and Classic, sampling from before the picture is complete; a preloaded slide draws no stand-in in each style, and Ken Burns' 1200 ms and Prints' scene are as before; rapid Next and Previous; the fixed sleeps are replaced by waiting for transitions to finish.

## 2026-12-01 — Review round 1 of "A mark for sets and comics on a grid tile" (`aff0009`)

Reviewer: a fresh code-review agent. Findings 6 to 8 needed no change (added from the coordinator's copy).

| # | Finding | Change |
|---|---|---|
| 1 | `post.pools` has no category: a tile can't tell a series from a collection, so "in a comic" is wrong for a collection | Glyph stays for any pool (the design). Spoken words for e621 are "in a pool"; Inkbunny keeps "N pages". No request, no category store. DECISIONS notes why |
| 2 | Same cause: a collection post's tile and its card disagree | Same as 1 |
| 3 | Same cause: the e2e had no collection fixture | Fixture added (pool 88, `category: "collection"`); the tile shows the glyph and says "in a pool"; unit test follows |
| 4 | The aria-label order (name, score, favorites, then the pages words) | Left as it is: it ends ", in a pool" or ", 5 pages" |
| 5 | Left and right in the CSS are wrong in a right-to-left page | `inset-inline-start`, `padding-inline`, `margin-inline-start: auto` |
| 6 | Stacking and press: the capsule paints over the picture, no z-index fight with the video disc, sinks with the press scale; one extra 12 px backdrop blur per marked tile | None (checked) |
| 7 | Lazy-chunk rule: `tileMark.tsx` imports only the `Post` type; nothing new from `lib/ib` or `screens/ib`; `post.ib?.pageCount` is safe for e621 | None (checked) |
| 8 | Unrelated failures (desktop.spec.ts:130, screens-v6.spec.ts:166, :476): no tile layout assertions; this change can't affect them | None (they fail on main too) |
| 9 | Tests: `force: true`, no video, no two-digit count, no held state, no 320, no waiting tile | A click at the capsule's own coordinates; a video tile with its disc beside the capsule (no overlap); a count of 12; the held state (the capsule scales with `.tile-art`, 0.96); 320 wide; a waiting tile and a failed picture |
| 10 | A waiting tile showed the capsule before its picture | The capsule shows only once the tile's image is loaded (`onLoad`, or already complete at ref time) and never when it fails |
## Inkbunny sets in Play (code review round 1 on f91867a)
1. **A set removed mid-show re-seated mid-set of the next post.** The "it's gone" branch used a slide index, so page 3 of a removed 5-page favorite landed on page 3 of the next set. `placed` now keeps the post index (`postAt`), and `reseat(posts, slides, postAt)` (pages.ts) takes the first slide whose post is at or past it. Unit test: removed on page 3, a middle post, the last post.
2. **The capsule's name left out its visible words.** For Inkbunny the aria-label is now "<title>. Page 3 of 5. Read from page 3" (or "5 pages"); e621's and the viewer's are as they were. Unit and e2e assertions updated.
3. **The play param was never set to the slide shown.** When the show finds its slide, the URL is replaced with that slide's id if it differs (a page the show does not play on its own becomes its post's first page, as the `first` branch does). The e2e now asserts `play=ib9000.0` and that Next goes on. The find-your-place loop counts a try only when an ask really goes out (`ensure` always asks at the last post), so it cannot exhaust while idle: no ask was logged in any failing cold load. A first fix that counted a try when the ask settled hung when a feed was cancelled mid-ask (the promise never settles), so it was not kept.
   - **The flaky reload e2e was not this code.** A signed-in `page.goto("/favorites?play=…")` cold load hangs about half the time with several workers: the show opens over a feed the screen never binds ("1 / 0"). Reproduced on plain origin/main with a probe spec (6 of 12 failed). Not fixed here: it is outside this change. The reload tests open the address under a loaded feed instead (`openAt`), 40 of 40 passed with `--repeat-each 10`.
4. **The scope rule is a function.** `playsEveryPage(base, playback)` in src/lib/slideshow/scope.ts, unit-tested: favorites (any site or filter) yes; results (search, share and launch links), artist, Following (a tab), root and the rest no; the setting off no. The dead `everyPage: saved.everyPage` in `usePlayback` went (a link's screen is never favorites).
5. **Test gaps filled (e2e, ib-sets-play):** a favorites filter (`?m=i`) plays in full; a launch link (`play=first` on Search) stays on the first page; Following; a reload mid-set on Both; Off with `?play=ib9000.3` then Next; the reader closing onto the right page with the setting Off; the top count staying whole posts through a set. The filter is the media chip's address; the favorites screens have no search box.
6. **The setting flipping mid-show: latched at mount** (`useState(() => playsEveryPage(...))`; the player is keyed on its entry). Item 3's normalisation would also have covered it, but a latch stops the slides re-cutting under the viewer at all.
7. **ComicBar's `ib ? … : read` guard** has a comment: `everyPage` is only ever given by Play's capsule (`onRead`), the viewer's bar always says "Page 3 of 5".
## The "Inkbunny is here" sheet behind NEXT_PUBLIC_IB_ANNOUNCE (code review round 1, fresh agent, on 0205b2c)
Ten findings, all answered.
1. **Turn on pushed Account even after Back closed the sheet mid-turn-on.** Fixed: after `ensureInkbunnyOn()` it returns unless the current sheet is still the announcement's. E2e: Back during a slow turn-on leaves the person where Back took them, with Inkbunny on.
2. **The host mounted and fetched its chunk on every launch, with no error handling.** Fixed: the shell mounts it only while `e6ss:v1:ib-announced` is unset (`useIbAnnounceWanted` in `src/shell/lazy.ts`: the key read inline, once, on the client, so `announceIb.ts` stays out of the first load), and the lazy import is `.catch(() => ({ default: () => null }))`, so a chunk that fails to come is no sheet and no error.
3. **The announce dev server started on every run.** Fixed: it and its project exist only when the run asks (`E6_ANNOUNCE=1`, or "announce" in the command line: `--project announce`, `e2e/ib-announce.spec.ts`, `pnpm e2e:announce`); the project's `baseURL` is `E6_BASE` when that is set (then no server); the port is `E6_PORT + 100` (`E6_ANNOUNCE_PORT` to move it), documented in TESTING. The config sets `E6_ANNOUNCE` for its workers, which read the file with their own command line. Proved: `pnpm playwright test e2e/settings.spec.ts` on 3801 listens on 3801 only.
4. **Next adds `.next-announce` paths to tsconfig.json.** It did (and reformatted the file). The announce server now has its own `tsconfig.announce.json` (extends the tracked one, already holding those paths; `E6_TSCONFIG`, read by `next.config.ts`), so the tracked file is never touched. `git status` is clean after an e2e run, announce server included.
5. **A rerunnable production check that a gate-off build has no sheet.** `pnpm build && pnpm check:gate-off` (`scripts/check-gate-off.mjs`) fails if any file under `.next/static/chunks` holds "Turn on Inkbunny", "sheet-ib-announce" or "Inkbunny is here" (and fails if it scanned nothing). Last run: ok, 51 files. The sheet's name `"ib-announce"` now lives in `src/nav/routes.ts` (first load, a few bytes), so it is not a needle. Budget, gate off, production build: **201.2 KB** cold load of /following (11 files; limit 210; it was 201.1 before this round, the hook's bytes), 231.0 KB with Inkbunny on and signed in.
6. **`disabled` took focus off the pressed button.** Fixed: `aria-disabled` plus an early return (the disabled look is in CSS for `[aria-disabled="true"]`); focus stays on the button, Tab stays in the sheet. E2e: the button is focused while it works.
7. **Mark on open, kept.** "Once" holds even if the app is killed while the sheet shows; DECISIONS says so.
8. Nothing to change.
9. **A restored entry naming the sheet, with nothing to show it, left the scroll lock on.** Fixed: the sheet's name is in `src/nav/routes.ts`; the shell steps back over an entry that names it when the host is not mounted (gate off, or already answered) and does not hold the page for it. E2e on the gate-off server: such an entry is stepped off and `body` is not `position: fixed`.
10. **Missing e2e.** Added: the wait on Following (it does not show while the follows are asked for and not here, and does once they are), the first-run list (not shown, not used up), and the turn-on failure (Inkbunny's chunk aborted: the toast, the sheet stays and Inkbunny stays off; a second try works).
Also taken in this round: a lint rule (`react-hooks/set-state-in-effect`) moved the wanted-check to `useSyncExternalStore`; the off spec's "no sheet code" needles dropped "Inkbunny is here", which dev builds keep in comments.
Tests: vitest 1257; e2e on 3801: ib-announce (13), ib-announce-off (2), settings, account-both, ib-switch, ib-signin, ib-chunk: 97 passed in one run, plus one `ib-switch.spec.ts:438` timing flake that passes alone; a separate settings run once failed `settings.spec.ts:76` (an Escape on a cold dev server) and passed on rerun.
## Notices: the chip, the foot's limit, toasts on Both (owner: "A. Chip", "A. Foot of the feed", "A. Yes, toasts"; code review, fresh agent)
Round 1 on e710753. Nine findings were sent (the message said ten); all taken.
1. **The slow-down row's own 30 s loop restarted Both many times after a hidden tab** (late ticks, `from += 30 s`, one `retry()` per tick). Fixed: the busy `SiteFailure` carries `resumeAt` (the lane's real back-off, merge.ts `note()`); the row shows `ceil((resumeAt - now) / 1000)` and retries once at that time (`scheduleBusyRetry`): a hidden tab waits and retries once as it is shown, a scrolled list is left alone. Test (`bothRowLive.test.ts`): five minutes hidden, then back twice, is one retry.
2. **The count reset to 30 on a remount, a visibility flip and a scroll wrap.** Gone with 1 (it counts to the real end). Found on the way: `useNow` kept the time of its last tick when a screen came back, so the words were behind the wait; it now reads the clock again as it starts. Test: leave at 12 s, come back at 17 s, it says 13 s. While scrolled away from the top the row shows no second line (it will not try).
3. **`useCapNow` showed the old time when `until` changed.** It reads the clock again as a new wait starts (a 0 ms timer: the lint rule forbids a set-state in the effect). Test: a wait renewed after 40 idle minutes reads 10 min.
4. **The chip overlapped its neighbours and long text ran under it at 375.** The chip is in the flow now: while `data-late` is set the line is a 28 px flex row, its words give way (wrapping to two lines). E2e at 375 with "12 new from 5 artists since your last visit": the words end before the chip, the chip stays inside the line; screenshot checked.
5. **Following did not pass `lift`.** It does (`q.lift("ib")`): the limit's end goes on in place, nothing under the reader moves. Note: this means Inkbunny's next posts continue below what is shown; they do not arrive behind the New posts pill as the design says (that pill is Following's own "newer than the top" count). Left for the owner's eye.
6. **`offTold` was never re-armed.** It is told once per visit and again after an Inkbunny account change (sign-in, sign-out) or the side being turned off and on (`on:user` key). Test: off, sign out, off again is two toasts.
7. **The cap toast's effect depended on an object.** It depends on `capOn`, a boolean (the minutes are a snapshot by design, so `capAt` is deliberately not a dependency).
8. **Tests ran a copy of the rule's loop.** `bothRowLive.test.ts` renders the real `BothRow` (jsdom, fake timers) for the limit's toast (reached, refill, new end, hidden screen, return, lift and reach again) and the off toast. `bothNotices.test.ts` keeps the pure functions. The 60 s boundary ("under a minute" at 60 000 ms, "2 min." at 60 001) is in `ib-states.test.ts`; the stale-`now` case is above.
9. **"Open on Inkbunny" is not on the cap foot.** Fine by the design: the foot is the end-of-feed moment with nothing to press (DESIGN.md "The hour's limit on stInkBunny"). Noted, not changed.
## Stuck search after a swipe back: windowing ruled out, wedged queue fixed
A: 8 probes (e621 and stInkBunny; search scrolled 0 or 900, artist scrolled 0 or 600; edge swipe in standalone, touch viewport): cards and scroll restored every time, no placeholders. B: a member's session dying on the artist page then swiping back shows skeletons for several seconds while the guest feed loads, then recovers. Two latent wedges closed: `dropWhere` always bumps `generation` (a screen holding an evicted feed asks again), and a foreign lane abort is no longer swallowed. No path was found that reaches either, so not shown to be the owner's bug.
## Stuck feed, review round 1 (ship with fixes)
The unconditional `generation` bump stands. Changed: (1) a stale-epoch `ensure()` is silent again, with a comment (the registry replaces the queue; an error would loop on Retry). (2) A foreign abort is split by epoch: account changed, silent; unchanged, asked again up to 3 times (as `ibSubmission`), then "Couldn't reach Inkbunny". (3) Tests: a Both child meeting one same-epoch abort heals and its lane is not dead; one gone for good is dead for that merge. Noted, not changed: `dead` in `MergedQueue` is sticky (only a retry, a restart of the feed, revives it). (4) Ordering test: `setIbAccount` then `dropWhere` in one turn leaves an in-flight old queue with `error === null`; comments at the call sites in `state/ib.ts` say no `await` between. Noted only: `retryNow` calls `skipIbBackOff()` for every Inkbunny feed (pre-existing, unchanged).
## A show opened over a feed waits for the screen to bind it (root cause of the cold `/favorites?play=` hang; investigation, not a fresh-agent review)
Before: a probe spec (cold `/favorites?play=ib9001`, Inkbunny signed in, 4 workers) failed 6 of 12, 2 of 8 and 1 of 8 in other runs, always on "1 / 0". Temporary logs showed the show rendering with no bound feed, then the screen binding, then no more renders of the show. After the fix: 20 of 20.
Not the owner's swipe-back bug, as far as this shows: that one has no show in it (search, post, artist, back, search with only placeholders), and a probe of exactly that (guest and signed in, the app's own edge swipe in standalone, 8 runs) did not stick. The closest shape found: a screen whose queue stops without an error or an answer is never asked again, because `FeedView`'s ask effect has the same inputs after it (an `IbQueue` refill that meets a lane `AbortError` with its own signal live returns quietly, `loading` false, nothing shown). It needs a lane abort without a feed drop (an account change that finds no feed in the registry to drop, so `generation` doesn't move), which no path reached in the runs. Left as the best lead, unchanged.
Tests: unit 1248; e2e ib-*, feeds, links, phase5, settings: 360 passed (117 skipped by default); budgets: e621-only first load 201.1 KB (210).
## Feed bind, review round 1 (PR 84)
Taken: a shared `useBound(key)` (`src/state/useBound.ts`) in the show and the viewer, re-rendering only when that entry's feed is a different one (unit-tested with react-dom under jsdom: a bind after mount re-renders, the same feed again and another entry do not); `ib-bind.spec` now asserts that scripts were held before the "1 / 0" check, so a change in chunking fails with a clear message. vitest, ib-bind (6 of 6) pass.

## Follow-ups batch (claude/ib-followups), review round 1
Five findings, all fixed.
1. **Important, fixed.** `bind()` called `unheld(old)` during a screen's render, and a loading queue's `cancel()` notifies its subscribers (a store set inside another component's render). The cancel now runs in the same microtask as the `bindings` bump, and asks `unheld(old)` again there (a retain may have come in). Test: no notification inside `bind`, and none if the old feed was held again meanwhile.
2. **Important, fixed.** `hidden` is Inkbunny's own filter for the viewer, not only a member's ratings; a guest has no settings. Member: "Hidden by your Inkbunny settings" / "Change them on Inkbunny to see it." Guest: "Inkbunny hides this post from guests" / "Sign in to see it." with the compact Sign in and Open on Inkbunny; in feeds a guest's counts as needing a sign-in (`stats.hidden`), a member's with the ratings. Still the builder's reading for the owner (DECISIONS).
3. **Fixed.** A Cloudflare challenge is usually a 403 with an HTML body (or a `cf-mitigated` header): now status 0 before the 401/403 check, so `session.verify` keeps the saved key. A 403 with a JSON body still refuses it. Tests in `lane.test.ts` and `stores.test.ts`.
4. **Fixed.** One test each for PostQueue, IbQueue and MergedQueue: cancel mid-refill, loading clears, the next `ensure` loads posts.
5. **Nits, fixed.** `what` in `ibBlockedWords` is used (the guest words), so it stays and only the `void` went; the redundant `!files.original.url` guards in `ibFound`, `useViewedPost` and the queue are gone (`adaptPage` nulls every URL when `why` is set); OBLIGATIONS O6.7 now says hidden is its own state.

## Follow-ups batch 2 (build log)
Four STATE follow-ups, from 7b26fd2, one commit each. Each fix has a test that failed before it (checked by running the test on the code without the fix).
1. `bigStorage.open` timeout. Before: all four of the new `bigStorage-open.test.ts` cases that need the fix failed (`available`/`get`/`set` stayed pending; no `OPEN_TIMEOUT_MS`). A hand-made `indexedDB` stands in (no `fake-indexeddb` in the repo, none added).
2. Late match and the page push. Before: `ib-bridge-wiring.test.ts` › "is applied once the page's posts are pushed" failed (the blacklisted twin stayed in the feed). The test settles the bridge in the same synchronous timer run as the cap, which puts the answer in the cap's own microtask turn.
3. `setSeeds`. Before: the three new `rec-seeds.test.ts` cases failed (changed tags and a changed rating were ignored; a reorder triggered a sync).
4. Worker exports: no change needed; typecheck, 40 tests and `wrangler deploy --dry-run` (output in the scratchpad, not deployed) pass.
Checks are in the final report of the run.

## Follow-ups batch 2, review round 1
1. **Important, fixed.** `land()` ran for a cancelled refill and cleared the next refill's `landing`. Each refill's signal now owns `landing`; only it lands, a cancelled one drops its late matches, and `cancel()` clears `landing` and `late`. Test: `ib-bridge-wiring.test.ts` › "cancel then ensure while the old refill still bridges" (failed before: the blacklisted twin stayed).
2. **Important, fixed.** With opens now able to fail, a failed `bigStorage.get` read as "nothing stored" and the sync wrote over the real record. `rec.ts` reads the kept features, negatives and fit with `getChecked`; a failed read skips learning and the write. `OPEN_TIMEOUT_MS` is now 10 s (a large database on a phone opens slowly; the 4 s in the DECISIONS note is superseded). Test: `rec-seeds.test.ts` › "a failed read of the kept data never leads to an overwrite" (failed before: features, negatives and fit were written).
3. **Nit, fixed.** After a timeout, calls fail at once for `OPEN_BACKOFF_MS` (30 s) and make no new `indexedDB.open`. Test: `bigStorage-open.test.ts` › "after a timeout" (fails with the backoff check removed).
4. **Nit, left.** `seeds.ts` unchanged; the old side's signature is not cached (seed lists are small, and it runs only when seeds change).
