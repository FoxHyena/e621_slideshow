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

## Gate 0 — owner, on the dev page (`/dev/ib-check`)

The owner types; the agent reads only the page's visible result text.

| # | Check | Expect | Result |
|---|---|---|---|
| O1 | API sid obtained | yes | |
| O2 | Website session obtained | yes (or robot check → DECISIONS fallback) | |
| O3 | Robot check | no | |
| O4 | Fav a submission the owner picks | ok | |
| O5 | Unfav it | ok; owner confirms on inkbunny.net | |
| O6 | Inbox: first 5 items' field names and time format (P7) | an inbox time field, or the P7 fallback | |
| O7 | Sign out | website sign-out `ok`, API sign-out `yes`; on inkbunny.net the session is gone | |
