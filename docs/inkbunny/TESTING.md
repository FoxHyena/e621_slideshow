# Testing

Manual checks and their results. Screenshots go in `docs/inkbunny/shots/` (placeholder art only).

## Gate 0 — the Worker, live (guest only unless marked)

Worker URL: _not deployed yet_ (`<W>` below). Run from the repo root. No real art is saved anywhere:
`curl` output goes to `/dev/null` and only status lines and headers are recorded.

| # | Check | Command / how | Expect | Result |
|---|---|---|---|---|
| G1 | Guest sid (P2) | `curl -s -X POST -H 'Origin: https://e621.cumdump.dog' -F username=guest -F password= <W>/api/login.php` | JSON with `sid` | |
| G2 | Adult on for guest | `api_userrating` with `tag[2]..tag[5]=yes` and the sid | no error | |
| G3 | Search through it | `api_search` with the sid, `submissions_per_page=5` | 5 results | |
| G4 | Made-up sid | `api_search` with `sid=notreal` | `error_code` 2 | |
| G5 | File hosts | every `file_url_*`, `thumbnail_url_*`, `user_icon_url_*` in G3's results is on `sf.ib.metapix.net` | one host (else widen the image route) | |
| G6 | Thumbnail, screen, full (P4) | `curl -s -o /dev/null -D - -H 'Origin: …' <W>/img/<path>` for each | 200, image content type | |
| G7 | Range | same with `-H 'Range: bytes=0-99'` | 206, `Content-Range` | |
| G8 | Revalidation | same with `If-None-Match: <etag>` | 304 | |
| G9 | Compression | response headers of G6: `Content-Encoding` absent, `Content-Length` = bytes received | match | |
| G10 | One video (P4, P5) | a guest-visible video submission: `mimetype`, file fields; plays and seeks in the browser pane | plays, seeks | |
| G11 | CORS from the app | browser pane on `localhost:3630`: `fetch(<W>/api/login.php)` reads the sid | reads | |
| G12 | CORS refused | same fetch with a disallowed Origin (curl) | no `Access-Control-Allow-Origin`, 403 | |
| G13 | Hotlink refused | `curl -H 'Referer: https://example.com/' <W>/img/<path>` | 403 | |
| G14 | Off-list script | `POST <W>/api/delsubmission.php` | 404 | |
| G15 | GET refused | `curl <W>/api/login.php` | 405 | |
| G16 | Login limit | 12 quick guest logins | the 11th or later 429 (approximate, per location) | |
| G17 | Smuggled field | `POST <W>/api/login.php` with `username=guest&username=x&password=` | 400, nothing sent on | |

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
