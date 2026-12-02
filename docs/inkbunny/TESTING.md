# Testing

Manual checks and their results. Screenshots go in `docs/inkbunny/shots/` (placeholder art only).

## Gate 0 — the Worker, live (guest only unless marked)

Worker URL: `https://elicks21-ib.oreothehyena.workers.dev` (`<W>` below; first deploy 2026-11-29, version 2669b52f). Run from the repo root. No real art is saved anywhere:
`curl` output goes to `/dev/null` and only status lines and headers are recorded.

| # | Check | Command / how | Expect | Result |
|---|---|---|---|---|
| G1 | Guest sid (P2) | `curl -s -X POST -H 'Origin: https://e621.cumdump.dog' -F username=guest -F password= <W>/api/login.php` | JSON with `sid` | **flaky → fix pending**: 6 of 13 Worker sign-ins came back `200` with an empty body; direct from home 4 of 4 fine. Fix: retry an empty 200 (see below) |
| G2 | Adult on for guest | `api_userrating` with `tag[2]..tag[5]=yes` and the sid | no error | after the fix (runs failed on the empty 200s) |
| G3 | Search through it | `api_search` with the sid, `submissions_per_page=5` | 5 results | partly: 1 result + `api_submissions` through the Worker passed; other runs hit the empty 200 |
| G4 | Made-up sid | `api_search` with `sid=notreal` | `error_code` 2 | **pass** |
| G5 | File hosts | every `file_url_*`, `thumbnail_url_*`, `user_icon_url_*` in G3's results is on `sf.ib.metapix.net` | one host (else widen the image route) | **pass** in search results (`sf.ib.metapix.net`); but full files **302 to `tx1.ib.metapix.net`**, so the image route follows redirects to `*.ib.metapix.net` (fix pending deploy). Thumbnail fields may be `thumbnail_url_*_noncustom` (P5 adapter) |
| G6 | Thumbnail, screen, full (P4) | `curl -s -o /dev/null -D - -H 'Origin: …' <W>/img/<path>` for each | 200, image content type | screen **pass** (200 image/jpeg); full **502** (the redirect above, fix pending); thumbnail not in that sample |
| G7 | Range | same with `-H 'Range: bytes=0-99'` | 206, `Content-Range` | **pass** (screen) |
| G8 | Revalidation | same with `If-None-Match: <etag>` | 304 | **pass** (screen) |
| G9 | Compression | response headers of G6: `Content-Encoding` absent, `Content-Length` = bytes received | match | **pass**: no `Content-Encoding`, length header = bytes (screen) |
| G10 | One video (P4, P5) | a guest-visible video submission: `mimetype`, file fields; plays and seeks in the browser pane | plays, seeks | |
| G11 | CORS from the app | browser pane on `localhost:3630`: `fetch(<W>/api/login.php)` reads the sid | reads | |
| G12 | CORS refused | same fetch with a disallowed Origin (curl) | no `Access-Control-Allow-Origin`, 403 | **pass** |
| G13 | Hotlink refused | `curl -H 'Referer: https://example.com/' <W>/img/<path>` | 403 | **pass** |
| G14 | Off-list script | `POST <W>/api/delsubmission.php` | 404 | **pass** |
| G15 | GET refused | `curl <W>/api/login.php` | 405 | **pass** |
| G16 | Login limit | 12 quick guest logins | the 11th or later 429 (approximate, per location) | |
| G17 | Smuggled field | `POST <W>/api/login.php` with `username=guest&username=x&password=` | 400, nothing sent on | **pass** |

### Second deploy (version 9bb4db01, 2026-11-29): the live-fix code, and a blocker

Run paced (≥ 1.2 s), statuses and error codes only, every guest sid logged out after.

- G12–G15, G17: pass again (403 foreign origin, 403 foreign Referer, 404 unknown script, 405 GET, 400 duplicate field).
- G1 sign-in: first run 503 after 10.4 s, four of five tries likewise. **Cause: Inkbunny, not the Worker.**
  Direct from home, the first guest sign-in took 0.5 s and the next three about 18 s each: Inkbunny
  slows repeated sign-ins. The Worker's 10 s header limit cuts such a sign-in off as `busy` (follow-up:
  a longer limit for sign-ins at the next Worker change). After 5 minutes' rest, G1 passed.
- G2/G3: **blocked.** A sid the deployed Worker got is refused (`error_code 2`, "Invalid Session ID")
  on its first use through it. Isolated in four paced runs:
  1. sid from home → search from home: fine → the same sid through the deployed Worker: error 2.
  2. The same code run locally (`wrangler dev`, so requests leave from home): sign-in and search fine;
     then the same sid through the deployed Worker: error 2, **and from home afterwards: error 2 too** —
     one use through Cloudflare ends the session.
  3. From home, IPv4 → IPv6 → IPv4 with one sid: fine throughout. An IP change alone doesn't end it.
  4. inkbunny.net is plain nginx at OVH (not behind Cloudflare). Its API docs say nothing about
     sessions and IPs, beyond an optional "Allowed IP Range" account setting.

  So Inkbunny treats requests from Cloudflare Workers (a shared egress pool, and Cloudflare adds a
  `CF-Worker` header to every Worker subrequest) differently: it ends their sessions. The empty 200s
  (~4 in 10) and the slowed sign-ins fit the same picture. The first deploy's run (a Worker sid that
  worked from home and back) suggests this may have started during today's checks. Not worked around:
  QUESTIONS Q8. G4–G11 and G16 wait on Q8; the owner's dev-page sign-in (O1–O7) too.
- Pictures (G6–G9) need no sid and passed on the first deploy (screen files); the full-file fix is
  covered by tests, not yet live.
- Found by the way: `wrangler dev` refuses `worker/src/index.ts` as an entry (its named exports for the
  tests are not handlers); production accepts it. Follow-up: move the exports to a module of their own.

### Q8 test: a Vercel Function (`/dev/ib-probe`, 2026-11-29)

One guest sign-in, three searches 1.5 s apart with that sid, one website page, sign-out. Statuses and
error codes only.

| Where | Sign-in | Searches 1–3 | Website `/s/1` (no cookie) | Sign-out |
|---|---|---|---|---|
| Local dev (from home), control | 200, 0.50 s, sid | all fine (no error, 2 results), 0.28–0.38 s | 302, 0.16 s | fine |
| **Preview deploy, Vercel `iad1`** (fab2da3) | **200, 0.36 s, sid** | **all fine (no error, 2 results), 0.18–0.19 s** | 302, 0.10 s | **fine** |

Through the Cloudflare Worker the same sid would have died on first use. From Vercel, Inkbunny keeps
the session, with no empty answers or slow sign-in in this run. One run, so the port keeps the empty-200
retry and checks again live. Outcome: the API and website routes move to Vercel (DECISIONS Q8).

### Preview guest run: the app's `/ib` routes from Vercel (4129bee, 2026-11-30)

The dev page's "Guest checks" button on preview `e621slideshow-mzt2980o1` (Vercel, behind Vercel
Authentication), pressed once by the agent. Paced 1.2 s, guest sid only, signed out at the end. Result
text only.

| # | Result |
|---|---|
| G1 guest sid (P2) | **pass**: yes, 945 ms |
| G2 adult on | **pass**: HTTP 200, no error |
| G3 search, 5 per page | **pass**: HTTP 200, no error, 5 results |
| G4 made-up sid | **pass**: `error_code` 2 |
| G5 file hosts | **`va.ib.metapix.net`** only (from home earlier: `sf.`; full files redirect to `tx1.`) |
| guest sign-out | **pass**: `success` |

- The Origin check holds on a Vercel preview: a same-origin fetch got through (no 403; REVIEWS port
  round 2 #7 settled for previews; LAN still unchecked).
- File hosts are regional mirrors: Inkbunny names the one near the asker. The Worker fetches every
  `/img/<path>` from `sf.` and follows redirects within `*.ib.metapix.net`, so the P5 adapter must keep
  only the path and accept any `*.ib.metapix.net` host. Whether `sf.` serves every path a `va.` URL
  names is not yet checked live: do it in the next G6 run.

## Gate 0 — owner, on the dev page (`/dev/ib-check`)

On a Vercel preview of this branch (so the requests leave from Vercel, as in production; Q8), with
`IB_JAR_KEY` set for Preview. The owner types; the agent reads only the page's visible result text.

| # | Check | Expect | Result |
|---|---|---|---|
| O1 | API sid obtained | yes | **pass** (2026-11-30, preview mzt2980o1) |
| O2 | Website session obtained | yes (or robot check → DECISIONS fallback) | first try `off`: `IB_JAR_KEY` wasn't set on Vercel yet (as designed: fails closed before the password leaves). Second try (preview j12x6vpch, key set): **`changed`**. The sign-in form from home matches the code (one token, username, password, no robot widget), so the post-sign-in page failed `signedIn`. Suspect: `signedIn` and `logoutLink` need an `href` to `logout_process.php` (REVIEWS Gate 0 round 3 #3), never checked on a real signed-in page; e6-sync matches the bare name and signs out by POSTing the token, which suggests a form, not a link. To settle: look at a signed-in page's sign-out control Third try (preview 5rjxp8ji4, after the marker fix fda80b5/eb402ac): **pass** |
| O3 | Robot check | no | **pass**: none on any of the three tries |
| O4 | Fav a submission the owner picks | ok | **pass** (owner, 2026-11-30) |
| O5 | Unfav it | ok; owner confirms on inkbunny.net | **pass**: ok, and the owner saw the heart come and go on inkbunny.net |
| O6 | Inbox: first 5 items' field names and time format (P7) | an inbox time field, or the P7 fallback | **pass**: `api_search` with `unread_submissions=yes` gives `unread_datetime` (`YYYY-MM-DD hh:mm:ss.ffffff+00`, fraction 4–6 digits) and `unread_datetime_usertime` (`DD Mon YYYY hh:mm CET`, the account's zone) on every item; `updated` is null. `api_submissions` has no unread time. 5 of 5 items |
| O7 | Sign out | website sign-out `ok`, API sign-out `yes`; on inkbunny.net the session is gone | **pass**: website `ok` (the token post, then a page whose marker says no), API `success`, nothing held |

### Third deploy (version 6d3e1003, 2026-11-30): pictures only

The owner said "Yes, deploy both": `npx wrangler deploy` (b5a2ded, 7.57 KiB; bindings `ALL_LIMIT` and the
four vars), then `npx wrangler secret delete JAR_KEY`; `wrangler secret list` is now `[]`. Live checks,
paced over 1 s, from home: one guest `api_search` (1 result) for real paths, nothing saved.

| Check | Result |
|---|---|
| Thumbnail, HEAD, `Origin` = production | **pass**: 200 `image/jpeg`, `Access-Control-Allow-Origin` echoed |
| Full file, 1 byte, `Referer` = production (goes through the storage redirect) | **pass**: 206 `bytes 0-0/2169941`, Inkbunny's `max-age` kept |
| Hotlink (`Referer` elsewhere) | **pass**: 403 |
| Old `POST /api/search.php`, `POST /web/login` | **pass**: 404 both |

## S1 Guest — manual checks (2026-11-30, c439637)

**Against the mock:** every guest screen, at 375×812 and 1280, through `e2e/ib-shots.spec.ts` (32 screens per
size; the browser pane can't install Playwright's route mocks, so the mock run is the shot spec). Reviewed in
four UX and design rounds (REVIEWS "S1 UX and design round 1"–"round 4").

**Against the real site as a guest**, in the browser pane on `pnpm dev` (localhost:3630, the app's `/ib`
routes, pictures through the deployed Worker). Gently: four page loads, a few seconds apart.

| Check | Size | Result |
|---|---|---|
| Cold `/ib-artist/inkbunny` with Inkbunny off | 375 | pass: avatar, "4 submissions", Gallery · Scraps · Favorites, chips, cards with pictures, footnote "Inkbunny · 5y · #id", heart count |
| Cold `/ib-post/<id>` with Inkbunny off | 375 | pass: picture, title first in the info panel, BBCode description, "Show Inkbunny in the app" switch row |
| The switch turns Inkbunny on; Search › Inkbunny | 375 | pass: the site switch appears, "Inkbunny matches keywords loosely", Popular this week with real posts and pictures |
| The same post page | 1280 | pass: two columns (picture left, title and description right), sidebar, no switch row once on |

Noted, by design: `/search?site=ib` with no `text` opens the saved site (ENGINEERING §5: `site=ib` means
Inkbunny's results only with text).

## S2a: sign-in, sessions and sign-out (owner's live walk, after the merge)

Against the e2e mock everything below passes (OBLIGATIONS OS2a.*, O3.2, O3.3, OD.3). What only the real Inkbunny can answer is the owner's to walk on a
Vercel preview (the owner types; nobody reads the sign-in form, the network or the console on that tab; GOAL §2). Results go in this table.

| # | Check | Expect | Result |
|---|---|---|---|
| L1 | Settings › Sources (phone: the row after Content; computer: its group); turn Inkbunny on | the account group shows "Sign in to Inkbunny" | |
| L2 | Sign in with the real name and password, Remember on | the sheet closes; one toast "Signed in to Inkbunny as <name>"; the row reads "<name> · Signed in" (a "Reading only" toast instead means the website step failed: say which words) | |
| L3 | The sheet's link "First turn on Enable API Access…" | opens Inkbunny's account page where that setting is (the URL `https://inkbunny.net/account.php` is a guess: if it isn't the right page, tell me which is) | |
| L4 | A name with other characters than letters, digits and underscore (if yours has one) | signs in; if "Check the username and password" shows without a request, say the name | |
| L5 | Reload the page | still signed in (Remember) | |
| L6 | Open an artist that hides their work from guests (`/ib-artist/<name>`) and a guest-blocked post | before: the compact Sign in opens the sheet; after signing in: the work shows | |
| L7 | Sign out (Settings › Sources › Sign out › Sign out) | the row returns to "Sign in to Inkbunny"; on inkbunny.net the sessions are gone (P3's logout check again) | |
| L8 | Sign in with Remember off, reload | signed out after the reload | |
| L9 | A wrong password | the three-cause line (password, Enable API Access, Allowed IP Range) | |
| L10 | Leave it signed in a day, then open any Inkbunny screen (P3's day-long half, O3.4) | still signed in, or "Inkbunny signed you out" with Sign in again (say which, and after how long) | |
| L11 | Sign in, then on inkbunny.net log out everywhere, then open an Inkbunny feed in the app | "Inkbunny signed you out" once, with Sign in again | |

Not in S2a (so not to check): the inbox, watched artists, your favorites, the heart.

## S2b: the Following inbox (owner's live walk, after the merge)

Against the e2e mock everything below passes (OBLIGATIONS O7.1 to O7.5, OS2b.*). What only the real Inkbunny can answer is the owner's to walk once signed in
(on a Vercel preview or locally, with the owner typing the sign-in; I read only what the screen shows, GOAL §2). Results go in this table. Look at the order and the
times, not the art.

| # | Check | Expect | Result |
|---|---|---|---|
| F1 | Signed in to Inkbunny (and signed out of e621, or with the chip on Inkbunny), open Following | the inbox in Inkbunny's colours: the posts Inkbunny's "New Submissions" shows, newest added first. Compare the first ten with inkbunny.net/submissionsviewall.php?mode=unreadsubs (or the New Submissions page): same submissions, same order | |
| F2 | First time signed in on this device, with many unread | the last 7 days carry the gold "New" dot; "N new since your last visit" (or "N+") under the title; the "You're caught up" divider where the 7 days end, with "Older unread posts from Inkbunny are below." under it; say N and about how many days of unread you have | |
| F3 | A post whose pictures you changed or added to on Inkbunny, or one you know re-entered the inbox | "Updated" in gold where "New" sits (if you have none to hand, say so: the rule is "last file update later than the post time, to the second") | |
| F4 | Scroll a screen past the divider and stop for a moment | the toast "Marked as seen on this device"; the count line reads "All caught up"; the dots and divider stay; the footnote under the divider reads "Inkbunny still shows them as unread" | |
| F5 | Reload (same session) | the same dots and divider, nothing unseen | |
| F6 | Close the tab, come back after 12 hours (or the next day) | nothing is New until Inkbunny adds something: the marker, not the 7 days, is the threshold now | |
| F7 | Add a new unread submission on Inkbunny (watch someone who posts, or wait), come back to Following | the "N new posts" pill after you return to the tab; tapping it starts the feed over with the new post on top, dotted | |
| F8 | Page down past the first hundred (the second page loads); leave it a few minutes and keep going | no post twice; if Inkbunny's search expires mid-way you see nothing odd (no repeats, no jump) | |
| F9 | Sign in to e621 as well | Following shows the chip e621 · Inkbunny; the pick stays across a reload; Both is the next slice | |
| F10 | Sign out of Inkbunny (Settings › Sources) and open Following | no inbox; e621's own Following (or its landing) with the row "Sign in to Inkbunny to see its new posts" / "Or sign in to Inkbunny"; "Not now" hides it for 30 days; signing back in keeps your marker (no 7-days again) | |

Not in S2b (so not to check): watched artists, your Inkbunny favorites, the heart, hiding favorited, the count of artists you watch, the Both feed.


### S2a owner walk, first try (2026-11-30, localhost:3630 on 8cd51f1)

| # | Result |
|---|---|
| L1–L2 | **fail**: "Something went wrong. Try again." twice. The server saw two `POST /ib/api/login.php` → 200 and no website step, so the app refused Inkbunny's answer. Cause: a member's sid is longer than the 64 characters the app allowed (Inkbunny's documented example sid is 86 letters and digits; guest sids are shorter, which is why guest mode worked). Fixed: `IB_SID` allows 1–256 word characters, in the guest and member sign-in and in the kept sign-in; the e2e mock's member sid is now 86 characters, and the sign-in e2e fails with the old limit. The two sids Inkbunny made then were never used and expire on their own. |
| L3–L11, F1–F10 | not yet (retry after the fix) |

### S2a owner walk, second and third tries (2026-11-30, localhost:3630)

| # | Result |
|---|---|
| L1–L2, 6f95bd8 | **fail** again: "Something went wrong. Try again.", one `POST /ib/api/login.php` → 200, no website step. Cause: an Inkbunny sid is a PHP session id (letters, digits, `-`, `,`) and most have a comma, which `IB_SID` refused. Fixed in 0f6cbfd (`[\w,-]`), and a sign-in error other than 0 now shows Inkbunny's code. |
| L1–L2, 0f6cbfd | **pass**: the row reads "SmellyYeen · Signed in", no Reading only (both sessions made). |
| L4 | n/a: the owner's name is letters only. |

## S2c: the heart, watched artists and your Inkbunny favorites (owner's live walk, after the merge)

The owner presses the real hearts; nothing in the build or its tests ever does. Sign in with Remember on, on a real build with the Worker and `IB_JAR_KEY` set.
Use a submission you don't mind favoriting publicly (Inkbunny favorites are public) and un-favorite it at the end.

- [ ] **H1 Heart.** On an Inkbunny card tap the pill: it fills, the count goes up by one, no toast. On Inkbunny the submission shows as favorited. A second tap un-favorites (count back, and gone on Inkbunny). Try the same from the player (the heart and the F key) and the viewer.
- [ ] **H2 Pages.** A multi-page submission: favoriting page 3 lights the heart on page 1 and on the card.
- [ ] **H3 Reload.** After reload the heart is still filled (Inkbunny's own `favorite` flag), and the count matches Inkbunny's.
- [ ] **H4 Rotated cookie.** Heart three different posts in a row, then sign out and sign in: no error at any step (the website session is resealed after each heart).
- [ ] **H5 Friends-only.** A friends-only submission you can see: the heart rolls back with "Only the artist's friends can favorite this" (only if you have one; else skip).
- [ ] **H6 Expired session.** (Hard to do by hand; the mock covers it.) If a heart ever says "Sign in to Inkbunny again to favorite", its Sign in does that heart after you sign in again, with one toast.
- [ ] **H7 Reading only.** Sign in with a wrong website path if you can; or in dev set `NEXT_PUBLIC_IB_WORKER` to a server with no `IB_JAR_KEY`: the pill becomes an outlined "Open on Inkbunny ↗" link keeping the count, and a tap opens the post in a new tab.
- [ ] **H8 Matched post.** A post that is also on e621 has one heart, Inkbunny's (Inkbunny's count); it favorites on Inkbunny only, and the e621 post stays as it was. (First try, 2026-11-30: two hearts, e621's and an outlined "Inkbunny" pill; the owner chose one, Inkbunny's: 4a72cbd.)
- [ ] **H9 Signed out.** Sign out of Inkbunny: hearts on Inkbunny posts offer "Sign in to Inkbunny to favorite"; the pills are back to what Inkbunny says for a guest.
- [ ] **W1 Watched artists.** Artists › Following lists the artists you watch on Inkbunny, each with an "Inkbunny" footnote, and "You watch N artists on Inkbunny" at the end; one opens its artist page. (Their avatars are the Bends mark until you've seen a post of theirs this visit.)
- [ ] **W2 Artist page.** An artist you watch says "· You watch them"; one you don't has "Watch on Inkbunny ↗", which opens their Inkbunny page.
- [ ] **W3 Empty inbox.** Once marked seen and nothing new: "None of the N artists you watch posted since you looked." (If you watch no one: "You don't watch anyone on Inkbunny yet" with a link to Inkbunny.)
- [ ] **F1 Favorites.** Favorites has an e621 · Inkbunny chip; Inkbunny's side lists your favorites newest-favorited first (compare with Inkbunny's own list), no stars shown. Un-favoriting a post and coming back removes it.
- [ ] **HF1 Hide favorited.** On the inbox, the chip hides the posts you have favorited on Inkbunny and shows them again when off.
- [ ] **Shape check to report back:** the real `api_watchlist` reply (does it carry `watches` with `user_id` and `username`?). The app reads those two; if the list is empty on a real account that watches people, that is the first thing to look at.

### S2b owner walk, first try (2026-11-30, localhost:3630 on 4b2dbb1)

| # | Result |
|---|---|
| F1 | **fail**: five of the newest (3996334, 3996210, 3996203, 3996181, 3996054) were missing, so the first post was 3995992. Cause: they are guest-blocked, and the app blocked on Inkbunny's `guest_block` flag, which a member gets too (with the files). Fixed in aec1a22. One video (3995381) read "Can't show this one": Inkbunny's screen URL for a video is a 404; fixed in 3b2b426 (the full file plays). |
| F1, after aec1a22 and 3b2b426 | **pass**: the five guest-blocked posts lead, in Inkbunny's order, and the video plays. |
| F2, F4 | **pass**: the gold New dots, and scrolling past marks them seen. |
| F3, F5–F10 | not yet |

### S2c owner walk, first try (2026-11-30, localhost:3630 on 9ca50d9)

| # | Result |
|---|---|
| H1, H3, H4 | **pass**: the heart fills with no toast, shows on inkbunny.net, survives a reload; three in a row, no error. |
| H8 | **pass** after 4a72cbd: one heart, Inkbunny's (the first try showed e621's heart plus an "Inkbunny" pill; the owner chose one heart). |
| W1, W2 | **pass**: Artists › Following lists the watched artists; an artist page says "You watch them". The real `api_watchlist` shape is the one the app reads. |
| F1, HF1 | **pass**: Inkbunny's favorites on the Favorites chip; hide favorited works on the inbox. |
| H2, H5–H7, H9, W3 | not yet |

### S2a/S2b/S2c owner walk, the sign-out set (2026-11-30, localhost:3630 on ef677f6)

| # | Result |
|---|---|
| L3 | **pass**: the sheet's link opens Inkbunny's account page with Enable API Access. |
| L5 | **pass** (reloads during the walk kept the sign-in). |
| L7, H9, F10 | **pass**: signed out, the row reads "Sign in to Inkbunny", Following has no inbox, a heart offers "Sign in to Inkbunny to favorite". |
| L8 | **pass**: Remember off, a reload signs you out. |
| L9 | **pass**: a wrong password reads the three-cause line. |
| Signing back in | **pass**: the marker kept, no 7 days of New again. |
| Still to do | L6 (guest-blocked before sign-in), L10/F6/F7 (a day later), L11 (log out everywhere on inkbunny.net), F3, F8, F9, H2, H5–H7, W3 |

## S3b — Inkbunny favorites into For You (owner checks, real accounts)

Everything below is proven against the mocks (OBLIGATIONS O-S3b.1–9). What only your accounts can show:

- [ ] **FY1 Seeds count.** With Inkbunny on, signed in on both sites (Remember on), open For You, then Tune. The sync line reads "Synced … · N more from Inkbunny" within about 15 seconds of opening the app (N is how many of your newest 500 Inkbunny favorites e621 holds by file hash; it can be far below 500). "N favorites read" is still e621's own count.
- [ ] **FY2 Update ranking.** A first ranking made before the favorites were read offers Update ranking when they land; after tapping it, tags typical of your Inkbunny favorites are among Tune's strongest.
- [ ] **FY3 Not recommended back.** The e621 posts of your Inkbunny favorites don't appear in For You.
- [ ] **FY4 A day.** Reload within a day: no new request for your Inkbunny favorites (the seeds are in the profile at once). The next day, one read again.
- [ ] **FY5 Off and out.** Turn Inkbunny off: Tune's "more from Inkbunny" goes after the sync and For You offers Update ranking. Sign out of Inkbunny: same, and the kept list is forgotten.
- [ ] **FY6 Footnote.** Settings › Sources shows "Your Inkbunny favorites that are also on e621 help For You." under your account row, with Inkbunny on and signed in; not as a guest or with Inkbunny off.
- [ ] **FY7 Pace.** (Optional) watch the network panel on a cold read: Inkbunny calls one a second at most, e621 `md5:` requests of up to 100 hashes, nothing else.
- [ ] **Report back:** how many of your favorites matched (FY1's N) against how many Inkbunny favorites you have; whether For You's taste moved the way you expect. The owner's OK is needed before `large`/`small` hashes are measured on real e621 (STATE follow-up), which could raise N.

## S4: Both (owner checks, real accounts)

Everything below is proven against the mocks (OBLIGATIONS O8.1, O9.1-3, O-S4a.1-2, and S4b's). What only your accounts can show:

- [ ] **B1 The chip.** Signed in to e621 and Inkbunny (Inkbunny on): Favorites and Following show e621 · Inkbunny · Both, Both selected the first time. Sign out of one site: the chip loses Both (and Following loses the chip).
- [ ] **B2 Favorites on Both.** Your e621 and Inkbunny favorites are one list, newest uploaded first, with "Newest uploads" as the order chip. Nothing is in the wrong order by eye (a post uploaded long ago sits far down).
- [ ] **B3 Cross-posts once.** Art you posted or favorited on both sites shows once: the same file, or an e621 post whose source links to the Inkbunny submission (2026-12-01). A multi-page Inkbunny submission with an alt or a page on e621 shows once, as the Inkbunny post with all its pages. Tell me any twin you still see twice (both ids), or any post missing that you favorited.
- [ ] **B4 One site down.** (Optional) turn your network off for inkbunny.net only, or sign out of Inkbunny on another tab: Both shows the other site's posts and one row; Retry starts the feed over.
- [ ] **B5 Following on Both.** With both signed in, Following's default is Both: New posts of both sites on top (newest first by time), one "You're caught up" divider, the older of both below. The count under the title is the sum.
- [ ] **B6 First paint.** Reload Following on Both: e621's posts show at once; Inkbunny's follow within about a second and a half, or (slow) as a "New posts" pill, never into the list you are reading.
- [ ] **B7 Mark seen.** Scroll past the divider and rest, or ⋯ › Mark all as seen: one toast, "Marked as seen on e621 and on this device". e621.net's own marker moved; Inkbunny's inbox is not changed (it still shows them unread).
- [ ] **B8 The one heart.** Tap the heart on a post that is on both sites (an e621 post with "Also on Inkbunny" in its footnote, or an Inkbunny post with "Also on e621"): it lights, and shows as a favorite on e621 AND on Inkbunny (you press this on a post you choose; it is public on Inkbunny). Tap again: removed from both. Tell me what you see if one site refuses (a toast names it).

## Phase 5: manual pass (mocked)

Everything that doesn't need the owner's accounts, walked 2026-12-01 against the e2e mocks (a dev server on its own port, `IB_OFF=1`,
the fake Worker `ib-worker.test`; placeholder art only; nothing reached inkbunny.net or e621.net: the host check of `e2e/ib-mock.ts` ran
under every test). Sizes 375×812 and 1280. The screenshots were looked at by eye (220 from the shot spec, about 110 more from
`e2e/phase5.spec.ts`; kept outside the repo in the session's scratchpad `shots-phase5/`, not committed). The owner's half (real accounts)
is the L, F, H, W, FY and B tables above and stays pending.

**How the console was watched.** `e2e/ib-mock.ts` can log every console error and page error of every test to a file
(`E6_ERRORS=<file>`; off by default, never fails a test). The whole shot spec (`E6_SHOTS=<dir> E6_ERRORS=<file> E6_PORT=… pnpm e2e e2e/ib-shots.spec.ts`)
was run that way: 110 tests (55 screens in each size), all passed, **no page errors, no React or hydration warnings**. The 31 console errors
are all the browser's own "Failed to load resource: 4xx/5xx" for the requests the screen was built to fail (a 502 from `search`, `login` or
`submissions`, a 429, a 503 from the off Worker, an e621 422 or 500 in the "one site failing in Both" screens): the busy, off, unreachable,
sign-in-failure, resting-inbox and Both-with-a-failed-side shots. `e2e/phase5.spec.ts` asserts none at all (`watch()`), with a failing screen
declaring it.

| Flow | 375 | 1280 | Where |
|---|---|---|---|
| Inkbunny off: no Inkbunny word on any e621 screen, no Inkbunny script fetched, nothing asked of `/ib`, no console error | pass | pass | phase5 "Inkbunny off" (Following, For You, Tune, Artists, an artist, Results, Favorites, a post, a comic, the viewer, Features, Settings and Content); Settings › Sources names Inkbunny, as its switch, by design |
| e621 flows of GOAL §2 (Following and marker, For You, Artists, Search, artist pages, comics, the player in all five styles, hearts, Follow, blacklist, share and launch links, PWA, the viewer's Save and zoom) | pass | pass | the walk above, and the existing e621 specs touching what the CSS fix reaches (post page, post panel, post more, comics, viewer, text and menu spacing, screens-v6, states-v6, features, nav, artist page: 129 passed, the 3 timeouts under load pass alone); the five styles on an e621 post |
| Guest browsing, an artist page (Gallery, Scraps, Favorites), favorites by name, Popular, search with autocomplete, results, empty results | pass | pass | shot spec 01-08, 25-33 |
| Post page, its pages, blocked and friends-only, missing, the menu | pass | pass | 09-12, 27, 130-132 |
| Comic of 51 pages, the reader, the viewer, Post info | pass | pass | 13-17 and phase5 |
| The player in every style on a multi-page Inkbunny post | pass | pass | phase5 "player in every style" (page by page, the style's own stage, no error) |
| A video: the card plays muted, the post page plays it, the player plays it; the viewer is not used for a video (DESIGN.md), so a `?view=` link lands on the post page | pass | pass | phase5 "a video" (made-up clip, the fixture) |
| Sign-in sheet: empty, typed, Remember, busy, slow, wrong password, busy, unreachable, error code, Worker off, success toast | pass | pass | 50-61 |
| Robot-check fallback (mocked): "Signed in. Inkbunny asked for a robot check…", Reading only row, "Sign in again", the heart's robot toast | pass | pass | 44, 61, 92, 95 |
| Following inbox: top, ⋯ menu, divider, Marked as seen toast, the New posts pill, Mark all sheet, empty, watching no one, resting; its marker across a reload | pass | pass | 70-78; ib-following specs (marker kept over a reload) |
| The heart and un-heart (mocked): filled, refused, signed out, Reading only; Hide favorited | pass | pass | 90-95, 113-114; ib-heart specs |
| Sign-out and "Inkbunny signed you out" (Both Favorites, Both Following) | pass | pass | 43, 212, 213 |
| Worker off (`IB_OFF` / a 503): feed, post, comic, sheet | pass | pass | 19-22, 59 |
| Bridge matches, Both on Following and Favorites, one site failing in Both, the one heart | pass | pass | 200-251; ib-bridge, ib-both specs |

Spec run: `e2e/ib-*.spec.ts` 227 passed, 3 failed; the three pass alone (ib-post:291 and ib-screens:153 are load flakes of this machine
at load 20 to 40; ib-screens:402, "Favorites whose posts all need sign-in", fails about 3 times in 8 on the unchanged base too: the page was
still on "Loading posts" at its 5 s, the lane's pacing under load; new known flake).

### break-ui on the Inkbunny screens (driven through the mocks)

The skill's "Demo data / Worst case" toggle is the mock here: `e2e/phase5.spec.ts` serves a worst-case Inkbunny (a 50-character username
without a space, an 80-character keyword, a 170-character title with and without spaces, emoji, Japanese and Arabic titles and keywords,
56 keywords, 0 / 1 / 12,345,678 / 2,000,000,000 favorites, a 51-page comic with a long BBCode description holding an unbroken word and
a long URL, an empty title, a submission with no icon, thumbnails, sizes, count, keywords or page count, 1,911 unread, an
empty inbox, a name typed into the sheet that is 100 characters) and a layout audit after each screen: the page never scrolls sideways, no
box reaches past the viewport, no text spills out of its box. Screens: artist (Gallery, Scraps, Favorites, one-letter name, an
unbreakable name), post (long, no-space title, emoji, empty title, missing fields, its menu), comic, reader, viewer and its Post info,
player, Popular, autocomplete with emoji, results with spaces, Sources with a long name (and its sign-out ask), the sign-in sheet, Artists ›
Following, the inbox at 1,911 unread, its menu and a heart pressed, the empty inbox.

| # | Break | Fix | Outcome |
|---|---|---|---|
| 1 | A keyword (or an artist name) longer than the screen made its chip run off the right edge, on the post page and in Post info (the page scrolled sideways by up to 223 px; a 50-character name overflowed by 19 px) | `.info-tags .post-tag` wraps inside its chip (`max-width: 100%`, `white-space: normal`, `overflow-wrap: anywhere`, taller to fit, same height for one line); the e621 tag chips in the same panels are unchanged unless a tag is as long as the screen | fixed; the audit is the regression |
| 2 | "No Inkbunny artist called “<a name with no space>”" ran off both sides of the screen (the page scrolled by 165 px) | `.state-head` takes `overflow-wrap: anywhere` | fixed; same audit |
| 3 | The comic page showed a description's BBCode raw (`[b]Bold[/b]`), where the post page and Post info drop the tags (DECISIONS: `plainDescription`) | `IbComic` passes the description through `plainDescription`; `e2e/ib-player.spec.ts` now expects "Bold words" and no `[b]` | fixed |
| 4 | none: the heart count 2,000,000,000 reads "2B"; 1,911 unread reads "100+ new" (the inbox counts at most 100); a long name is cut with an ellipsis in a card header, the Sources row and the Artists list; titles of any length wrap (a 170-character title takes the comic page's large title to eight lines on a phone, as e621's comic page does) | | no change needed |
| 5 | none: a submission with no icon, thumbnails, sizes, count, keywords or page count renders (the avatar falls back to the Bends mark, the card keeps its place, "0" favorites) and plays | | no change needed |
| 6 | none: a 79-character name is refused as an Inkbunny user (an Artists › Following entry is left out, "You watch 2 artists", and its artist page says it isn't there): Inkbunny names are not that long | | by design; noted |

Two things the audit's first run flagged that were not breaks: the tab bar's hidden Goo tab waits off the right edge on purpose, and a
button's touch area (a pseudo-element past its box) counts in its scroll width ("Show", "Show all").

### Left for the owner

The whole owner's half: the L, F, H, W, FY and B tables above (real sign-in, the real inbox, hearts on real posts, the real
`api_watchlist`, For You's seeds, Both on real accounts). Not walked here, by the rules: any real request, any real password, session or
robot check.

## Following remembers inbox posts (owner: "Remember seen posts", 2026-12-01)
Mocked. Unit: `ib-inbox-memory.test.ts` (cap of 1000, per account, newer time wins, forget, clear, corrupt and throwing storage) and `ib-inbox-merge.test.ts` (interleaving across two unread pages, the tail after the search is over, an empty unread list showing remembered posts, a deleted id forgotten, the cutoff, one post both unread and remembered, an artist you stopped watching, `api_submissions` in calls of at most 100). E2e: `ib-following.spec.ts` "a post read on Inkbunny's website leaves the unread inbox, and Following still shows it". Owner's check on the real inbox: read a post on inkbunny.net, reload Following: it is still there, in its place by time; sign out, sign in: none remembered at first. Not walked here: a real account.

## A waiting picture wears the band; the artist page's wells (owner: "Every one", "Yes, lock it", 2026-12-01)
Mocked; answers are held with `page.route` and let go with `fallback`. E2e `loading-band.spec.ts`: the artist page's wells are all there while the count and the newest post are held ("posts", "last post"), waiting, with a 24 × 10 bar, `aria-busy`, a "loading" for screen readers in each; the stats box, the first well and its word's top are the same height and place before and after; the band's animation is `sk-band` on a waiting well, and `pic-rest` (steady, no gradient) with reduced motion; a waiting grid tile and a feed card's picture carry `data-pic-wait` while their images are held and lose it once loaded; the Inkbunny artist's line reads "Inkbunny" and its 72 round picture waits (no stats panel) while the search is held, and the picture keeps waiting at the same size until its file comes. Owner's check on the real app: open an artist on a slow network; watch the wells and the tiles; turn Reduce motion on. Review round 1 added: the video disc keeps its own look; a tile below the fold starts its band when seen; a failed picture and a cached one never wear it; the viewer's well while held, gone once in, still when the file fails (no spinner); the stats when the newest read fails; unit `picWait.test.ts` (load, error, cached, a reused element given another src, WaitImg). Not walked here: a real phone, the band's speed on a real network, the comic strips' waiting pictures (WaitImg, unit-tested).
Run: unit 1247; e2e (artist*, ib-*, desktop, goo, viewer, comics, post-page, post-more, feeds, foryou, loading-band): 469 passed, 117 skipped (the width-gated ones), none failed; budgets: first load 201.6 KB (210; 201.1 before).

## The viewer's waiting picture: its small file, blurred (owner: "B but blurred I think", 2026-12-01)
Mocked. E2e `loading-band.spec.ts`: the small file fills the picture's shape, `blur(20px)`, clipped (`overflow: hidden`), no band and no spinner (a double click does not zoom), then the real picture comes in with a 0.24 s fade, the place goes and a double click zooms; before even the small file the Well wears the band; reduced motion shows the picture at once with no fade; a picture opened from a feed (cached) never draws the place (a MutationObserver sees none); a failing picture leaves the still well, no band, no small file, no spinner. The video's disc: `video.spec.ts`. Unit: `picWait.test.ts`. Owner's check: open a post cold on a slow network; throttle and watch the blur give way. Not walked here: a real phone, an old phone's blur.

## The slideshow's waiting slide (owner: "Yes, the same", 2026-12-01)
Mocked. E2e `loading-band-slide.spec.ts`: a picture slide with its file held shows the small file blurred, no "slide-loading" and no "Loading image", the controls; with a 2 s interval the slide has not moved after 3.5 s, then the picture comes, the place goes, and the next slide follows after its own 2 s; before the small file the Well wears the band; the comic reader's page (`?view=` on a pool page) shows the blurred small file, no spinner, then the page. The video's disc: `video.spec.ts`. The slide reuses the `viewer-well` test id. Review round 1 added: a pinch dropped before the picture is in, the wheel and +/- keys waiting, an Inkbunny post's viewer, a preloaded slide never mounting the place, rapid Next x5 held, no dip to black while the picture fades in, a swipe on the waiting comic reader, and Collage, Prints and Ken Burns waiting slides (shared `e2e/hold.ts`). Not walked here: a real phone; the three styles on a slow network.

Mocked. E2e `loading-band-style.spec.ts` (pictures held): in Ken Burns the stand-in is the picture's own layer box, the layer's transform does not change while it waits and equals the starting pose, then the picture comes, the stand-in goes at the same box (6 px for the pan's first moments) and the pan starts; in Collage the stand-in sits in the `.collage-tile` at the contain fit of the picture (64 x 48) in it, within 2 px of the real picture; in Prints it is inside the `print` frame, the scene's opacity is 1 before the picture, and the box matches the picture within 1 px; in Reflections it is on the plate, on screen, the same box; Classic keeps the stand-in in `.player-place`; no "Loading image" or `slide-loading` in any; and in the four styles, every frame from release has the stand-in or the picture opaque (no dip). Owner's check: play each style on a slow network. Not walked here: a real phone; Prints' scene on a slow network; the Reflections mirror while waiting (it is empty).
Review round 1 of the style framing added to `loading-band-style.spec.ts`: Ken Burns at a 5 s interval (the picture is within 2 px of where it waited at the swap); reduce-motion runs of the no-dip check in each style and Classic, from before the picture is complete; a preloaded slide draws no stand-in in each style; rapid Next and Previous while held. Waits are on state (no transition running), not sleeps.
## A mark for sets and comics on a grid tile (owner: "B. On the picture", 2026-12-01)
Mocked. Unit: `src/feed/__tests__/tileMark.test.ts` (an Inkbunny post of 2 or more pages says the number and "N pages"; one page says nothing; an e621 post in a pool is the glyph alone, "in a pool"; no pool, nothing). E2e: `e2e/tile-pages-mark.spec.ts`, 16 tests at 375 and 320 wide (round 1 added a collection post saying "in a pool", a video with pages beside its disc, a count of 12, the held state, 320 wide, a waiting tile and a failed picture with no capsule, and a click at the capsule's spot instead of a forced one); the first nine: the count and the glyph on an Inkbunny set (5 and 2), no capsule on a single page, the glyph alone on an e621 pooled post with no `/pools.json` ask, nothing on an e621 post in no pool, the capsule's place and size (20 tall, 6 in from the left and the bottom, the glass colour, blur, ring, 12 font, 12 glyph), a tap on the capsule turning the feed to a list at that post, the spoken name, and the heart at the right of both sites' tiles. Screenshots at 375 wide with `E6_SHOTS=<folder>`: `tile-pages-inkbunny-375.png`, `tile-pages-e621-375.png`. Owner's check: a grid of an Inkbunny search with a set in it, and an e621 search with a comic's page in it. Not walked here: a real phone, real art.
## Inkbunny sets in Play (owner: "On favorites, inkbunny set should all be played (toggled by setting)", 2026-12-01)
Mocked. Unit (`ib-player.test.ts`): the slide list with Your favorites on (every page in order, a Comic too, e621 and one-page posts one slide), off and every other feed (the posts themselves), the top count holding through a set, Next/Previous skipping the post and a page step turning one page, and the capsule's words ("Page 3 of 5", "5 pages"). `share.test.ts`: the setting is not in a link.
E2E (`ib-sets-play.spec.ts`): the setting's row, place, words, default, keeping, Reset and absence while Inkbunny is off and from Quick settings; Your favorites on (pages in order, the count, Next/Previous, a typed Comic, the timer per page, the capsule opening the reader on its page and holding the show, a reload on page 3); an artist's page, Search and Off playing the first page with "5 pages" and the reader on page 1, and a reload on a page no longer played; Your favorites on Both. `ib-player.spec.ts`'s paging tests now start from Your favorites. Not walked: a real phone, a computer, a long set.
## The "Inkbunny is here" sheet and its gate (owner: "a flag in vercel", 2026-12-01)
Mocked. Unit: `src/state/__tests__/announceIb.test.ts` (the gate reads only "1", also as `src/shell/lazy.ts` reads it; the once-per-device mark, with storage refusing; `verdict`: seen, Inkbunny on, no Inkbunny, covered, Following settling and its first-run list). E2e, gate on: `e2e/ib-announce.spec.ts` (project "announce": a dev server with `NEXT_PUBLIC_IB_ANNOUNCE=1` on `E6_PORT + 100`, build folder `.next-announce`): shows once on a first open; Turn on Inkbunny lands on Account with Inkbunny on, its Sign in row, the toast and no login call; Close, a tap outside, a drag down and Back never show it again after a reload; never with Inkbunny on; not over Play. Run it with `pnpm e2e:announce` (or `E6_ANNOUNCE=1 pnpm playwright test …`, `--project announce`, or by naming the spec): the config then also starts the gate-on dev server on `E6_PORT + 100` (`E6_ANNOUNCE_PORT` moves it; with E6_PORT=3801 it is 3901), with its own build folder `.next-announce` and `tsconfig.announce.json`, so the tracked tsconfig stays untouched; a run that does not ask starts one server. With `E6_BASE` set the project follows it (a production build made with the gate on) and no second server starts. A production build without the variable is checked by `pnpm build && pnpm check:gate-off` (no file under `.next/static/chunks` holds the sheet). Gate off: `e2e/ib-announce-off.spec.ts` on the ordinary server: nothing shows, nothing is marked, no fetched script holds the sheet. Every other spec runs on the ordinary server, so the gate is off for all of them. Budget with the gate off: the e621-only first load, see REVIEWS. Owner's check, after setting the variable in Vercel (Production) and redeploying: open the app on a device that has not seen it (or clear `e6ss:v1:ib-announced`), press Turn on Inkbunny; Account opens with Sign in. Not walked here: a real phone, a real sign-in.
## Notices: the chip on Both, the limit at stInkBunny's foot, toasts on Both (owner: "A. Chip", "A. Foot of the feed", "A. Yes, toasts", 2026-12-01)
Mocked; nothing reached inkbunny.net or e621.net. Unit: `ib-states.test.ts` (the minutes rounded up, "under a minute", the redraw at the minute's edge, the foot's markup with no button) `bothRow.test.ts` (the rows drawn for missing, signed out, slowing down; none for the limit or off) and `bothNotices.test.ts` (which notices are toasts; the limit's toast once, on a render, a refill, a hidden screen, coming back and after a lift; "isn't available" once per visit). Review round 1: `bothRowLive.test.ts` runs the real BothRow (a hidden tab then back is one retry; the words match the real wait; the toasts once; off again after a sign-out; a renewed wait read from now). E2e `ib-notices.spec.ts` (8, the 8th the chip at 375): the chip while Inkbunny is held (mark, name, ring, 28 tall, no plain line; it goes and the pill rises; it goes and the Retry row stands on a 502; never shown when Inkbunny answers inside the wait); stInkBunny's foot with the hour's record 5 places from full and Playwright's clock (3 min, still 3 after 30 s, 2 after a minute, "under a minute", gone at zero while the feed loads more, no toast); Both's limit toast (clock mark, minutes, no button, no row, counted once), "isn't available" toast, and the rows that keep their button (Retry; the second line with Retry) with no toast. Signed out is covered by the unit test only: the mock's dead session signs the app out at once, so Both falls back to e621 alone and the row cannot be held. Changed: `ib-round-s4.spec.ts` (the row's capsule, not its text, is on the card's edge) and `ib-shots.spec.ts` (waits for the chip).
