# Obligations

One row per proof obligation in PLAN §5 (and the decisions in §7 that carry one). A slice can't close
with one of its rows empty. Status: `open` · `test written` · `passing` · `owner check`.
Worker tests live in `worker/test/`, app unit tests in `src/lib/__tests__/` (or next to the module),
e2e in `e2e/`.

| id | Proof | Obligation | Slice | Test (file › name) | Status |
|---|---|---|---|---|---|
| O1.1 | P1 | Every Inkbunny request goes to the Worker origin; none to inkbunny.net or metapix directly | S1 | src/lib/__tests__/ib-client.test.ts › everything goes to the app's own /ib routes; ib-adapt.test.ts › ibImage (every picture through the Worker); e2e/ib-screens.spec.ts › the artist page… and nothing leaves for Inkbunny itself (`watchHosts`: no request to inkbunny.net, *.metapix.net or a host the mocks don't own); › Search on Inkbunny: autocomplete rows… | passing |
| O2.1 | P2 | `/api/*` is POST only (GET → 405) | worker/test/routes.test.ts › is POST only: GET is 405 | passing |
| O2.2 | P2 | Script allowlist: the 8 scripts pass, anything else 404 | worker/test/routes.test.ts › passes each allowlisted script…; refuses scripts off the allowlist | passing |
| O2.3 | P2 | CORS echoed for an allowed origin only (exact list, preview RE, LAN RE); absent otherwise; `Vary: Origin`; `OPTIONS` preflight | worker/test/routes.test.ts › echoes Access-Control-Allow-Origin for allowed origins only…; answers a preflight…; anchors the configured regexes | passing |
| O2.4 | P2 | Per-IP rate limit on `/api/login.php` and `/web/*`, looser one on everything; over the limit → 429 | worker/test/routes.test.ts › 429s when the all-routes limiter says no…; puts sign-ins…behind the login limiter; limits member sign-ins per username…; keys IPv6 clients by their /64 | passing |
| O2.5 | P2 | Live: deployed Worker returns a guest sid to `curl -F username=guest -F password=`; a browser on localhost:3630 reads it | Gate 0 | TESTING.md | open |
| O3.1 | P3 | Error 2 on a guest session renews it silently | S1 | ib-client.test.ts › a stale guest costs one renewal for every call that met it | passing |
| O3.2 | P3 | Error 2 on a member session → "Inkbunny signed you out" + Sign in again | S2 | | open |
| O3.3 | P3 | Error 0 at sign-in names password, "Enable API Access" and the IP range | S2 | | open |
| O3.4 | P3 | Owner: member sid and website cookie keep working through the Worker over a day | S2 → before Phase 6 | STATE "Owner checks pending" | open |
| O4.1 | P4 | Image path must match `^(files\|thumbnails\|usericons)/[\w./-]+$`, no `..`; else 404 | worker/test/img.test.ts › accepts files, thumbnails and usericons paths only | passing |
| O4.2 | P4 | Image route sets `Referer: https://inkbunny.net/`; forwards Range / If-None-Match / If-Modified-Since; returns 200/206/304 with the listed headers; streams | worker/test/img.test.ts › fetches sf.ib.metapix.net with Inkbunny's Referer…; forwards Range and validators…; streams the upstream body; answers 304 and 204 with a null body…; drops Content-Length when upstream was compressed | passing |
| O4.3 | P4 | Image route: allowed Origin, else allowed Referer origin, else 403 (hotlink refused) | worker/test/img.test.ts › lets in an allowed Origin, else an allowed Referer origin, else refuses | passing |
| O4.4 | P4 | The service worker leaves the Worker origin alone | S1 | src/lib/__tests__/ib-sw.test.ts › never answers for the Worker's pictures or the app's /ib routes | passing |
| O4.5 | P4 | Live: thumbnail, screen, full file and a video through the Worker; Range → 206; video seeks in the pane | Gate 0 | TESTING.md | open |
| O5.1 | P5 | `adaptSubmission`: one unit test per field (created_at ISO + raw µs, rating, screen file as picture, full for zoom/Save, sample/preview shapes, ext from mimetype, Flash/audio/writing → other, fav_count, is_favorited, score zero, artist tag, keywords → general with underscores, description plain text, hidden/friends-only/guest-blocked → url null, `site: "ib"`, strings parsed) — synthetic fixture | S1 | src/lib/__tests__/ib-adapt.test.ts (13 field tests, synthetic fixture) | passing |
| O5.2 | P5 | Live: one video submission's mimetype, file fields and playback | Gate 0 | TESTING.md | open |
| O6.1 | P6 | Id brand (`E6Id`, `IbKey`, `PostId`): a stray `Math.abs` / `> 0` on a `PostId` fails to compile (type test) | S1 | src/lib/__tests__/ib-ids.test.ts › the sign can't be read by accident (`@ts-expect-error`, checked by `pnpm typecheck`) | passing |
| O6.2 | P6 | `id = −(submission × 10,000 + page)`; `siteOf`, `submissionOf`, `pageOf` round-trip | S1 | src/lib/__tests__/ib-ids.test.ts › an Inkbunny key is…; siteOf, submissionOf and pageOf round-trip; keys never collide…; refuses what isn't an id | passing |
| O6.3 | P6 | `favs.toggle` decides the site; Inkbunny overlay keyed by submission: faving page 3 lights page 1's heart | S2 | | open |
| O6.4 | P6 | Routes: e621 patterns unchanged (old URLs parse the same); `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>`, `view=`/`read=`/`play=` `ib<sub>.<page>` forms; real page files so a reload doesn't 404 | S1 | src/lib/__tests__/ib-routes.test.ts (all six); page files `src/app/ib-*`; `read=` waits for the Inkbunny reader (S1c) | partly: `read=` open |
| O6.5 | P6 | Storage: `loadFeedHead` keeps Inkbunny posts where they can appear; `loadRanked` stays e621-only | S1/S2 | S1f: no Inkbunny feed saves a first page (Following's inbox is S2), so `loadFeedHead` is unchanged; DECISIONS "S1f" | open (S2) |
| O6.6 | P6 | Blacklist: e621-only metatags (`id:`, `score:` …) neither hide nor match Inkbunny posts | S1 | ib-queue.test.ts › e621-only metatags never match (`blacklist.ts` E6_ONLY) | passing |
| O6.7 | P6 | Links/share/reload/sheets build Inkbunny URLs and fetch by site (every call site in ENGINEERING.md "P6 call sites") | S1 | ib-post-modules.test.ts › links, shares and names by the post's site; every link it writes parses back (`src/nav/postLinks.ts`); fetch by site and the reload of `/ib-post` wait for S1g; S1f: ib-screens.test.ts › share links for Inkbunny's results (`shareUrlFor`, `decodeResults`); › a held tag on an Inkbunny feed, by site (open, search with spaces, `ib:<name>`, no pin); e2e › a tag held on an Inkbunny card | partly |
| O6.8 | P6 | Following `rawMax`, `Number(play)`, `id > threshold` go per site | S2 | | open |
| O6.9 | P6 | Scroll restore reads the order per site, by submission id within Inkbunny (not "ids go down" across sites); For You never receives an Inkbunny post | S1 | scroll restore: ib-post-modules.test.ts › scroll restore (`nearestOlder`, per site, by submission id; `FeedView.tsx` revealer, `idSeed`); ib-screens.test.ts › For You never receives an Inkbunny post (`acceptPost` with `only: e6`; `IdListQueue` and `RecommendedQueue` drop one a fetch returns; a source scan of For You's code) | passing |
| O6.10 | P6 | Multi-page submissions are their own comic source | S1 | | open |
| O6.11 | P6 | `order:newest` null token and `favoritesTags` stay e621-only | S1 | | open |
| O6.12 | P6 | One unit test runs one Inkbunny post through each module above | S1 | src/lib/__tests__/ib-post-modules.test.ts (links, routes, blacklist, heart, pictures, sheets, seeds, the card, the slide); S1f's screens are in ib-screens.test.ts (feeds, codec, autosuggest, tags, share, For You) and ib-states.test.ts (the words by cause, rendered) and e2e/ib-screens.spec.ts; S1g's join it | partly |
| O7.1 | P7 | T vs M: New when inbox time > T; T fixed for the session (12 h); M only moves forward | S2 | | open |
| O7.2 | P7 | Times compare as fixed-width µs strings: two times 1 µs apart order correctly | S2 | | open |
| O7.3 | P7 | `updated` submission is New again, labelled "Updated" | S2 | | open |
| O7.4 | P7 | rid expiry (error 4): re-search, skip shown ids, no repeats | S2 | ib-queue.test.ts › an expired search is searched again from the top, and nothing shows twice | passing (ahead of S2) |
| O7.5 | P7 | First sign-in: T = now − 7 days | S2 | | open |
| O7.6 | P7 | Owner: inbox time field name and format (dev page, Gate 0); order and times of first 100 (S2) | Gate 0, S2 | TESTING.md | open |
| O8.1 | P8 | Property test: random sorted children, random page sizes and failures → output non-increasing by key, each input once minus twins | S4 | | open |
| O8.2 | P8 | Following in Both: per-site `isNew`/`dividerIndex`/`feedRows`; nothing emitted before both thresholds; 10 s → failed; e621 child's `rawMax`/`countNewer`/mark exposed; forwards retry/cancel/dispose/setRules/patch/remove; one site failing → "Inkbunny posts are missing · Retry" | S4 | | open |
| O9.1 | P9 | Single-page twin (any of 4 hashes = shown e621 MD5) dropped | S4 | | open |
| O9.2 | P9 | Multi-page kept and linked | S3/S4 | | open |
| O9.3 | P9 | Same source, different bytes kept | S4 | | open |
| O10.1 | P10 | `md5:` lookup ≤ 100 hashes per request, in the e621 lane; `initial_file_md5` added only where it differs | S3 | | open |
| O11.1 | P11 | Artist bridge by `url_matches`, cached a week in `bigStorage`; same-name guess needs confirm | S3 | | open |
| O12.1 | P12 | Inkbunny lane ≤ 1 req/s per user, batches of 100 | S1 | ib-client.test.ts › a second apart or more; ib-queue.test.ts › one api_submissions call per 100 ids | passing |
| O12.2 | P12 | Picture = screen file; preloader uses the same field; full only on zoom/Save | S1 | ib-post-modules.test.ts › the player's slide shows the screen file, never the full one; ib-adapt.test.ts (screen file as picture); Zoom/Save in S1g | partly |
| O12.3 | P12 | `IB_OFF=1` → every route 503; app treats 503 / 429 / 1015 / 1027 as "Inkbunny is resting", e621 untouched | Worker: worker/test/routes.test.ts; app: ib-client.test.ts › the error map (off, busy 429/503/5xx, 30 s back-off); S1f: ib-states.test.ts (words by cause; e621's panels unchanged), ib-screens.test.ts › IbQueue: the total and Try now; e2e/ib-screens.spec.ts › every cause, by its words (busy with Try now, unreachable, off, a bug) | passing |
| O12.4 | P12 | Per-visit picture cap in the app | S1 | ib-queue.test.ts › stops at 600 submissions a visit, across feeds; S1f: ib-states.test.ts (the cap's words, as a row and a panel, no button); e2e/ib-screens.spec.ts › the per-visit cap: the feed ends on 'You've seen a lot from Inkbunny this visit' (the player's end card is S1g) | partly |
| OW.1 | §3 | Strip `Cookie`, `Authorization`, `X-Forwarded-*` on `/api` and `/img`; drop `Set-Cookie` everywhere except `/web/login`'s returned value (in the body) | worker/test/routes.test.ts › forwards no Cookie, Authorization or X-Forwarded-*; drops Set-Cookie…; worker/test/web.test.ts › /web/login …returns the session | passing |
| OW.2 | §3 | Upstream fetches use `redirect: "manual"`; off-host redirects refused; `/web/login` follows on-host hops itself | worker/test/routes.test.ts › refuses an upstream redirect; worker/test/web.test.ts › refuses a redirect off inkbunny.net; repeats the POST on a 307 | passing |
| OW.3 | §3 | Submission ids digits only before a URL is built | worker/test/web.test.ts › takes digits-only submission ids | passing |
| OW.4 | §3 | Nothing logged: no `console.*` in the Worker; `observability.enabled = false` in config | worker/test/web.test.ts › nothing logged (3 tests) | passing |
| OW.5 | §7.4 | Robot-check markers detected at `/web/login` and `/web/fav` → `robot` result, no retry | worker/test/web.test.ts › stops at a robot check on the form…; reports a robot check after sign-in…; on the sign-in reply itself; maps the replies; detects robot checks by their live markers | passing |
| OW.6 | §7.4 | `/*-secure- … */` unwrapped; `yes` → ok, `mod` → friends-only | worker/test/web.test.ts › unwraps /*-secure- … */; maps the replies | passing |
| OW.7 | §3, §7.3 | The website session leaves the Worker only sealed (AES-GCM, `JAR_KEY`); `/web/fav` takes only a session it sealed, under 400 days old; no key → 503 | Gate 0 | worker/test/web.test.ts › answers signed-out…for a session it didn't seal…; seals and opens a session…; refuses to run without the sealing key | passing |
| OW.8 | §3 | Body read capped at 16 KB while streaming; sign-in fails closed without its limiter; any internal error → 502 with CORS | Gate 0 | worker/test/routes.test.ts › caps a chunked body…; fails closed…; a limiter that throws… | passing |
| OW.9 | §3 | A sign-in carries exactly one `username` and one `password`; the API sign-in body sent on is rebuilt from them; names keyed by a skeleton | Gate 0 | worker/test/round2.test.ts › sign-in fields can't be smuggled… (6 tests); round3.test.ts › client keys and name keys | passing |
| OW.10 | §3, §7.3 | A bad `JAR_KEY` or a missing `SIGNIN_CEILING` → 503 before anything goes upstream; a reseal keeps the first time; `/web/logout` follows only inkbunny.net's own sign-out link, and says ok only on a plain signed-out page; challenges read as robot | Gate 0 | worker/test/round2.test.ts › fail closed; sessions; round3.test.ts › Cloudflare challenges…; signed-out and sign-out only on a plain Inkbunny page | passing |
| OD.3 | §7.3 | Sign-in by `fetch` (no form post); password never in a URL, log or storage; PRODUCT.md principle 4 updated in the same commit | S2 | | open |
| OD.4 | §7.4 | Heart states: ok, friends-only, signed out, robot check → "Open on Inkbunny" for the visit | S2 | | open |
| OR.1 | §2 GOAL | Inkbunny off: no Inkbunny chunk downloaded (e2e); first load ≤ 200 KB | every slice | e2e/ib-chunk.spec.ts (off: no marker chunk, no /ib calls; on: the idle prefetch brings it); first load 193.1 KB (S1d) | passing |
| OR.2 | §2 GOAL | `favs.reset()` clears Inkbunny overlays too | S2 | | open |
