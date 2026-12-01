# Inkbunny in eLicks21: the plan and its proofs

Written 2026-11-29 from the analysis session (published page: https://claude.ai/artifact/YThNMBhD1YGZz6zwW7zaHG).
Two reviewers attacked the first draft; their fixes are folded in. The owner's four decisions are in §7.
`GOAL.md` is the build script; this file is the reference it builds against. Each proof ends in the
**obligations** the code must meet and the **check** that is still open. A slice isn't done until its
obligations have tests.

Tags: **[M]** measured in the analysis session, **[D]** documented (Inkbunny API page, Fetch spec,
Cloudflare/Next docs), **[A]** assumed, with the check that settles it.

---

## 1. How Inkbunny differs from e621

| | e621 | Inkbunny | What it means for us |
|---|---|---|---|
| Sign-in | Username + API key | Username + password → `sid`. "Enable API Access" must be on (the owner's is). | Sign-in sheet asks for a password. |
| No account | Anonymous read | A `guest` session; `api_userrating` with `tag[2..5]=yes` turns on Adult. Artists can block guests. | Browsing works signed out, with gaps. |
| From a web page | CORS allowed | No CORS headers at all | Needs our pass-through. |
| Pictures | Load anywhere | `sf.ib.metapix.net` answers 403 unless `Referer: https://inkbunny.net/` | Every picture goes through us. |
| Tags | Categorised | Free-text keywords | Blacklist matches loosely. |
| Posts | One file; comics are pools | One submission holds many pages; also pools | Multi-page posts open as comics. |
| Following | Tag subscriptions (500) + e621's marker | Watch users; "New Submissions" inbox (owner: 1,911 unread) | A ready-made Following feed. |
| Mark seen | We move e621's marker | Website form only | We keep our own marker. |
| Favorite / watch | API add/remove | Read-only API. Favorites are public, 1–5 stars. | The heart uses the website's form (§7.4). |
| Artist pictures | None | Real user icons | Real avatars. |
| Sort | new, score, favs… | new, views, favs (undocumented, works [M]), random, `dayslimit` | "Popular" works on both. |
| Rate limit | 2 req/s hard | None stated, "be considerate" | Our own lane, ≤ 1 req/s per user. |

API facts the code relies on [D unless marked]: every call is a POST (multipart or form) returning JSON.
Endpoints used: `api_login`, `api_logout`, `api_search`, `api_submissions` (≤ 100 ids; more → error 41),
`api_watchlist`, `api_userrating`, `api_search_autosuggest`, `api_username_autosuggest`. Errors: 0 bad
login or API access off; 1 no sid; 2 invalid/expired sid; 4 rid expired; 41 too many ids. Paging holds a
`rid` for about 15 minutes. Search params used: `unread_submissions=yes` + `orderby=unread_datetime`;
`favs_user_id` + `orderby=fav_datetime`; `orderby=favs`; `username` / `user_id`; `scraps`; `dayslimit`;
`text` + `keywords=yes`. `api_submissions` returns `updated` for submissions that re-entered the inbox.

The raw API page text is in the analysis scratchpad; re-read the live page
(https://wiki.inkbunny.net/wiki/API) when a detail matters. It isn't behind a bot check.

## 2. What e6-sync taught us (`~/Projects/e6-sync/e6-sync.html`)

- Its Inkbunny client (`ibHttp`, `ibApi`, `ib.login`, `normIb`, `ib.md5Lookup`, `ibFav`, `IB_REF`) runs
  from the desktop app, whose native HTTP sidesteps CORS and the referer. A web page can do neither.
- Pace: `gates.ib = pacer(1000)`. Batches: 100 submissions per details call, 50 hashes per search.
- **Website sign-in** (for the heart): `GET login.php` → read `<input name="token">` (32+ hex chars) and
  keep the cookies → `POST login_process.php` with `token`, `username`, `password` → session cookie.
- **Favorite**: read a fresh form token from a page, then `POST submissionfav_process.php` with `token`,
  `stars`, `add`/`remove`, `submission_id`. The reply is wrapped in `/*-secure- … */`; success is `yes`,
  or `mod` (friends-only). Detect robot checks (recaptcha, hcaptcha, turnstile markers in the HTML) and
  **stop**: never try to get past one.

## 3. The plumbing: one Cloudflare Worker, nothing stored (decision 1)

```
browser (eLicks21 origin)
  ├─ POST  https://<worker>/api/<script>.php   → https://inkbunny.net/api_<script>.php
  ├─ GET   https://<worker>/img/<path>          → https://sf.ib.metapix.net/<path>  (+Referer, Range)
  └─ POST  https://<worker>/web/{login,fav,logout} → inkbunny.net website forms (decision 3, 4)
```

- **API route**: POST only (GET → 405, so a password can't end up in a URL or a log). Script allowlist:
  `login, logout, search, submissions, watchlist, userrating, search_autosuggest, username_autosuggest`;
  anything else 404 [M: an allowlist rewrite 404'd `api_delsubmission.php`]. Body and content type passed
  through untouched, except `login`: exactly one `username` and one `password`, nothing else (else 400),
  and the body sent on is rebuilt from those two, so what the limiter keyed is what Inkbunny reads
  (REVIEWS Gate 0 round 2, #1). Through Cloudflare, Inkbunny sometimes answers `200` with an empty
  body (Gate 0 live: ~4 in 10 calls; not seen in 4 direct tries from home). The Worker tells an empty
  reply by its first chunk (anything else still streams; a first chunk later than 10 s is busy), tries
  again after a short pause, up to 3 tries (`logout` once), each extra try charged to the client's
  limits (a sign-in's to all three sign-in limits), then answers `503 {"result":"busy"}` ("Inkbunny is
  resting").
- **Image route**: path must match `^(files|thumbnails|usericons)/[\w./-]+$` with no `..`. Sets
  `Referer: https://inkbunny.net/`. Forwards `Range`, `If-Range`, `If-None-Match`, `If-Modified-Since`; passes back
  status (200/206/304), `Content-Type`, `Content-Length`, `Content-Range`, `Accept-Ranges`, `ETag`,
  `Last-Modified`, `Cache-Control`. Streams the body, never buffers it (CPU budget). Full files answer
  `302` to a storage node (`tx1.ib.metapix.net`, Gate 0 live): redirects are followed with the same
  headers, at most 2, and only to `https://<name>.ib.metapix.net` with no port or credentials and a
  file path like the one asked for (`%XX` escapes allowed, no `..`, `//` or `\` even decoded); a redirect with no `Location`, or back to the same URL, is refused.
- **Website routes**: see §7.3 and §7.4.
- **Allowed origins** come from Worker env, not code: `ALLOWED_ORIGINS` (production, `localhost:3630`,
  `localhost:3640`) plus `PREVIEW_ORIGIN_RE` for this project's Vercel previews and `LAN_ORIGIN_RE` for private
  IPv4 origins on port 3640 (the phone test opens the Mac's server; QUESTIONS Q4).
- **Who gets in**: allow if `Origin` is allowed; else if the `Referer`'s origin is allowed (`<img>` and
  `<video>` send a Referer but no Origin); else 403. API and web routes require an allowed `Origin`.
  Responses echo `Access-Control-Allow-Origin` for an allowed origin only (the image route too, since
  Save and zoom `fetch` the full file); `Vary: Origin`; preflight answers `OPTIONS`. This is hygiene, not
  security: a non-browser client can fake both headers.
- **Header hygiene**: strip `Cookie`, `Authorization` and `X-Forwarded-*` from requests forwarded on
  `/api` and `/img`; drop `Set-Cookie` from every response except `/web/login`'s deliberate return; all
  upstream fetches use `redirect: "manual"`; the website routes follow redirects only on
  `https://inkbunny.net`, and the one exception is the image route's storage redirect to
  `*.ib.metapix.net` (above). A website page (GET) or the heart's post (add/remove, safe to repeat) that
  comes back as an empty 200 is tried twice more; the sign-in's password post never is (its `/s/1`
  check decides, and an empty answer there is `busy`, never a wrong password), nor is the sign-out
  link or a post's redirect hop. Results stay honest: any 5xx, 408 or 429, or a page still empty after
  its retries, is `busy`; `refused` only for Inkbunny's plain answer (a wrong password: a 2xx answer,
  then a plainly signed-out `/s/1`; a heart: Inkbunny's JSON "no", after `/s/1` confirms the session is
  still signed in); anything else is `changed`. On every route, each upstream fetch after a request's
  first (retries, redirects, a page's follow-ups) is charged to the everything limit; spent before a
  form is posted, the request is `429 busy`, and after it the follow-ups still run so the result isn't
  lost. Every fetch gives up after 10 s without headers, a website page after 10 s without its body
  (`503 busy`); a picture's body streams as long as it takes. Submission ids must be digits only before a URL is built.
- **Rate limits**: the Cloudflare Rate Limiting binding (approximate, per location), keyed by the
  client (`CF-Connecting-IP`, IPv6 by its /64): sign-ins (`/api/login.php`, `/web/login`) 10 a minute
  per client and, for members, per username and 60 a minute for all members together; hearts 30 a
  minute; everything 600 a minute. Usernames are keyed by a skeleton (accents, invisible characters and punctuation dropped, ß/ø-style
  letters spelled out, every script's digits as ASCII, case folded), so no spelling Inkbunny might treat
  as the same name gets a fresh limit. Only the exact `guest` (any case or width) skips the member limits;
  `/web/login` refuses it (a heart needs a member). Sign-in refuses
  to run without both its limiters, website routes without a usable `JAR_KEY` (503 before anything goes
  upstream). Accepted cost (round 2): the per-username key is spent before the password is tried, so
  someone can hold one member's sign-in shut for a minute at a time, or every member's by filling the
  ceiling; an already signed-in app is unaffected, guests too. Isolate
  memory is no counter. Inkbunny sees Cloudflare's egress IPs, not users', so a burst from one person
  looks like the Worker: another reason for the limits.
- **Kill switch**: an env var (`IB_OFF=1`) that makes every route 503. The app treats 503, 429 and
  Cloudflare's 1015 / daily-cap errors the same way: "Inkbunny is resting, try later", no broken tiles,
  e621 untouched. **Per-visit cap** in the app (e.g. 600 pictures a visit).
- **Nothing stored**: no KV, no logs of bodies, no `console.log` of requests. Passwords, sids and website
  cookies pass through and are forgotten. The website session reaches the app **sealed** (AES-GCM under
  the Worker secret `JAR_KEY`) and travels back in the POST body, never a URL or a `Cookie` header the
  browser manages; a stolen blob only hearts, only through the Worker. A reseal keeps the blob's first
  time, so hearting never stretches it past 400 days. Signing out in the app calls `/web/logout`, which
  follows the page's own sign-out link, so the session ends on Inkbunny too.
- **App config**: `NEXT_PUBLIC_IB_WORKER` (the Worker origin) is read by the app and by `next.config.ts`,
  which adds that origin, and only that, to `connect-src`, `img-src` and `media-src`. Unset → no Inkbunny
  UI and an unchanged CSP. `form-action 'self'` stays, so sign-in uses `fetch`, never a native form post.
  The service worker (`public/sw.js:97-104`) must not intercept the Worker origin.
- Cloudflare limits [D]: Workers Free 100,000 requests/day, 10 ms CPU per request (waiting on Inkbunny
  doesn't count). Cloudflare's terms point media serving at the Developer Platform, which includes Workers.

### 3b. Since Q8 (2026-11-29): the API and website routes run in the app, on Vercel

Inkbunny ends any session used through the Cloudflare Worker (TESTING, second deploy); from a Vercel
Function it keeps it (TESTING, Q8 test). So:

- **Pictures stay on the Worker** (`GET <W>/img/...`): no session involved, worked live.
- **The API and website routes move into the app** as Next route handlers on the Node runtime:
  `POST /ib/api/<script>.php` and `POST /ib/web/{login,fav,logout}`, same-origin, so no CORS and the
  CSP's `connect-src 'self'` already covers them. The code is the reviewed Worker code, copied into
  `src/server/ib/` (cookies, seal, web, the client key, the handler without the picture route); the
  deployed Worker is left as it is, and stripping it to pictures only is a later Worker change.
- **What changes in the port**:
  - Who gets in: the request's `Origin` must be the app's own origin (the request URL's), instead of
    the Worker's allowed-origin list. Hygiene, as before.
  - The client: `x-real-ip`, else the first `x-forwarded-for` (Vercel sets both and overwrites what a
    client sends); keyed as before (IPv4, or IPv6 /64).
  - Rate limits: Vercel has no Rate Limiting binding. The same four limiters (same numbers) behind the
    same `limit({key})` interface, kept in memory per function instance for now: weaker than
    Cloudflare's (each instance counts on its own), still failing closed. A shared store is QUESTIONS Q9.
  - The sealing key: server env `IB_JAR_KEY` (never `NEXT_PUBLIC_`); without a usable key the website
    routes answer 503, as before. Setting it on Vercel is an owner step.
  - Kill switch: server env `IB_OFF=1`. Production is also off until server env `IB_ON=1` (the owner
    sets it at launch), so merging doesn't open the routes there.
  - Time: the request body within 10 s in all; a streamed API answer within 20 s after its first
    chunk; website pages within 10 s and 2 MB.
  - No 10 ms CPU limit. A whole-request deadline instead (handler.ts `SOFT_MS`/`HARD_MS`): no new
    fetch after 45 s unless a form was posted, none at all after 270 s; `maxDuration` 300 s is above
    that plus one fetch in flight, so the app always gets `{result:"busy"}`, never a bare 504.
  - One catch-all route (`src/app/ib/[...path]`), so every path shares one set of limiters.
  - Client address: Vercel's `x-real-ip`, else the first `x-forwarded-for`, used only if it parses
    as an IP (production's domain points straight at Vercel, so these can't be forged there).
- **Unchanged**: script allowlist, body cap, the rebuilt sign-in body and its three limiters, the sealed
  website session, redirects followed only on inkbunny.net, empty-200 retries and their charging, the
  10 s header and page limits, and every result rule.
- **Gates**: the same as the Worker's: at least two review rounds (code, attacker, security), at most
  four; live guest checks on a preview; the owner's yes before production (a merge to main deploys it).

## 4. What to build

**Tier 1a, guest (no password)**: Inkbunny artist pages (gallery + scraps, real avatars); anyone's
favorites by name; Popular by favs; keyword search with autocomplete; all of it in the player and every
slideshow style; multi-page posts as comics.

**Tier 1b, signed in**: Inkbunny Following (the New Submissions inbox) with our marker and the caught-up
divider; your favorites with stars; your watched artists; the heart favorites on Inkbunny (§7.4).

**Tier 2, bridge and Both**: "Also on e621" by file hash (e621 tags for the blacklist, the e621 heart on
cross-posts, Inkbunny favorites feed For You); artist bridge; Sources in Settings and the
e621 · Inkbunny · Both chip on Following and Favorites only; cross-posted art shown once.

**Tier 3, not in this goal**: watch/unwatch from the app. Propose it in QUESTIONS.md at the end.

## 5. The proofs

### P1. A web page can't talk to Inkbunny directly. Holds.
`api_login` answers our origin with no `Access-Control-Allow-Origin`, preflight included [M]; by the Fetch
standard the page can't read it [D]; a real fetch from the app failed with "Failed to fetch" [M].
JSONP works but runs Inkbunny's script beside the e621 key and needs a looser CSP: rejected.
**Obligation**: every Inkbunny request goes to the Worker origin; none to inkbunny.net (e2e asserts it).

### P2. A same-origin-style pass-through gives the page the whole read API. Holds, 1 check.
A Next rewrite forwarded a multipart POST and returned a sid; in a real browser, sign-in then search
returned 18,000 results; a script off the allowlist got 404 [M]. The Worker does the same with CORS for
our origin, so every read endpoint is reachable.
**Obligations**: POST only; allowlist; CORS echo for allowed origins only; per-IP login rate limit
(the Rate Limiting binding, §3) so the Worker isn't an open login relay or a password-guessing oracle.
**Check (Gate 0)**: a deployed Worker returns a guest sid to `curl -X POST -F username=guest -F password=`,
and a browser on `localhost:3630` reads it.

### P3. A session made through the Worker keeps working. Holds, 1 check.
A guest sid made on the Mac worked from another machine; a made-up one returned error 2 [M]. Inkbunny's
only IP rule is the opt-in "Allowed IP Range" [D]. gallery-dl keeps a session 365 days [D].
**Obligations**: on error 2, guest sessions renew silently; member sessions show "Inkbunny signed you out"
with Sign in again; error 0 at sign-in names both causes (password, "Enable API Access", IP range).
**Check (S2, then a pending owner check)**: the owner's member sid **and website session cookie** keep
working across Worker requests over a day (different edges/IPs). An autonomous run can't wait a day: S2
closes with this in STATE.md "Owner checks pending"; it must be settled before Phase 6.

### P4. Every Inkbunny picture can be shown, and only through the Worker. Holds, 1 check.
The file host answers 403 with no referer, ours or localhost, and 200 with `https://inkbunny.net` [M];
pages and service workers can't send another site's Referer [D]; the API docs tell clients to send it
[D]; a proxied 14 KB thumbnail and 949 KB screen image loaded under the app's CSP, the direct one failed
[M]. The host serves 206 ranges and `max-age=31536000` [M].
**Obligations**: §3 image route rules; video plays in Safari and Chrome with seeking (ranges); the SW
leaves the Worker origin alone; the browser HTTP cache is the only picture cache.
**Check (Gate 0)**: thumbnail, screen file, a full file and one video through the deployed Worker.

### P5. An Inkbunny submission carries everything an app post needs. Holds, 1 check.
`adaptSubmission(sub, page) → Post` [M field names]:
- `created_at`: `create_datetime` (`2026-11-29 22:51:15.375861+00`) rewritten to ISO; keep the raw
  microsecond string alongside for P7.
- `rating`: `rating_id` 0/1/2 → `s`/`q`/`e`.
- `files` (the grouped `PostFiles` shape since 2026-11-18, `src/lib/e621/types.ts`): the **screen** file
  (`file_url_screen`, ≤ ~950 px) fills **both** `files.original` and `files.sample`, so the player's
  default quality "original" and the preloader pull the screen file (P12); the full file
  (`file_url_full`, `full_size_x/y`) goes in an Inkbunny-only field (`ib.full`) read only by zoom and
  Save. `sample`/`preview` are
  `PostImage { width, height, jpg, webp }` (`webp` null), the fields `Media.tsx` reads. GIFs get no
  separate sample. `files.meta`: `md5` = `full_file_md5`, `ext` (below), `size` 0 if unknown,
  `duration` null, `has_sample` true when a screen file differs from the full one.
- `files.meta.ext` from `mimetype` (image/jpeg → jpg, image/png → png, image/gif → gif, video/mp4 → mp4,
  video/webm → webm…) so `mediaKind` sorts it; Flash, audio and writing become "other" and are filtered
  as today.
- `stats.fav_count` from `favorites_count`; `stats.is_favorited` from `favorite`; `stats.score`
  `{ up: 0, down: 0, total: 0 }`.
- `tags.artist = [username]`; keywords → `tags.general`, spaces → underscores.
- `description`: BBCode shown as plain text, never Inkbunny's parsed HTML.
- Hidden, friends-only and guest-blocked submissions get `files.original.url: null` (and null sample/preview
  URLs), so the existing filter drops them.
- `site: "ib"`; e621 posts are `site` undefined or `"e6"`.
- Every value arrives as a string (`rating_id: "0"`, `favorite: "f"`/`"t"`, `favorites_count: "6"`):
  parse explicitly. Per-page data is in `files[]` (`file_url_screen`, `screen_size_x/y`, `full_size_x/y`,
  `mimetype`, `submission_file_order`, and four hashes: `initial_file_md5`, `full_file_md5`,
  `large_file_md5`, `small_file_md5`). Thumbnails: `thumbnail_url_{medium,large,huge}_noncustom` with
  `thumb_*_noncustom_x/y`. Avatars: `user_icon_url_{small,medium,large}`.
**Cost**: a page of 100 = 1 search + 1 `api_submissions` call (keywords, hashes, favorite flag, sizes,
files). **Obligation**: a unit test per field with a synthetic fixture (no real art, fake URLs).
**Check (Gate 0)**: one video submission's `mimetype`, file fields and playback.

### P6. Inkbunny posts never get mistaken for e621 posts. Rebuilt after review.
Key: `id = −(submission × 10,000 + page)`. e621 and Inkbunny ids are both positive, so keys are distinct
across sites, per submission and per page (pages < 10,000; the largest seen was 51 [M]). Every id-keyed
map stays collision-free and comic pages get their own ids.
**The sign is the only thing telling sites apart, so it's enforced by the compiler**: ids get a
TypeScript brand (`E6Id`, `IbKey`, `PostId = E6Id | IbKey`), and only `siteOf(post)` / the e621 client
may turn a `PostId` into an e621 number. A stray `Math.abs` or `> 0` fails to compile.
**Obligations, each a call site the reviewer found** (paths as of 7e8ee4b; the re-grepped list, with sites added since, is in ENGINEERING.md "P6 call sites"):
- Hearts: the guard lives in `favs.toggle` (`src/state/favs.ts` → `client.ts:338 addFavorite`); buttons
  in `PostCard:92/126`, `PostMenu:54`, `Player:292`, `Viewer:569/612` never decide the site themselves.
  **Inkbunny favorites are per submission, ids are per page**: `favs.ts:79-82` keys the overlay and
  `server` map by `post.id`, so Inkbunny favorites key by `submissionOf(id)` instead. Test: faving page 3
  lights page 1's heart.
- Routes (`src/nav/routes.ts:57` read=, `:68` view= `^\d+$`, `:106` post/comic `^[1-9]\d{0,9}$`, and
  `play=` at `:35-36,55` which Following reads as `Number(play)`): e621 patterns untouched; Inkbunny gets
  `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>` and an `ib<sub>.<page>` form of `view=`, `read=` and
  `play=`. New routes need real page files (`src/app/ib-post/…/page.tsx`, `src/app/ib-comic/…`), not
  just `routes.ts`, or a reload 404s.
- Storage: `src/lib/storage.ts:203` (`ranked` ids `> 0`: For You, stays e621-only) and `:223`
  (`loadFeedHead`: `p.id > 0 && p.files?.original`, which would silently drop every Inkbunny post) accept
  site-tagged ids where Inkbunny posts can appear.
- Blacklist (`src/lib/query/blacklist.ts:123`): `id:`, `score:` and other e621-only metatags don't apply
  to Inkbunny posts (don't hide them all, don't match them).
- Links, share, reload: `postPageUrl` (`PostMenu:86/107`, `Player:388`, `sheets:382`, `PostPage:341`),
  `screens/actions.ts:104`, `Viewer.tsx:84`, `PostPage:379` build Inkbunny URLs and fetch by site.
- Sheets: `feed/PostMenu.tsx:25-31` `post:`/`tile:` keys parse a site-tagged id.
- Following: `screens/Following.tsx:203` (`rawMax`), `:326-335` (`Number(play)`, `id > threshold`) go per site.
- Scroll restore (`feed/FeedView.tsx:414`) uses dates, not "ids go down". `rank.ts:42`,
  `ForYou.tsx:274`, `restore.ts:88`: For You stays e621-only; prove it never receives an Inkbunny post.
- Comics (`comics.tsx:125-133`, `getPools`): Inkbunny multi-page submissions are their own comic source.
- `public/sw.js:97-104`: doesn't intercept the Worker origin.
- `query/build.ts:33` (`order:newest` null token) and `:96` (`favoritesTags`) stay e621-only.
**Check**: one unit test runs one Inkbunny post through each module above.

### P7. Inkbunny Following shows what's new and remembers what you've seen. Rebuilt, 1 check.
`unread_submissions=yes` + `orderby=unread_datetime` lists watched artists' new work, newest added first
[D]. Nothing in the API marks items read [M]. A `rid` freezes a result set while used [D].
Same split as e621 Following today: a **marker M** that "mark as seen" moves forward, and a **session
threshold T** = M read at the session's start, kept 12 hours. A post is New when its `unread_datetime > T`.
Since the list is sorted by that time, the New posts are exactly the top of the list: one divider, and
the dots don't change mid-session. M only moves forward. Times compare as whole microsecond strings
(normalise to a fixed-width UTC form), never parsed to milliseconds.
An `updated` submission re-enters the inbox with a new time: New again on purpose, labelled "Updated".
Paging uses one `rid`. On error 4 the search runs again and skips ids already shown until it passes the
last shown time, so nothing shows twice; only posts removed from the inbox meanwhile can be missed.
M lives per account in `e6ss:v1:` storage (`ib-seen:<user>`). First sign-in (decision 5): T = now − 7 days.
**Obligations**: unit tests for T vs M, microsecond compare (two times 1 µs apart), updated, rid expiry
without repeats, first-sign-in 7 days.
**Unverified field**: the API page lists `unread_datetime` only as an `orderby`. Which response field
carries the inbox time, its format, and whether `api_submissions` returns `updated`, are not yet seen.
**Check (Gate 0, owner's sid)**: the dev page shows, for the first 5 inbox items, only the field names
present and the time format (no titles, no art). **Fallback** if no inbox time is returned: key by
`create_datetime` and the inbox order, with "Updated" detected from `last_file_update_datetime`; redo
this proof before writing the marker code.
**Check (S2)**: signed in as the owner, the order and times of the first 100 inbox items.

### P8. "Both" merges two feeds in order. Order holds; Following rebuilt.
**Lemma.** Two children each yield posts sorted by key k, newest first. The merge emits the largest head,
and only when every live child has a loaded head. Suppose x is emitted before y but k(y) > k(x), y from
child C. When x went out, C's head h had k(h) ≤ k(x). y is h or comes after it, so k(y) ≤ k(h) ≤ k(x).
Contradiction. Each emission takes one head, so every post appears once (except dropped twins, P9). Ties
are fine: order needs only "not increasing".
**Which feeds merge**:
- Following: e621 by id, Inkbunny by inbox time. e621 ids rise with creation time: 0 inversions in 420
  posts [M]. Key = (isNew, time).
- Favorites: e621 gives no "favorited at"; its `fav:` search lists by id, which is upload order (checked
  with and without `order:id_desc`). So Both sorts favorites by upload date (`orderby=create_datetime` on
  Inkbunny), and the order chip offers only Newest in Both.
- Not score, popular or random: no shared key, so no Both.
**Following in Both**: key (isNew, time) puts all New posts on top, one divider. `isNew`, `dividerIndex`
and `feedRows` take a per-site test, not one number. Nothing is emitted until both thresholds are known;
a site whose threshold hasn't come in 10 s counts as failed. The merged queue exposes the e621 child's
`rawMax`, `countNewer` and mark query, and forwards `retry`, `cancel`, `dispose`, `setRules`, `patch`,
`remove`. If one site fails: show the other plus a row; Retry restarts the feed (slotting late posts in would
move what you're reading, principle 2). **Superseded in part (2026-11-30)**: first paint, the 1.5 s
wait and the row's words are now UX §10 and ENGINEERING §10; the lemma and the tests below stand.
**Obligations**: a property test (random sorted children, random page sizes and failures → output
non-increasing by key, each input once minus twins); unit tests for each Following condition.

### P9. Cross-posted art shows once, and nothing is wrongly dropped. Rebuilt.
100 recent e621 posts citing Inkbunny: 83 distinct submissions, 36 guest-visible; for 33/36 (92%) an
Inkbunny file has the same MD5 as the e621 post; single-page 24/25 (96%). Misses: multi-page (51 and 2
pages) and one single-page [M].
**Rule**: drop the Inkbunny copy only when a **single-page** submission's file MD5 equals a shown e621
post's MD5 (any of the four hashes Inkbunny keeps per file, as e6-sync's `IB_MD5` does: e621 may hold
the initial upload or a later full file). Everything else is linked, not dropped (multi-page; e621 posts that only cite the link).
A set of shown MD5s per feed (≤ 3,000 posts) catches a twin wherever it lands, with no extra request.
**Limit**: cross-posts with no source link and different bytes show twice.
**Obligations**: unit tests for single-page twin dropped, multi-page kept and linked, same-source
different-bytes kept.

### P10. One e621 request finds a page of Inkbunny posts on e621. Holds.
`md5:a,b,…` with 100 hashes (3.3 KB URL) returned 100 [M]. One request per page of 100, in the existing
e621 lane (2 req/s). 200 untested: stay at 100. Send `full_file_md5`, plus `initial_file_md5` where it
differs (so a page can take two requests); in S3 measure whether `large`/`small` hashes ever add a match
before paying for them.

### P11. Inkbunny artists can be matched to e621 artists. Holds, small sample.
`/artists.json?search[url_matches]=*inkbunny.net/<name>*` found 3 of 4, one stored as
`http://www.inkbunny.net/shouk` for "Shouk", so it ignores case [M]. One request per artist, cached a
week in `bigStorage`. Misses fall back to a same-name suggestion the user confirms.

### P12. The load on Inkbunny and our host stays small. Rebuilt; Gate 0 measures.
Requests to Inkbunny: sign-in 1; watchlist 1; a page of 100 posts 2; ≤ 1 req/s per user. Ten
back-to-back requests all 200 at ~0.48 s [M].
Bytes: the app defaults to quality "original" with 4 preloaded, which would pull full files. So the
adapter uses the screen file as the picture; full only on zoom/Save; the preloader goes through the same
field. Thumbnail ~14 KB [M]; screen file a few hundred KB (sampled PNG 949 KB). A heavy day, 200 posts +
preload at ~0.3 MB: ~60 MB/user. Cloudflare Workers don't bill bandwidth; the limit is 100k requests/day.
Long videos open on inkbunny.net if they misbehave through the Worker.
Safety valves: `IB_OFF`, the per-visit cap, full files on demand.

## 6. JavaScript budget

The first load was 199.5 KB of a 200 KB budget when this was written; main's #61 took it to 190.7 KB (DECISIONS 2026-11-29 Phase 1) (`e2e/budgets.spec.ts`). **All Inkbunny code is a lazy
chunk** loaded only once Inkbunny is on (a source enabled or an Inkbunny route opened), and kept out of
the idle prefetch of other screens that `e2e/budgets.spec.ts` measures separately. The 0.5 KB headroom
won't hold the first-load parts of P6 (route parsing, the id brand's runtime side, the `favs.toggle`
branch, storage guards): **make room first** (move code lazy, trim) in S1 before adding them. Raising the
budget is the owner's call, asked in QUESTIONS.md, never assumed. Measure after every slice.

## 7. Decisions (owner, 2026-11-29)

1. **Pass-through: a Cloudflare Worker.** Off Vercel, so Vercel's no-proxy rule doesn't apply.
2. **Don't email Inkbunny first.** Small personal app; ≤ 1 req/s per user; screen-size pictures.
3. **Sign in with username and password.** One sign-in gets an API sid (reading) and a website session
   (the heart). The Worker's `/web/login` does `GET login.php` → token + cookies → `POST
   login_process.php`, then returns the website session to the app **sealed** by the Worker (§3), which
   the app keeps with the sid in the browser (Remember follows the e621 setting). The password passes through once, never kept.
   The sheet says so in one plain line. PRODUCT.md principle 4 is updated in the same change, to:
   "The user's credentials and data stay in their browser. The one exception: an Inkbunny sign-in
   passes through our own pass-through on its way to Inkbunny, and is never kept there." The sid and
   website cookie live where e621's key does, so the CSP's `'unsafe-inline'` scripts are the same XSS
   exposure as today: no new inline script, no `dangerouslySetInnerHTML` of Inkbunny text.
4. **The heart favorites on Inkbunny.** The Worker's `/web/fav` takes the sealed session, the submission
   id and add/remove; fetches the submission page for a fresh form token; posts
   `submissionfav_process.php`; returns ok / friends-only / signed-out / robot / busy (and a resealed
   session when Inkbunny rotated the cookie). On a robot check at
   sign-in or fav, hearts fall back to "Open on Inkbunny" for the visit; the app never works around it.
   Cross-posted art (P10) can favorite on both sites: the heart does e621, a second control does Inkbunny
   (decided: Inkbunny favorites are public, so a heart shouldn't silently post to both).
5. **First sign-in with 1,911 unread** (confirmed 2026-11-29): the last 7 days are New,
   older sits below the caught-up divider.

## 8. Build order

| Step | What ships | Size |
|---|---|---|
| Gate 0 | The Worker alone: API, pictures with referer and ranges, a video, CORS for our origin. The owner signs in once through it (their own typing) and hearts/un-hearts one post they pick. No app UI until all pass. | 1 session |
| S1 Guest | Lazy chunk, client, adapter, ids; Inkbunny artist pages, public favorites by name, Popular, keyword search; all playable; multi-page as comics. | 2–3 sessions |
| S2 Signed in | Sign-in (decision 3), Following inbox with marker and divider, watches with avatars, your favorites with stars, the heart (decision 4), sign-out and signed-out flows, PRODUCT.md. | 2–3 sessions |
| S3 Bridge | "Also on e621" by hash, e621 tags for the blacklist, e621 heart on cross-posts, Inkbunny favorites into For You, artist bridge. | 2 sessions |
| S4 Both | Sources in Settings, the three-way chip on Following and Favorites, MergedQueue, twins dropped, Following with both markers; a matched post's one heart favorites both sites (owner, 2026-11-30). | 2–3 sessions |
