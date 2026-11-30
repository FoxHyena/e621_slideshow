# Inkbunny: engineering

Draft v2, 2026-11-30 (Phase 3, after Gate 0: the API and website routes moved to Vercel, PLAN §3b).
Builds on
`docs/path-a/ENGINEERING.md` (the app's architecture: §2 stores, §3 lane/feeds/paging, §5 budgets,
§7 PWA) and `PLAN.md` (proofs P1–P12). Section numbers here are referenced from UX.md and the slices.

## 1. Shape

```
app (browser)                         this app's server (Vercel, src/server/ib)      Inkbunny
 src/lib/ib/   lazy chunk "ib"         POST /ib/api/<script>.php  ──────────────────►  api_<script>.php
   client.ts   lane ≤ 1 req/s, sid     POST /ib/web/login|fav|logout ───────────────►  login.php, login_process.php,
   adapt.ts    adaptSubmission → Post   (same-origin; stores nothing, logs nothing;      s/<id>, submissionfav_process.php,
   queue.ts    IbQueue (SlideQueue)      website session sealed under IB_JAR_KEY)         logout_process.php
   ids.ts      PostId brand, siteOf
 src/state/ib.ts       session store   Cloudflare Worker (worker/), pictures only
 src/state/ibFollowing.ts  M and T      GET <W>/img/<path>  ──Referer──────────────►  *.ib.metapix.net
```

Why the split (Q8, TESTING): Inkbunny ends any session used from a Cloudflare Worker, and keeps one
used from a Vercel Function. Pictures need no session, so they stay on the Worker (no Vercel bandwidth
for art). The server side is built and reviewed (Gate 0, REVIEWS "Port to Vercel" rounds 1–3); this
document is about the app side that calls it.

Everything under `src/lib/ib/` and `src/state/ib*.ts` is reachable only through one dynamic import
(§3). The e621 code knows about Inkbunny only through `ids.ts`'s tiny first-load half (§3) and the
`site` field on `Post`.

## 2. Modules

| Module | Job | Notes |
|---|---|---|
| `src/lib/ib/ids.ts` (first load, < 0.5 KB) | `type E6Id`, `type IbKey`, `type PostId = E6Id \| IbKey`; `ibKey(sub, page)` = `−(sub·10,000 + page)`; `siteOf(post \| id)`; `submissionOf`, `pageOf`; `e6Number(id)` (the only way an e621 call gets a number; throws on an IbKey) | P6 brand. `Post.id: PostId`. |
| `src/lib/ib/client.ts` | `ibCall(script, fields, { lane, signal })` → JSON; the Inkbunny lane; error map (§7); guest session bootstrap (`login` guest + `userrating` Adult on) and silent renewal on error 2 (O3.1) | POSTs `URLSearchParams` to `IB_API` (`/ib`, `src/lib/ib/api.ts`) + `/api/<script>.php`, same-origin; never builds an inkbunny.net URL (O1.1) |
| `src/lib/ib/adapt.ts` | `adaptSubmission(sub, page) → Post` (PLAN P5); `ibImage(url)` rewrites `https://<any>.ib.metapix.net/<path>` → `${W}/img/<path>`, anything else → null | Inkbunny names a regional mirror (`va.` from Vercel, `sf.` from home; full files redirect to `tx1.`): keep the path only. The Worker fetches `sf.` and follows redirects within `*.ib.metapix.net`. Screen file in `files.original` and `files.sample`, full in `ib.full` (P12) |
| `src/lib/ib/queue.ts` | `IbQueue implements SlideQueue`: search → `api_submissions` for the page's ids (≤ 100) → adapt → `acceptPost` (blacklist, media) | one `rid` per feed; error 4 → re-search and skip shown ids (O7.4) |
| `src/lib/ib/feeds.ts` | feed specs: artist gallery / scraps, favorites by name, Popular (`orderby=favs`, `dayslimit`), keyword search, Following inbox, your favorites | registered with `registry.custom(key, make)`; keys start `ib:` |
| `src/lib/ib/following.ts` | pure: `inboxTime(sub)` = `unread_datetime`, `isUpdated(sub)`, `isNewIb(post, T)`, `dividerIndexIb`, `normTime` | P7, settled live (O6): `api_search` with `unread_submissions=yes` returns `unread_datetime` as `YYYY-MM-DD hh:mm:ss.f+00` with **4 to 6** fraction digits (trailing zeros dropped), so `normTime` pads the fraction to 6 before any compare. `updated` came back null on all 5, so "Updated" = `last_file_update_datetime` later than `create_datetime` (to the second). `api_submissions` carries no inbox time: the inbox order and time come from the search page |
| `src/lib/ib/web.ts` | `webLogin(u, p)`, `webFav(session, id, add)`, `webLogout(session)` → the server's results | POSTs to `/ib/web/*`; the session is the server's sealed blob; a reply with a new `session` replaces it, `signed-out` drops it |
| `src/state/ib.ts` | session store: `{ sid, user, member, session (sealed), remember, robot }`; sign-in, sign-out (calls `/web/logout` and `api_logout`, then forgets both whatever they answer), "Inkbunny signed you out" | sid + blob saved only with Remember, like e621's key (`e6ss:v1:ib-creds`) |
| `src/state/ibFollowing.ts` | marker M per account (`ib-seen:<user>`), threshold T (12 h), first sign-in T = now − 7 days | O7.* |
| `src/state/favs.ts` (changed) | `toggle` branches on `siteOf(post)`; Inkbunny overlay/server maps keyed by `submissionOf(id)`; the Inkbunny call is a dynamic import of `lib/ib/web` | O6.3; `reset()` clears both (OR.2) |

## 3. The lazy-chunk boundary

- **One door**: `src/shell/lazy.ts` gains `const ib = () => import("@/lib/ib")` (an index that
  re-exports client, adapt, queue, feeds, web and the `ib*` stores) and `IbScreens` (artist page, search
  tab, sign-in sheet) as `lazy()` components in the same chunk. Nothing else imports `src/lib/ib/*`
  statically except `ids.ts` (pure, tiny).
- **Is Inkbunny here at all**: `IB_WORKER` (`NEXT_PUBLIC_IB_WORKER`, build time) set. Unset → no
  Inkbunny UI, no Sources row, CSP unchanged. Production has it unset until launch; at launch the owner
  sets it together with the server's `IB_ON=1` (PLAN §3b). A build with the UI but the routes off answers
  `{result:"off"}` (§7).
- **When it loads**: only when Inkbunny is on (`prefs.sources.ib`, or a remembered Inkbunny session) or
  an Inkbunny route/param is opened (`/ib-post`, `/ib-comic`, `/ib-artist`, `play=ib…`). It is **not**
  in `prefetchScreens()`'s idle list unless Inkbunny is on, so the idle-prefetch budget is unchanged for
  everyone else (OR.1).
- **First-load parts** (measured in S1, budget 200 KB, now 190.7): `ids.ts`, the `ib…` branches in
  `routes.ts`, the `siteOf` guards at the P6 call sites, `favs.toggle`'s branch, the Sources toggle.
  Target < 2 KB gzip.
- e2e (OR.1): with Inkbunny off, a cold load and the idle prefetch request no chunk containing
  `IbQueue` (checked by a marker string in the chunk) and no request goes to the Worker origin.

## 4. The lane

`client.ts` keeps its own sequential chain (the server's limits, per client and per sign-in, are a
second line: PLAN §3b), a copy of the e621 lane's rules: priorities `user > page >
bg`, aging 3 s, `AbortSignal` removal, **minimum gap 1,000 ms** (≤ 1 req/s per tab), back-off 30 s on
429 / 503 / 1015 / 1027 / `{"result":"busy"}` for every Inkbunny feed (O12.1). Batches: `api_submissions`
≤ 100 ids. Pictures don't use the lane (the browser fetches `<img>`/`<video>` from `/img/`); the
**per-visit cap** (600 pictures, O12.4) counts adapted posts shown, and past it Inkbunny feeds show
"Inkbunny is resting" instead of more pages.

## 5. Routes and URLs

| URL | Screen | Notes |
|---|---|---|
| `/ib-artist/<name>` | Inkbunny artist page (gallery, scraps tabs) | names are `[\w-]+` on Inkbunny |
| `/ib-post/<sub>` and `/ib-post/<sub>/<page>` | post page | real `src/app/ib-post/[...slug]/page.tsx` |
| `/ib-comic/<sub>` | multi-page submission as a comic | real page file |
| `?play=ib<sub>.<page>`, `?view=…`, `?read=ib<sub>-<page>` | overlays | parsed beside the e621 forms; e621 patterns untouched (O6.4) |
| `/search?site=ib&text=…` | Inkbunny keyword search | Search stays one site at a time |

Share links: `/ib-post/<sub>/<page>`. No `/ib-post/[id]/card` link preview (UX.md says so).

## 6. Storage keys (all under `e6ss:v1:`)

| Key | Holds | Kept |
|---|---|---|
| `ib-creds` | `{ username, sid, session (sealed blob) }` | only with Remember (follows the e621 Remember setting) |
| `ib-guest` | guest sid | session storage (tab), renewed on error 2 |
| `ib-seen:<user>` | marker M (µs string) | per account, with Remember |
| `ib-threshold:<user>` | T + set-at | 12 h |
| `sources` (in prefs) | `{ e6: true, ib: false }` | always (no secret) |
| `ib-artist-bridge:<name>` (bigStorage) | e621 artist match | a week (S3) |

Nothing Inkbunny-related is written for a user who never turns it on.

## 7. Error map (Inkbunny / Worker → what the user sees)

| Signal | Where | User sees |
|---|---|---|
| `error_code` 0 at login | `api_login` | "Inkbunny didn't accept that sign-in. Check the password, that **Enable API Access** is on, and any **Allowed IP Range** in your Inkbunny settings." (O3.3) |
| 1 / 2 (no or bad sid), guest | any | nothing: renew the guest sid, retry once (O3.1) |
| 1 / 2, member | any | "Inkbunny signed you out" + Sign in again (O3.2) |
| 4 (rid expired) | paging | nothing: re-search, skip shown (O7.4) |
| 41 (too many ids) | `api_submissions` | a bug: never sent (batches ≤ 100) |
| HTTP 503 `{result:"off"}` | server (`IB_OFF`, or production before `IB_ON`) | "Inkbunny is switched off for now"; no retry button; e621 untouched |
| HTTP 429 / 503 `{result:"busy"}`, Worker 429 / 1015 / 1027 | server, Worker | "Inkbunny is resting, try later"; Inkbunny feeds pause 30 s; e621 untouched (O12.3) |
| HTTP 502 `{result:"upstream"}` | server | "Can't reach Inkbunny" + Retry |
| HTTP 400 `bad-request`, 403, 404, 405, 413, 415 | server | a bug in the app (or a page not ours): logged to the console as the status only, "Something went wrong" + Retry |
| `robot` | `/web/login`, `/web/fav` | hearts become "Open on Inkbunny" for the visit (OD.4) |
| `friends-only` | `/web/fav` | "Only the artist's friends can favorite this" |
| `signed-out` | `/web/fav` | "Sign in to Inkbunny again to favorite" |
| `refused` | `/web/login` | the API sign-in passed but the website said no: signed in for reading, hearts become "Open on Inkbunny" |
| `changed` | `/web/*` | "Inkbunny's site changed; favoriting is off for now" + Open on Inkbunny (live 2026-11-30: one did, the sign-out became a script; the server now reads Inkbunny's own `general-loggedin` field) |
| network error | browser | "Can't reach Inkbunny" + Retry |
| guest-blocked / friends-only submission | adapt | dropped from feeds (url null); a direct link shows "Sign in to Inkbunny to see this" |

## 8. CSP, service worker, Save/zoom

- `next.config.ts` (done in Gate 0): the Worker's origin is in `img-src` and `media-src` only when
  `NEXT_PUBLIC_IB_WORKER` is set; `connect-src` stays `'self'` + e621, since API calls are same-origin.
  `/ib/*` replies carry `sandbox; default-src 'none'` and `nosniff`. `form-action 'self'` stays.
- Save and zoom fetch the full file with `fetch()`, which `connect-src` doesn't allow for the Worker. So
  a cross-origin `download` link doesn't work either. **S1 decides** between adding the
  Worker origin to `connect-src` (pictures only; the Worker serves nothing else once stripped) and
  showing the full file in an `<img>` for zoom with Save opening it in a new tab. Recommendation: add it,
  after the Worker is stripped to pictures only.
- `public/sw.js` already ignores cross-origin requests (`:96`); a unit/e2e check keeps it so (O4.4).
- The Worker echoes `Access-Control-Allow-Origin` for our origins on `/img/`, so a `fetch()` works once
  `connect-src` allows it; not the e621 `/media` rewrite.

## 8b. The Inkbunny theme (UX §14)

- `globals.css` keeps the e621 tokens in `@theme`; Tailwind 4's utilities read them as CSS variables,
  so a scoped block `[data-site="ib"] { --color-ground: #1b1f20; … }` re-themes everything under it with
  no component changes. About 0.4 KB of CSS; it can live in the lazy chunk's CSS instead (S1 measures;
  the JS budget is untouched either way).
- The screen sets `data-site="ib"` on its root (`<main>`), and on `<html>` while it's the visible screen,
  so sheets, toasts and the tab bar (portalled outside `<main>`) follow. `<meta name="theme-color">`
  switches with it.
- The player and viewer take the feed's site; a Both feed is e621-themed.
- Tests: an e2e that an Inkbunny artist page's computed `--color-gold` is `#73d216` and an e621 page's
  is `#e8c446`; a unit check that every Inkbunny small-text pair in UX §14 is ≥ 4.5:1.

## 9. Testing the app side

- Unit: `src/lib/__tests__/ib-*.test.ts` (adapter per field with a synthetic fixture, ids/brand, P6
  call sites, following/marker, queue paging + rid expiry, error map).
- e2e: `e2e/ib-mock.ts` intercepts the app's own `/ib/**` (`page.route`, so the dev server's routes
  never reach Inkbunny) with synthetic JSON and `{result}` replies, and `${W}/img/**` with
  `e2e/fixtures/img.png` / `clip.webm`, beside `e2e/mock.ts` for e621. `W` in e2e is
  `https://ib-worker.test`, set through `NEXT_PUBLIC_IB_WORKER` in the Playwright web server's env. The
  P1 check: every request to an inkbunny.net or metapix host fails the test.
- Server: `src/server/ib/__tests__` (141 tests: the handler, limits, time limits, the website flows on
  today's page shape).

## P6 call sites (re-grepped 2026-11-29 at 877b651 + the analysis docs)

Every place an id, a post URL or an e621-only assumption decides behaviour. **New** = not in PLAN P6.

| Area | Site | What it does today | Inkbunny needs |
|---|---|---|---|
| Hearts | `src/state/favs.ts:79-89` `toggle`, `:40` `server` map, `:27` `favedOf` | keys overlay + server by `post.id`; calls `addFavorite`/`removeFavorite` (`client.ts:338/346`) | branch by site inside `toggle`; Inkbunny keys by `submissionOf(id)` |
| Hearts | `PostCard.tsx:92,126`; `PostMenu.tsx:54`; `Player.tsx:292`; `Viewer.tsx:569,612` | call `favs.toggle(post)` | unchanged (never decide the site) |
| Hearts | `favs.ts:100-110` `getFavs` → `reset()` on account change | clears overlay | also clears Inkbunny overlay; Inkbunny sign-out triggers it too |
| Routes | `src/nav/routes.ts:55-68` `play=`, `read=` (`:57`), `view=` (`:68` `^\d+$`) | e621 numbers | `ib<sub>.<page>` forms beside them |
| Routes | `routes.ts:106` `post`/`comic` `^[1-9]\d{0,9}$` | e621 numbers | `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>` + real page files in `src/app/` |
| Storage | `src/lib/storage.ts:203` `loadRanked` ids `> 0` | For You | stays e621-only |
| Storage | `storage.ts:220-224` `loadFeedHead` (`p.id > 0 && p.files?.original`) | drops non-e621 posts | accept site-tagged ids where Inkbunny posts appear |
| Storage | `storage.ts:209-218` `loadMarker`/`loadLocalSeen` (`seen:<user>`) | e621 marker | Inkbunny marker is its own key `ib-seen:<user>` |
| Blacklist | `src/lib/query/blacklist.ts:122-125` `id:`, `score:` | e621 metatags | don't apply to Inkbunny posts |
| Links | `postPageUrl`: `PostMenu.tsx:86,107`, `Player.tsx:388`, `sheets.tsx:382`, `PostPage.tsx:341` | e621 URL | Inkbunny `s/<sub>` URL by site |
| Links **new** | `artistPageUrl`: `ArtistsScreen.tsx:291`, `ArtistPage.tsx:384` | "Open on e621" for an artist | Inkbunny artist pages say "Open on Inkbunny" |
| Share | `screens/actions.ts:104` `sharePost`; **new** `PostCard.tsx:359` copy link | `/post/<id>` | `/ib-post/<sub>/<page>` |
| Share **new** | `ComicPage.tsx:123` | `/comic/<id>` | `/ib-comic/<sub>` |
| Fetch by id | `Viewer.tsx:78,88` (`String(p.id) === id`, `searchPosts("id:…")`); `PostPage.tsx:57` **new**, `:379` (`-id:`) | e621 search | fetch by site; "more by" per site |
| Fetch by id **new** | `TunePicture.tsx:124` | e621 ids | For You only: stays e621-only |
| Sheets | `screens/feedParts.tsx:248` `postSheet` `/^(?:post\|tile):(\d+)$/` (PLAN named `PostMenu.tsx:25-31`, which only consumes it) | digits only | parse a site-tagged id |
| Following | `screens/Following.tsx:203` (`rawMax`), `:293-300` (mark seen), `:325-330` (`Number(play)`, `id > threshold`) | e621 ids | per site |
| Scroll restore | `feed/FeedView.tsx:412-414` "newest first ⇔ ids go down" | id order | dates, or per-site keys |
| For You | `recommend/rank.ts:42` `byRank` id tiebreak; `ForYou.tsx:274` `saveRanked`; `recommend/restore.ts:86` | e621 | prove it never receives an Inkbunny post |
| Comics | `feed/comics.tsx:122-136` `useComic` (pools); `:250` `id:` batches | e621 pools | multi-page submission is its own source |
| SW | `public/sw.js:96` `url.origin !== self.location.origin → return` | ignores cross-origin | already leaves the Worker origin alone; test it (O4.4) |
| Query | `query/build.ts:33` `newest: null`; `:96` `favoritesTags` | e621 | stay e621-only |
| CSP | `next.config.ts:64-66` connect/img/media-src | e621 hosts | add `NEXT_PUBLIC_IB_WORKER` origin only when set |
| Media rewrite | `next.config.ts:107` `/media/…` md5-shaped paths | e621 Save/zoom | Inkbunny Save/zoom goes to the Worker `/img/` |
| Harmless | `Avatar seed post:${id}` (`PostCard.tsx:210`, `PostPage.tsx:248`, `PostMenu.tsx:41`), `previewCard.tsx:26` | seeds only | none (`/post/[id]/card` gets no Inkbunny preview: UX.md) |

## Worker notes

The Worker (`worker/`, version 9bb4db01) still has its API and website routes; the app no longer calls
them. Follow-up before launch: strip it to `/img/` only (a Worker change: code and security rounds, and
the owner's yes before the deploy). Cloudflare facts used are in REVIEWS Gate 0 and the Worker's own
comments.
