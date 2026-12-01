# Questions

## Q1–Q4 — answered 2026-11-29 (the Phase 1 batch, asked early)

| id | Question | Answer |
|---|---|---|
| Q1 | First sign-in with 1,911 unread: what counts as New? | **Last 7 days are New**; older sits below the caught-up divider. |
| Q2 | The Worker's address | **`workers.dev` for now.** The owner prefers a subdomain of their own domain later (a follow-up: move or forward to a new domain; needs the domain's DNS on Cloudflare). Keep the Worker origin in one env var so the switch is config only. |
| Q3 | Where Inkbunny sign-in lives | **Its own row in Settings** (not under e621 in Account). |
| Q4 | Allowed origins | **Production, localhost 3630/3640, Vercel previews of this project, and the LAN.** The phone opens the Mac's server, so the LAN origin is the Mac's (192.168.1.21 on 2026-11-29). It can change with DHCP, so allow any private IPv4 origin on port 3640 (`LAN_ORIGIN_RE`, e.g. `^http://(192\.168|10|172\.(1[6-9]|2\d|3[01]))\.[\d.]+:3640$`). Check it with `ipconfig getifaddr en0` at Phase 6. |

## Q7 — answered 2026-11-29

| id | Question | Answer |
|---|---|---|
| Q7 | Round 4 (the last GOAL allows) found two material problems, both fixed with tests: close the Worker review, or run a fifth round? | **Close it** (owner, in chat: "Yes to both", which also approved the first deploy). |

## Q8 — answered 2026-11-29

| id | Question | Answer |
|---|---|---|
| Q8 | Inkbunny ends any session used through the Cloudflare Worker: where do the API and website routes run? (Options: a Vercel Function in this app, tested from a preview first; pause Inkbunny; something of the owner's own.) | **Try a Vercel Function** (owner, in chat). Test from a preview first; pictures stay on the Worker. DECISIONS 2026-11-29 Q8. |

## Open

- **Q10 (asked by S2b, ENGINEERING §3's rule; not blocking the build)**: does the 200 KB first-load budget cover a
  user who has Inkbunny on and a kept sign-in? Measured on a production build with the Worker set, a cold
  `/following` with Inkbunny on and signed in loads the Inkbunny core and its inbox screen as well: **about
  245 KB** transferred (the e621-only load is 198 KB, 2 KB of it S2b's own rows). The core is ~47 KB (client,
  queue, adapt, every Inkbunny screen S1 built, the sign-in sheet, the inbox screen), loaded only for users who
  turned Inkbunny on, and idle-prefetched for them. It cannot fit under 200 KB without dropping features.
  Options: (1) the budget is for everyone else; Inkbunny-on users pay for the Inkbunny chunk (recommended: nothing
  e621-only gets slower, and the e621-only load is still measured ≤ 200); (2) split the core so Following loads
  only what the inbox needs (client, queue, adapt, the inbox screen: ~25 KB?), one more lazy chunk whose name list
  costs the first load ~0.5 KB, and measure again; (3) raise the budget for Inkbunny-on to a number the owner picks.
  Until answered, `e2e/budgets.spec.ts` logs the Inkbunny-on number and asserts only a ceiling (260 KB) so it can't
  grow unnoticed.

- **Q9 (not blocking tonight; before production)**: where the app's rate limits live. Vercel has no
  Rate Limiting binding, so the port counts in memory per function instance (PLAN §3b): fine for one
  user, weak against someone hammering sign-ins (Inkbunny's own sign-in slowdown also applies).
  Each instance counts on its own, so the real limits grow with how many instances Vercel runs (port
  review round 1).
  Options: (1) accept in-memory for now; (2) a Vercel WAF rate-limit rule on `/ib/api/login.php` and
  `/ib/web/*` (a project Firewall setting the owner adds); (3) a shared store from the Vercel
  Marketplace (e.g. Upstash Redis) behind the same interface. Recommendation: (2) for sign-ins, with
  the in-memory limiters kept as a second layer.
  **Answered 2026-12-01 (owner: "Let's do it", then "can you set those?"): option (2).** A Vercel Firewall
  custom rule, "Inkbunny sign-in" (`rule_inkbunny_sign_in_1h1cFs`, live, config version 1): `POST` to
  `/ib/api/login.php` or `/ib/web/login`, at most 10 a minute per IP, fixed window, answered 429. Vercel counts
  per region, so a client spread over regions can get a few times that. The in-memory limiters stay as the second
  layer. Production env set the same day: `IB_ON=1`, `NEXT_PUBLIC_IB_WORKER` (the Worker's origin); `IB_JAR_KEY`
  was already there. They apply from the next production deploy (the merge).

- Q5 (follow-up, not blocking): move the Worker to a subdomain of the owner's domain. It would also allow
  a Cloudflare WAF rate rule in front of the Worker, which `workers.dev` can't have (REVIEWS round 1 #18).
- Q6 (proposal, not blocking, outside this goal): drop `'unsafe-inline'` from the app's `script-src`
  (a nonce or hash CSP). The Inkbunny sid joins e621's key in browser storage; sealing protects the
  website session, not the sid. Recommendation: a later, separate change; it touches Next's bootstrap
  (DECISIONS slice 8 chose `'unsafe-inline'` to keep pages static).
- **Q10 update (S4b, for the owner)**: with both accounts signed in, Both is the default, so a cold /following now loads the Both screen too: 262.2 KB (was 258.3 KB for Inkbunny alone). The test's ceiling moved from 260 to 265 KB so it still catches growth; e621-only is 199.3 KB. The answer to Q10 (does 200 KB cover an Inkbunny-on user?) is still yours.
- **Q10 update (S5 arrival follow-up, owner 2026-12-01): the e621-only first-load budget is 210 KB, not 200.** `e2e/budgets.spec.ts` asserts 210 for e621-only; the Inkbunny-on ceiling stays 228 KB. Q10's question (does the budget cover an Inkbunny-on user?) stays as the S5 entries left it.

## Q11: Tier 3, watch / unwatch artists from the app (proposal; not blocking; outside the goal)

PLAN §4 left this for the end: "Tier 3, not in this goal: watch/unwatch from the app. Propose it in QUESTIONS.md."

**What it would do.** On an Inkbunny artist page, the quiet **Watch on Inkbunny ↗** pill (UX §3, which today
only opens their Inkbunny page) becomes a real **Watch** pill, like e621's Follow, with Undo. An artist you
watch shows **Watching** and can be unwatched there, from Artists › Following, and from a post's ⋯ menu. The
watched list (`ibWatches`) updates at once, and Following's inbox picks the artist's new posts up the next time
it is asked. Cards would get the same pill e621's cards have for artists you don't follow.

**What it needs from Inkbunny.**
- *Known*: reading the list. `api_watchlist` is read-only and the app already uses it (`src/state/ibWatches.ts`).
  The API has no call that adds or removes a watch (PLAN §1: "Read-only API"), so this is a website write, like
  the heart: through `/ib/web/*`, with the sealed website session (ENGINEERING §1; PLAN §3, §7.4), on the same
  serial `webQueue`.
- *Unknown, to measure on a real account before any code*: the website form behind the Watch and Unwatch
  buttons: its URL, method, fields, and any token the page embeds; what it answers on success, for a user who
  can't be watched, and when already watched; whether the `/s/1` "still signed in" check that decides `refused`
  for the heart applies here too; and whether a watch needs the user's number (the app has it from
  `api_login` and from `api_username_autosuggest`) or the name. Also unknown: whether a watch carries options
  (such as which kinds of post to be told of), which would need a choice (default: the plain watch).
- A new route in the server's allowlist (`src/server/ib/`), its fixtures and mock (`e2e/ib-mock.ts`), and
  OBLIGATIONS rows; the same review rounds as the heart's (code, attacker, security).

**Risks.**
- **It writes to the user's account.** A watch changes whose work lands in the inbox they read every day, so a
  wrong tap or a bug changes their feed. An unwatch drops an artist from the inbox with no copy kept here, and
  an unwatch then watch might not restore options the app can't see. Mitigation: Undo, a confirm on Unwatch, and
  reading the list back after every write to show the true state.
- **Website scraping.** The form is not an API: Inkbunny can change it (the app's `changed` result, "Reading
  only"). Hearts already live with that.
- **The rate lane.** Writes would go through `webQueue` (apart from the 1 request a second read lane), but
  Inkbunny sees one account and one IP: a burst of watches, for instance "watch everyone" from a list, would
  look like abuse. Cap it: one write at a time, a pause between them, no bulk action in a first version.
- **Public and notifying.** Watching may tell the artist. The heart's rule applies (UX §9: no extra toast, since
  Inkbunny users know), but Sources should say so once.
- **Sessions.** An expired website session mid-write needs the same signed-out and Reading only paths as hearts.

**Recommendation.** Not now. The inbox already follows everyone the user watches, and watching is one tap away
on Inkbunny itself ("Watch on Inkbunny ↗" is a working path). The write path has a real cost (a new scraped form,
a new review round, account risk) for a small gain. If the owner wants it: first a measuring session on the real
site, as the heart's was (TESTING); then watch only (no unwatch) in the first build, one at a time, with Undo, and
Sources saying that watching is public.

**Owner's decision:** 2026-12-01, asked "Should I build a Watch button in the app?": "Yes, start measuring". First the measuring step: the owner reads the website's Watch (and Unwatch) request in their own browser's DevTools and reports its URL, method and field names (never token or session values); then a build plan per the recommendation above.

**Measured (2026-12-01, the owner's DevTools, Payload tab).** Pressing Watch on an artist's page sends a form to
`watchuser_process.php` with three fields: `token` (the page's own form token, the same `<input name="token">`
the heart already reads), `mode` = `add`, and `user_id` (the artist's numeric id). The same page also sends
`suggestedmembers_process.php` (`token`, `user_id`): the page refreshing its own "suggested members" box, not part
of the watch. No token or id values are recorded here.

**Measured (2026-12-01, the owner's "Copy as cURL" of a whole session: watch, change options, unwatch).**
- Every call is a `POST` to `https://inkbunny.net/<script>.php`, `content-type: application/x-www-form-urlencoded`,
  `accept: application/json`, `X-Requested-With: XMLHttpRequest`, the artist's page as Referer, the website
  session cookie. They are the page's own background calls (the page answers in JSON, not a redirect).
- `watchuser_process.php`:
  - **Watch**: `token`, `mode=add`, `user_id`.
  - **Unwatch**: `token`, `mode=remove`, `user_id`.
  - **Notice options** (after a watch, the page shows three toggles): `token`, `mode=change`, `submissions`,
    `journals`, `streams`, `user_id`. Each option is `yes`, `no` or empty; one toggle sends one of them set and
    the other two empty. A plain watch sends no options (Inkbunny's defaults apply), which is the app's default.
- `suggestedmembers_process.php`: `token`, `user_id`, sent right after a watch; it fills the page's "suggested
  members" box (artists like the one just watched).
- The form token has the same value on every page and call of the session (artist page, `background.php`, both
  scripts): it is the session's, as for the heart, so one GET of any member page gives it.
- Inkbunny's own scripts (`/js82/widgets/watch.js`, `/js82/suggestedmembers.js`) answer 403 to a cookie-less
  fetch, so the answers came from the owner's Response tab (below).

**Measured (2026-12-01, the owner's Response tab).**
- Both answers are JSON wrapped in a comment, the old guard against JSON hijacking: the body is
  `/*-secure-\n<json>\n*/`. The server strips exactly that wrapper and parses; anything else is `changed`.
- `watchuser_process.php` (Watch): `{"success":"yes"}`. Nothing else. The refusal shape is not seen yet;
  anything but `"success":"yes"` is treated as not done, and the watch list is read back to show the truth.
- `suggestedmembers_process.php`: `{"success":"yes","results":"<html>"}`. `results` is a ready-made HTML
  fragment, six members in the owner's sample, each a `<div>` holding
  `<a href='https://inkbunny.net/<name>'><img src='https://sf.ib.metapix.net/usericons/large/<n>/<file>' alt='<name>' …></a>`
  and the name again as text. No user ids, no other fields. The app never shows this HTML: the server pulls out
  each member's name (`[A-Za-z0-9_]`, the `IB_NAME` rule) and icon URL (only `*.ib.metapix.net/usericons/…`,
  the hosts `adapt.ts` already proxies) and drops the rest; a fragment with no such pairs is an empty list.

**Build plan (for the owner's yes).** One slice, "W", built like the heart (S2c), two review rounds (code, attacker).
1. **Server** (`src/server/ib/web.ts`, `handler.ts`): `POST /ib/web/watch` with `{ session, userId, mode: "add" | "remove" }`
   (no `change`: Inkbunny's notice defaults stand) and `POST /ib/web/suggested` with `{ session, userId }`. Each
   GETs the artist's page once for the token (or reuses the heart's token read), then POSTs with the measured
   headers. Answers: `ok`, `refused` (signed out: the `/s/1` check, as the heart), `robot`, `changed`, `busy`;
   suggested answers `{ members: [{ name, icon }] }`, at most 12. Allowlisted like `/web/fav`; Origin rules unchanged.
2. **Client** (`src/lib/ib/web.ts`, `webQueue`): `watch(userId, mode)` and `suggested(userId)` on the same serial
   queue as hearts (one website write at a time); the session rotation and "Reading only" paths as the heart's.
   `ibWatches` adds or drops the artist at once and re-reads `api_watchlist` after each write.
3. **UI, needs the design session** (the owner picks): the artist page's "Watch on Inkbunny ↗" becomes **Watch**
   / **Watching** (Undo in the toast; Unwatch from Watching asks first); after a watch, a row "Inkbunny suggests"
   under the artist head: up to six round icons with names, each opening that artist's page in the app, each
   with its own small Watch. Reading only or signed out: the pill stays "Watch on Inkbunny ↗".
4. **Rules**: Sources says once that a watch is public on Inkbunny; no bulk watch; one write at a time; the
   suggestion call only right after a watch made in the app (as the website does), never on page open.
5. **Tests**: unit tests on the wrapper strip, the fragment parse (the owner's sample turned into a fixture with
   made-up names and icons: no real account names in commits), a fragment with a `<script>` or an off-host icon;
   route tests; `e2e/ib-mock.ts` gets both scripts; e2e for watch, Undo, unwatch's confirm, the suggested row,
   Reading only. OBLIGATIONS rows for both routes.
6. **Owner checks**: one real watch and unwatch on an artist the owner picks; the suggested row against the website's.

**Owner's wish (2026-12-01):** "Would be fun to have the recommended artist thing work as well whn we watch an
artist": after a watch from the app, show Inkbunny's suggested members (from `suggestedmembers_process.php`) as
a row of artists to watch or open, as the website does. Part of the build plan, after the answer's shape is known.

**Owner's decision (2026-12-01):** asked "Build Watch and suggested artists now?": "Design it first". The design
session draws the Watch / Watching pill, Unwatch's confirm and the "Inkbunny suggests" row before any code; the
server and client steps (1, 2, 4, 5 above) wait with it.
