# Inkbunny: engineering

Draft v6, 2026-11-30 (Phase 3: after Gate 0, and after review rounds 1–4; REVIEWS "Phase 3").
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
| `src/lib/ib/ids.ts` (first load, < 0.5 KB; also `ibPageUrl(sub)`, `ibArtistUrl(name)`, the inkbunny.net link builders the P6 "Links" rows use) | `type E6Id`, `type IbKey`, `type PostId = E6Id \| IbKey`; `ibKey(sub, page)` = `−(sub·10,000 + page)`; `siteOf(post \| id)`; `submissionOf`, `pageOf`; `e6Number(id)` (the only way an e621 call gets a number; throws on an IbKey) | P6 brand. `Post.id: PostId`. |
| `src/lib/ib/client.ts` | `ibCall(script, fields, { lane, signal })` → JSON; the Inkbunny lane; error map (§7); guest session bootstrap (`login` guest + `userrating` Adult on) and silent renewal on error 2 (O3.1) | POSTs `URLSearchParams` to `IB_API` (`/ib`, `src/lib/ib/api.ts`) + `/api/<script>.php`, same-origin; never builds an inkbunny.net URL (O1.1) |
| `src/lib/ib/adapt.ts` | `adaptSubmission(sub, page) → Post` (PLAN P5); `ibImage(url)` rewrites `https://<any>.ib.metapix.net/<path>` → `${W}/img/<path>`, anything else → null | Inkbunny names a regional mirror (`va.` from Vercel, `sf.` from home; full files redirect to `tx1.`): keep the path only. The Worker fetches `sf.` and follows redirects within `*.ib.metapix.net`. Screen file in `files.original` and `files.sample`, full in `ib.full` (P12) |
| `src/lib/ib/queue.ts` | `IbQueue implements SlideQueue`: search → `api_submissions` for the page's ids (≤ 100) → adapt → `acceptPost` (blacklist, media) | one `rid` per feed; error 4 → re-search and skip shown ids (O7.4) |
| `src/lib/ib/feeds.ts` | feed specs: artist gallery / scraps, favorites by name, Popular (`orderby=favs`, `dayslimit`), keyword search, Following inbox, your favorites | registered with `registry.custom(key, make)`; keys start `ib:` |
| `src/lib/ib/following.ts` | pure: `inboxTime(sub)` = `unread_datetime`, `isUpdated(sub)`, `isNewIb(post, T)`, `normTime`; **in S2** `isNew`, `dividerIndex` and `feedRows` (`following/feed.ts:21,50-52`) take a `(post) => boolean` instead of a number, so the Inkbunny inbox folds runs and places its divider with them; §10 reuses it | P7, settled live (O6): `api_search` with `unread_submissions=yes` returns `unread_datetime` as `YYYY-MM-DD hh:mm:ss.f+00` with **4 to 6** fraction digits (trailing zeros dropped), so `normTime` pads the fraction to 6 before any compare. `updated` came back null on all 5, so "Updated" = `last_file_update_datetime` later than `create_datetime` (to the second). `api_submissions` carries no inbox time: the inbox order and time come from the search page |
| `src/lib/ib/web.ts` (S2a: `webLogin`, `webLogout`; `webFav` is S2c; the lane's `ibLogin`/`ibLogout` are `own` tasks in `client.ts`, DECISIONS "S2a") | `webLogin(u, p)`, `webFav(session, id, add)`, `webLogout(session)` → the server's results | POSTs to `/ib/web/*`; the session is the server's sealed blob; a reply with a new `session` replaces it, `signed-out` drops it |
| `src/state/ib.ts` | session store: `{ sid, user, member, session (sealed), remember, robot }`; sign-in, sign-out (bumps the epoch when it starts; calls `/web/logout` and `api_logout`, which carries the member sid explicitly and skips the epoch check, then forgets both whatever they answer), "Inkbunny signed you out" | sid + blob saved only with Remember, like e621's key (`e6ss:v1:ib-creds`) |
| `src/state/ibFollowing.ts` | marker M per account (`ib-seen:<user>`), threshold T (12 h), first sign-in T = now − 7 days | O7.* |
| `src/state/favs.ts` (changed) | one `favKey(post)`: e621 → its id, Inkbunny → `ibKey(sub, 0)` (negative, so the shared `Map<number>`s never collide); `favedOf` and every direct reader (`Following.tsx:239`) go through it; `toggle` branches on `siteOf(post)`; the "Sign in to favorite" gate (`favs.ts:53-55`) goes by the post's site; the Inkbunny call goes through `lazy.ts`'s `ib()` | O6.3; `reset()` clears both (OR.2) |
| `src/state/ibFlags.ts` (first load, tiny) | `{ on, signedIn, hearts: "ok" \| "open" }`, a plain store the heart buttons, gates (P6 "Hearts") and the theme read without loading the chunk; `picture(ok)`, the sink every Inkbunny `<img>`/`<video>` reports to (§4) | **hydrated synchronously at module init** from `prefs.sources.ib` and the presence of `ib-creds` (a cold load knows "signed in" before first paint); then written by `src/state/ib.ts` |
| `src/state/sources.ts` (first load, pure) | `sourcesMode({ e6, ibOn, ibSignedIn })` → UX §16's row 1–6, `siteChoice(mode, saved)`, `feedSite(mode, choice)` (S5: the app-wide switch replaced the per-screen chips) | Following, Favorites, the sidebar badge and `themeFor` read it; a unit test walks UX §16 row by row |
| `src/state/ibWatches.ts` (chunk) | the Inkbunny watchlist (`api_watchlist`, by user id), for Artists › Following | kept apart from `follows` (a set of lower-cased e621 names, `follows.ts:69`): one list per site, merged only for display |
| `src/nav/routes.ts` (changed) | `postParam(post)`, `matchesParam(post, param)`, `postRoute(post)`, `artistRoute(post, name)`, `searchRoute(site, q)`; `Read` becomes `{ site: "e6", pool, page } \| { site: "ib", sub, page }`; `SETTINGS_SECTIONS` gains `"sources"` (today `/settings/sources` parses as not found, `:11`, `:84`) | every route writer goes through these (P6 table "Route writers") |
| `src/nav/theme.ts` (first load, pure) | `themeFor(top, { site, mode })` → `"e6" \| "ib"`, UX §14's table: `top` is the overlay entry if any (a `view=ib…` over a Both feed is Inkbunny; a viewer opened from the player takes the player's), else `cur`; `site` is the switch's saved pick (S5; colours follow the switch, a link keeps its own site's); `mode` from `sourcesMode` for "Inkbunny the only one signed in" | the Shell subscribes to prefs, `ibFlags` and the e621 session; a unit test walks the table, including Search home on Inkbunny and §16 row 3 |
| `src/nav/theme.ts` `ownSite(screen)`, `switchFace(screen, choice)` (2026-12-21) | the side a page is on by itself, and what the switch shows over it; Shell passes the face to the tab bar and the sidebar | a page of one site is part of Both; Results are of exactly one side. The tabs' names still go by the pick |
| `src/shell/switchTo.ts` (the switch's own chunk, 2026-12-21) | `switchTo(next, commit)`: what a pick does; `flickFrom(face)` | one look-up at a time, ended by another pick, by leaving the page and after 15 s; `setSite` and `nav.replace` land in one View Transition; Try again lifts both lanes' pauses |
| `src/lib/ib/cross.ts` (chunk, 2026-12-21) | `crossTo(screen, from, to, deps)` → the page on the other site, or why there is none; throws when a site didn't answer | remembers one trip there and back, so the way back asks nobody |
| `src/lib/query/carry.ts` (pure, 2026-12-21) | `carryWords`, `leftBehind`: a search's words in the other site's language | Results and Search's typed text both use it |
| `src/screens/tagTargets.ts` (changed from `TagActions.tsx:146-152`) | `tagTargets(site, category)`: e621 as today; an Inkbunny keyword → search, blacklist; an Inkbunny artist → open (`/ib-artist`), search, blacklist (`ib:<name>`); no pin for Inkbunny | `onTag(tag, action, post)` carries the post, so a Both feed knows each card's site |
| `src/lib/ib/webQueue.ts` | one serial queue for all `/ib/web/*` calls, apart from the read lane; reads the newest sealed blob when a call is sent; each call carries the account epoch and a reply from an older epoch is dropped | a heart never waits on paging, two hearts never race one blob, a late reply never restores a signed-out session |

## 3. The lazy-chunk boundary

- **Is Inkbunny here at all**: `IB_WORKER` (`NEXT_PUBLIC_IB_WORKER`, build time) set. Unset → no
  Inkbunny UI, no Sources row, CSP unchanged. Production has it unset until launch; at launch the owner
  sets it together with the server's `IB_ON=1` (PLAN §3b). A build with the UI but the routes off answers
  `{result:"off"}` (§7).
- **Two parts, one door each**: `src/shell/lazy.ts` gains `const ib = () => import("@/lib/ib")`, the
  **core** (client, adapt, queue, feeds, following, web, webQueue, the `ib*` stores, and the
  `IbFollowing` and `IbFavorites` components: everything an Inkbunny-on Following or Favorites needs),
  and `IbScreens`, `lazy()` components in a second chunk: `IbWatches` (Artists › Following's Inkbunny
  half), the artist page, the search side and the sign-in sheet. Every caller, `favs.ts` included, goes
  through these; no other `import()` (each lazy chunk adds its file list to the first load,
  `lazy.ts:33,51,57`).
- **Static imports**: only `ids.ts`, `worker.ts`, `ibFlags`, `sources.ts` and `theme.ts` are imported
  outside `src/lib/ib`, `src/state/ib*` and `lazy.ts`. An ESLint `no-restricted-imports` rule enforces
  it (a static `import "@/lib/ib/adapt"` from `PostMenu` would ship it in e621 chunks without the
  marker below).
- **When it loads**: only when Inkbunny is on (`prefs.sources.ib`) or
  an Inkbunny route/param is opened (`/ib-post`, `/ib-comic`, `/ib-artist`, `play=ib…`). It is **not**
  in `prefetchScreens()`'s idle list unless Inkbunny is on, so the idle-prefetch budget is unchanged for
  everyone else (OR.1). Off but still signed in (UX §1): the "Signed in as x · Sign out" row reads the
  username from `ibFlags` (hydrated from `ib-creds`); only tapping Sign out loads the core.
- **First-load parts** (budget 200 KB, now 190.7): `ids.ts`, `lib/ib/worker.ts` (the gate), `ibFlags`,
  `sources.ts`, `theme.ts`, `tagTargets`, the route helpers, the `siteOf` guards at the P6 call sites,
  `favs`' branch, the Sources row, the theme's CSS. Target < 2 KB gzip. **Measured on a production
  build with `NEXT_PUBLIC_IB_WORKER` set** (the bigger case), in S1 before anything else.
- **Two budget cases**: `budgets.spec.ts` (`:24-33`, a fresh profile today) gains a second case with
  Inkbunny on and `ib-creds` seeded, against the mock: a cold `/following` loads the core and
  `IbFollowing` and must stay ≤ 200 KB too. If it can't, S2 stops and QUESTIONS.md asks the owner
  whether the budget covers Inkbunny-on users, before any trimming of e621 code.
- The ESLint rule exempts `src/app/dev/ib-check/IbCheck.tsx` (it imports `@/lib/ib/api`) until Phase 6.
  The budget build sets `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test` explicitly (`.env.local` holds
  the real Worker).
- OR.1 check: the chunk carries a string literal marker (`"ib-chunk-v1"`, kept by minifiers); with
  Inkbunny off, a production build's cold load and idle prefetch fetch no chunk containing it.

## 4. The lane

`client.ts` keeps its own sequential chain (the server's limits, per client and per sign-in, are a
second line: PLAN §3b), a copy of the e621 lane's rules: priorities `user > page > bg`, aging 3 s,
`AbortSignal` removal, **minimum gap 1,000 ms** between starts (≤ 1 req/s per tab), **at most 2 calls in flight** and a 20 s
timeout (DECISIONS 2026-12-07). Batches: `api_submissions` ≤ 100; a feed's first is 30 (`FIRST_BATCH`).

- **The sid is filled in when a task is sent**, not when it's queued.
- **One renewal at a time**: an error 2 on a guest sid starts one shared renewal (`api_login` guest +
  `userrating`); every task that meets error 2 meanwhile waits for it, then retries once. So a burst
  of stale tasks costs one sign-in, not one each (the server allows 10 a minute per client).
- **Account epoch**: sign-in and sign-out bump it; a task is **stamped with the epoch when it's
  queued**. At send, a task from an older epoch is rejected with an `AbortError` (so a guest feed's
  page never goes out with the member sid); a reply from an older epoch settles its request with an
  `AbortError` too (so `inflight` clears). No false "Inkbunny signed you out" after a sign-out, no
  member results in a guest-keyed feed. **Each `IbQueue` also records the epoch it was
  built in**: `cancel()` only clears waiting requests (a hidden screen or its player can still call
  `ensure` on a dropped feed, `feeds.ts` `drop()`), so the lane rejects any task whose queue epoch isn't
  current, and the queue goes to a terminal "account changed" state (no posts added; its screen reads
  the new feed from the registry). Test: sign out while a hidden screen holds an Inkbunny Following
  feed, then call `ensure`: nothing is sent.
- **Ratings**: e621 puts them in the query (`query/build.ts:46-51`); `acceptPost` doesn't check them
  (`lib/slideshow/queue.ts`). `IbQueue` drops posts whose `rating` (General/Mature/Adult → s/q/e,
  UX §15) is off in the feed key's ratings, whatever Inkbunny's own filter returned (the guest
  bootstrap turns Adult on). Test: `e` off → no Adult post.
- **Back-off**: 30 s on busy (§7) for every Inkbunny feed (O12.1). Never on `off`, and never on a slow answer
  (the route's `503 {result:"slow"}`, a 504, the lane's own timeout): those are "unreachable" (DECISIONS 2026-12-07).
- `/ib/web/*` doesn't use this lane: `webQueue` (§2). Sign-out queues behind in-flight web calls and
  uses the newest blob (their replies are dropped, but their rotated cookies are kept for the logout),
  so Inkbunny is never left with an orphaned website session.
- Pictures don't use the lane (the browser fetches `<img>`/`<video>` from the Worker's `/img/`). The
  **hour's limit** (600 distinct submissions in any trailing 60 minutes, O12.4: `src/lib/ib/visit.ts`, the record in
  sessionStorage) counts each submission once, when a feed first takes it; Following never counts or stops.
- **Picture failures**: `<img>` errors carry no status; feed cards fail locally (`PostCard.tsx:151,
  161` `setFailed`) and the player drops a failing slide (`Player.tsx:464`). So every Inkbunny post's
  `Media`/`PostCard` `onLoad`/`onError` (and the player's) calls `ibFlags.picture(ok)`; any success
  resets the count (the grid `Tile` `<img>`, `FeedView.tsx:637`, gains the same `onError`). At 3 failures in a row the core pauses Inkbunny paging and probes one `/img/` URL
  with `fetch` (the Worker in `connect-src`, §8) to learn the status: busy → UX §12 "asked us to slow
  down"; else "Couldn't reach Inkbunny". Paging resumes on Try again.

## 5. Routes and URLs

| URL | Screen | Notes |
|---|---|---|
| `/ib-artist/<name>` | Inkbunny artist page (gallery, scraps, favorites) | real `src/app/ib-artist/[name]/page.tsx` (as e621's `artist/[name]`), else a reload 404s; names are `[\w-]+` |
| `/ib-post/<sub>` and `/ib-post/<sub>/<page>` | post page | real `src/app/ib-post/[...slug]/page.tsx` |
| `/ib-comic/<sub>` | multi-page submission in the reader | real page file |
| `?play=ib<sub>.<page>`, `?view=…`, `?read=ib<sub>-<page>` | overlays | parsed beside the e621 forms; e621 patterns untouched (O6.4); written only by `postParam` |
| `/search?site=ib&text=…` | Inkbunny results | `parseScreen`'s search case (`routes.ts:90`) learns `site=ib` + `text`; today only `tags` opens results |

Share links: `/ib-post/<sub>/<page>`. No `/ib-post/[id]/card` link preview (UX.md says so).

**Pages of one submission (UX §6)**: `IbQueue` holds one post per submission (the feed shows one card),
carrying `ib.pages: Post[]`, adapted from the same `api_submissions` `files[]` (no extra request). The
player's slides are `posts.flatMap(p => p.ib?.pages ?? [p])`, memoised on the queue version
(`Player.tsx:85-97` reads `feed.queue.posts` today), with an index map back to the queue for `ensure`,
upcoming and preload; the per-visit cap counts submissions. `play=ib<sub>.<page>` finds page 2+ through
that map. The reader takes `Read`'s `ib` form: an Inkbunny comic source (the post's `ib.pages`) in place
of `useComic`/`usePool` (`Viewer.tsx:187-200`, `:196`, `:295` `Number(id)`). Page keys map to their submission
(`submissionOf`) wherever a page meets the queue: `Viewer.tsx:78` searches the flattened pages,
`queue.remove` from `Player.tsx:464`, the close-reveal (`Player.tsx:261` → `FeedView.tsx:411-415`, whose
"nearest older id" fallback can't order negative keys: it uses the queue index). The card's "Comic · 12
pages ›" well reads `ib.pages`, not `ComicWell`/`useComic` (`comics.tsx:122`). Controls: swipe and ←/→
step pages; the player's skip-forward and Shift+→ go to the next post (UX §6). Tests: play through a
3-page submission; reload on page 2; the reader on an `ib` `Read`; close the player on page 3.

## 6. Storage keys (all under `e6ss:v1:`)

| Key | Holds | Kept |
|---|---|---|
| `ib-creds` | `{ username, sid, session (sealed blob) }` | only with Inkbunny's own Remember switch (UX §2; it starts as e621's); without it, this tab's memory |
| `ib-guest` | guest sid | session storage (tab), renewed on error 2 |
| `ib-seen:<user>` | marker M (µs string) | **localStorage always** (not a secret): without it every visit would be a first sign-in (T = now − 7 days), and Inkbunny keeps no read marker to fall back on |
| `ib-threshold:<user>` | T + set-at | localStorage, 12 h |
| `sources` (in prefs) | `{ e6: true, ib: false }` | always (no secret) |
| `site` (in prefs; S5) | `"e6" \| "ib" \| "both"` | the app-wide switch, read at first paint by `themeFor`; until the first pick it reads the old `feed-chip:following`, then `feed-chip:favorites` (never rewritten); `search-site` now only answers Search on Both |
| `search-site` (in prefs) | `"e6" \| "ib"` | always; read by `themeFor` |
| `ib-older-note:<user>` | the one-time "Older unread posts… below" footnote shown (UX §7) | localStorage |
| `ib-nag-until` (in prefs) | the "Sign in to Inkbunny" rows' "Not now", 30 days (UX §10, §16) | always |
| Recent and Saved searches (`storage.ts:46-58`, `prefs.ts:113`) | entries gain `site`; old entries read as `"e6"` | as today |
| `newOnFollowing` (`state/following.ts:225,242`) | becomes `{ site, user, count, more }` per site; the title count and the sidebar badge (`Sidebar.tsx:68`) sum the sites `sourcesMode` shows | as today |
| `ib-artist-bridge:<name>` (bigStorage) | `{ at, data }`; `data` is `{ hit: {id, name} \| null, candidates?: {id, name}[] }`: the e621 artist match, or a same-name guess with candidates (needs confirm) | a week, checked on read; `bigStorage` has no TTL, prefix or sweep, so S3 adds the envelope, the `e6ss:v1:` prefix and a cap of 500 keys (oldest out); an expired or ill-shaped entry is deleted when seen |
| `ib-artist-bridge-index` (bigStorage) | the list of `ib-artist-bridge:<name>` keys, oldest first, at most 500 | updated under the Web Lock `e6ss:ib-artist-bridge` (else one tab's queue); only keys with the bridge's own prefix are evicted |

| `ib-artist-links` (localStorage) | `{ <ibname lower>: "<e621 tag>" \| null }`: the user's yes (the e621 artist) or no (null) to "Same artist as x on e621?" | on this device, no expiry; 300 answers, oldest out; a value that isn't an e621 tag name is ignored on read |

What a visit knows of a post's e621 twin (`bridgeFeed.ts`, S3a) is in memory only: up to 3,000 posts, per e621 account, a match or a clean miss, never a failed request.

Nothing Inkbunny-related is written for a user who never turns it on.

**Post cache**: `src/feed/postCache.ts` keys and purges by the e621 user (`:43,49`). Inkbunny entries
key by the Inkbunny user (or "guest") and purge when the Inkbunny account changes, so a post cached as
hidden while signed out shows after signing in.

**Feed registry** (`src/state/feeds.ts`): Inkbunny feed keys are `ib:` + kind + params + ratings +
media + (Inkbunny user or `guest`). The Inkbunny session store drops `ib:` feeds and bumps `generation`
when the account changes (the registry watches only e621 creds today, `:232-243`). `clear()` (called by
`setBlacklist`, `:197`) cancels each queue first, so dead queues' tasks leave the 1 req/s lane.

## 7. Error map (what the app gets → what the user sees; UX §12)

How a reply is read: the server's own replies are either empty (a status only) or `{result}` JSON; an
`/ib/api/*` reply from Inkbunny is passed through with its own status, type and body (`handler.ts:361`).

| Signal | Where | User sees |
|---|---|---|
| `error_code` 0 at login | `api_login` | the field error (UX §2) (O3.3) |
| `400 {result:"bad-request"}` at sign-in | `/ib/api/login.php`, `/ib/web/login` | what the user typed: over 64 / 256 characters, control characters, empty, or "guest" on the website: a field error, "Check the username and password" |
| 1 / 2 (no or bad sid), guest | any | nothing: the shared renewal, then one retry (§4) (O3.1) |
| 1 / 2, member, current epoch | any | "Inkbunny signed you out" + Sign in again (O3.2) |
| 4 (rid expired) | paging | nothing: re-search, skip shown (O7.4) |
| 41 (too many ids) | `api_submissions` | a bug: never sent (batches ≤ 100) |
| `503 {result:"off"}` on `/ib/api/*` | server (`IB_OFF`, or production before `IB_ON`) | UX §12 "isn't available right now"; no retry, no back-off |
| `503 {result:"off"}` on `/ib/web/*` only | server without a usable `IB_JAR_KEY` | hearts only: "Reading only" (UX §9); reading goes on |
| `429` / `503 {result:"busy"}`; **`200 {result:"busy"}` from `/ib/web/*`** (website results are all HTTP 200); Inkbunny's own 429 / 5xx passed through | server, Inkbunny | UX §12 "asked us to slow down"; feeds back off 30 s; the heart rolls back |
| `502 {result:"upstream"}`; network error; Inkbunny's other statuses passed through (an HTML 403 or 404) | server, browser | UX §12 "Couldn't reach Inkbunny" + Try again |
| the server's own empty 403 / 404 / 405 / 413 / 415 | server | a bug in the app: the status in the console, "Something went wrong" + Try again |
| `robot` | `/web/login`, `/web/fav` | "Reading only" (UX §9) (OD.4) |
| `refused` | `/web/login` | the API sign-in passed, the website said no: "Reading only" |
| `refused` | `/web/fav` | Inkbunny said no to that heart: rolls back, "Inkbunny didn't accept that favorite" |
| `friends-only` | `/web/fav` | "Only the artist's friends can favorite this" |
| `signed-out` | `/web/fav`, `/web/logout` | the blob is dropped; "Sign in to Inkbunny again to favorite" |
| `changed` | `/web/*` | "Reading only", with UX §2's line "Inkbunny's website changed, so hearts open Inkbunny for now." (live 2026-11-30: one did; the server now reads Inkbunny's own `general-loggedin` field) |
| picture failures (§4) | Worker | by the probe's status |
| the hour's limit (600 distinct posts an hour) | `IbQueue` (`visit.ts`) | UX §12 row 5: "this hour · More in N min."; it lifts by itself at `resumeAt`; the player at the limit shows its end card |
| a heart while signed out, then the toast's Sign in | `favs` | `favs` keeps the one pending heart; a successful sign-in toggles it, under the sign-in toast alone (UX §9); a sign-in that ends in Reading only drops the pending heart (UX §2) |
| guest-blocked / friends-only submission | adapt | dropped from feeds (url null); a direct link shows "Sign in to Inkbunny to see this" |

**How a cause reaches the screen**: `SlideQueue.error` is a bare string today (`lib/slideshow/queue.ts:40`),
and `FeedView` reads "slow down" from `/rate limited/i.test(q.error)` (`FeedView.tsx:249`), with e621
headings and the e621 lane's back-off (`:254-262, 529-545`; `StatePanels.tsx:26-56`), and an exhausted
queue says "That's everything" (`:554-558`). So `SlideQueue` gains `readonly cause?: "busy" | "off" |
"unreachable" | "signed-out" | "cap" | "bug"` and `readonly site?: "e6" | "ib"`; `IbQueue` sets them,
`MergedQueue` per child (§10). `FeedView` and the state panels pick words, actions and back-off by
`cause` and `site` (UX §12), and Try now clears that site's lane. e2e: one per UX §12 row on an
Inkbunny artist page.

## 8. CSP, service worker, Save/zoom

- `next.config.ts` (done in Gate 0): the Worker's origin is in `img-src` and `media-src` only when
  `NEXT_PUBLIC_IB_WORKER` is set; `connect-src` stays `'self'` + e621, since API calls are same-origin.
  `/ib/*` replies carry `sandbox; default-src 'none'` and `nosniff`. `form-action 'self'` stays.
- Save and zoom fetch the full file with `fetch()`, which `connect-src` doesn't allow for the Worker. So
  a cross-origin `download` link doesn't work either. **Decided: add the Worker
  origin to `connect-src`** when `NEXT_PUBLIC_IB_WORKER` is set, once the Worker is stripped to
  pictures only (it then serves nothing else). Save and the picture probe (§4) need it; zoom is an
  `<img>` (`img-src` is enough). **So S1 starts with the Worker strip** (code, review rounds, the owner's
  deploy yes), then the `connect-src` change; nothing that `fetch`es the Worker ships before it.
- Zoom reads `files.original.url` (`Viewer.tsx:692`), which P5 sets to the screen file: Inkbunny posts
  zoom to `ib.full` (the full file through `/img/`). Save reads `ib.full` for Inkbunny posts (`mediaPath`, `save.ts:12-15`, reads `files.original`, the screen file under P5), and `:21` names
  the file `inkbunny_<sub>_<page>` (not `e621_<id>`).
- `public/sw.js` already ignores cross-origin requests (`:96`); a unit/e2e check keeps it so (O4.4).
- The Worker echoes `Access-Control-Allow-Origin` for our origins on `/img/`, so a `fetch()` works once
  `connect-src` allows it; not the e621 `/media` rewrite.

## 8b. The Inkbunny theme (UX §14)

- `globals.css` keeps the e621 tokens in `@theme`, which Tailwind 4 emits as `@layer theme { :root
  {…} }`; utilities read them as variables (`.text-gold{color:var(--color-gold)}`), and an unlayered
  `[data-site="ib"] { --color-ground: #1b1f20; … }` beats that layer, so everything under it re-themes
  with no component change. `--lip-c` is set per element, so it follows. Any `@theme` token that refers to another token (`--shadow-sunk-art` `globals.css:106` once it's a
  mix) is resolved once on `:root` and inherited already resolved, so it goes in `@theme inline` (as
  `--shadow-lip` does, `:568-572`) and the token-list test covers it. A matching unlayered
  `[data-site="e6"] { …every e621 colour token… }` lets the e621 sign-in sheet be e621-themed inside an
  Inkbunny shell (`@theme`'s values live only on `:root`); both blocks are generated from one token list,
  and a unit test checks they name the same tokens. e2e: the e621 sheet's computed colours over
  `/ib-artist`. `--color-tag-general` is
  overridden too (keywords use `link`).
- **Hard-coded colours first** (S1, before the theme): about 15 literal navies (`rgba(2,15,35,…)`) and
  the gold glows in `globals.css` (`.bottom-scrim` `:1191`, `.compact-bar` `:6190`, the desktop bar
  `:6326`, shadows at `:1145, 1456, 2606, 4048, 4152, 4702, 4760, 4860-4875`, glows `:254, 306-309`,
  and about 12 literal link blues `rgba(180,199,217,…)` at `:1848, 1852, 2225, 2732, 2814, 2929,
  4061-4062, 4288, 4594, 6408, 7360`; `--shadow-sunk-art` `:106`, `:2845`, `#0a1d3b` at `:1130, 1133`)
  become token mixes, e.g. `color-mix(in srgb, var(--color-ground) 86%, transparent)`. e621 renders
  the same (a screenshot diff at 375 and 1280 proves it).
- **Where it's set**: the Shell sets `data-site` on its root (content and tab bar alike) synchronously
  with `themeFor(top, { site, mode })` (§2): the URL (every `/ib-*` route, an Inkbunny post
  page, Results with `site=ib`), the `search-site` pref for Search home (it has no params,
  `routes.ts:88-90`), the switch's saved pick with UX §16's fallback, and the sign-in mode (UX §14's table), before the view-transition snapshot
  (`src/nav/transition.ts:23`), never from a lazy screen's effect, so a screen never first appears in
  the wrong colours and a reload shows the same ones. A unit test walks UX §14's table. The app mark keeps literal colours where it is the logo (sidebar, Settings) and reads the tokens where it ends a feed or marks "caught up" (`FeedView.tsx:491,555`), via a prop. `--color-panel-2` (the comic page placeholder) is overridden too.
  `themeColor` (`layout.tsx:29`) stays e621's in the static metadata; the Shell updates the `<meta
  name="theme-color">` content at the same moment it sets `data-site`.
- **Set on `.shell` itself** (`Shell.tsx:255`), from the top entry (the overlay if any, else `cur`):
  the screen sections, the tab bar, `.bottom-scrim` (`:256`), the Player, the Viewer and `Toasts`
  (`:304-319`) are all its children, so all follow. The Player takes its feed's theme (`themeFor` of
  the base screen; a Both feed → e621). Sheets render inline (there's no `createPortal` in `src`), so
  they inherit; the sign-in sheet sets its own site's `data-site` on its root. Toasts raised by stores
  (`favs.ts:102`) inherit the shell's, i.e. the screen in front.
- **The status bar**: `statusBarStyle: "black-translucent"` with `viewportFit: "cover"`
  (`layout.tsx:24,30`) puts the screen's ground under the iOS status bar, so an installed iPhone app
  shows Inkbunny grey there. That's what UX §14 asks ("the whole screen follows"); no e621 band.
- **No colour animation**: unregistered custom properties don't animate, and registering them (plus a
  document-wide transition) restyles every frame. A chip tap recolours with the content swap's own
  transition; UX §14 says so.
- About 0.5 KB of CSS, first load (the JS budget is untouched).
- Tests: e2e that an Inkbunny artist page's computed `background-color` of a panel equals the resolved
  `#2e3436` and an e621 page's doesn't; a unit check that every Inkbunny small-text pair in UX §14 is
  ≥ 4.5:1.

## 9. Testing the app side

- Unit: `src/lib/__tests__/ib-*.test.ts` (adapter per field with a synthetic fixture, ids/brand, the
  route helpers, following/marker, queue paging + rid expiry, the error map, the lane's renewal and
  epoch at enqueue, `webQueue`, `sourcesMode` against UX §16, `themeFor` against UX §14, `tagTargets`,
  the blacklist's `ib:` and per-site metatags, per-site heart epochs); `workerOrigin` and the CSP
  builder for the unset case.
- e2e: `e2e/ib-mock.ts` intercepts the app's own `/ib/**` (`page.route`) with synthetic JSON and
  `{result}` replies, and `https://ib-worker.test/img/**` with `e2e/fixtures/img.png` / `clip.webm`.
  - `playwright.config.ts`'s `webServer.env` sets `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test` and
    **`IB_OFF=1`**, so a call the mock misses gets `off` from the dev server instead of reaching
    Inkbunny (`.env.local` holds the real Worker and key, and dev leaves the routes on).
  - `reuseExistingServer: true` would silently ignore that env, so the first spec fails fast unless the
    page's Worker origin is `https://ib-worker.test`.
  - The P1 check: any request to a host other than localhost or a mocked host fails the test.
  - The "Inkbunny not set up" case is unit-tested (above), not e2e: one dev server per folder.
- Server: `src/server/ib/__tests__` (141 tests).

## P6 call sites (re-grepped 2026-11-29 at 877b651 + the analysis docs)

Every place an id, a post URL or an e621-only assumption decides behaviour. **New** = not in PLAN P6.

| Area | Site | What it does today | Inkbunny needs |
|---|---|---|---|
| Hearts | `src/state/favs.ts:79-89` `toggle`, `:40` `server` map, `:27` `favedOf` | keys overlay + server by `post.id`; calls `addFavorite`/`removeFavorite` (`client.ts:338/346`) | branch by site inside `toggle`; Inkbunny keys by `favKey` (`ibKey(sub, 0)`, negative; §2) |
| Hearts | `PostCard.tsx:92,126`; `PostMenu.tsx:54`; `Player.tsx:292`; `Viewer.tsx:569,612` | call `favs.toggle(post)` | unchanged (never decide the site) |
| Hearts | `favs.ts:100-110` `getFavs` → `reset()` on account change | clears overlay | also clears Inkbunny overlay; Inkbunny sign-out triggers it too |
| Routes | `src/nav/routes.ts:55-68` `play=`, `read=` (`:57`), `view=` (`:68` `^\d+$`) | e621 numbers | `ib<sub>.<page>` forms beside them |
| Routes | `routes.ts:106` `post`/`comic` `^[1-9]\d{0,9}$` | e621 numbers | `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>` + real page files in `src/app/` |
| Storage | `src/lib/storage.ts:203` `loadRanked` ids `> 0` | For You | stays e621-only |
| Storage | `storage.ts:220-224` `loadFeedHead` (`p.id > 0 && p.files?.original`) | drops non-e621 posts | accept site-tagged ids where Inkbunny posts appear |
| Storage | `storage.ts:209-218` `loadMarker`/`loadLocalSeen` (`seen:<user>`) | e621 marker | Inkbunny marker is its own key `ib-seen:<user>` |
| Blacklist | `src/lib/query/blacklist.ts:122-125` `termMatches` metatags | e621 metatags | a per-site table of metatags that never match an Inkbunny post: `id`, `score`, `filesize` (Inkbunny `size` is 0, so `filesize:<…` would hide everything), `width`, `height`, `status`, `userid`, `pool`, `user`, every other e621-only one; `id:<N` today matches every negative id |
| Blacklist **new** | `blacklist.ts:151-161` literal lookup via `allTags(post)` (`types.ts:149`) | e621 tags | `blacklistedBy` adds `ib:${artist.toLowerCase()}` to an Inkbunny post's tag set **at match time only** (never in `post.tags`, so it can't leak into tag lists, holds or For You), never for e621 posts; `parseBlacklist` lower-cases lines (`:27`) and the lookup is case-sensitive, so `adapt` lower-cases keywords (and spaces → `_`) |
| Blacklist **new** | `PostMenu.tsx:108-118` `blacklistLine(artist)` | the bare artist name | an Inkbunny post's "Blacklist this artist" → `ib:<name>` (the bare name would also hide an e621 artist of that name) |
| Tag holds **new** | `TagActions.tsx:35-41` `Held {tag, category}`, `:146-152` targets; `onTag(tag, action)` at `FeedView.tsx:139,169,565`, `actions.ts:59-63`; `FeedScreens.tsx:96-99` (Results appends to e621 `r.tags`); `PostPage.tsx:180-188`, `:400` ("see all by"); `sheets.tsx:246-256` | e621 targets by category | `onTag(tag, action, post)` and `tagTargets(site, category)` (§2); every target through `searchRoute`/`artistRoute` |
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
| Comics | `feed/comics.tsx:122-136` `useComic` (pools); `:250` `id:` batches; `Viewer.tsx:187-200,196,295` | e621 pools | multi-page submission is its own source (§5 "Pages") |
| Screens **new** | `Following.tsx:103,167` (→ `Landing` unless e621 signed in), `FeedScreens.tsx:283` (Favorites), `ArtistsScreen.tsx:153-162` + `artistList.ts:64-72` (`p.id > had.id`) | e621 sign-in only | branch on `sourcesMode` (§2); Inkbunny halves in `IbFollowing`, `IbFavorites`, `IbWatches` (§3) |
| Follow pill **new** | `Player.tsx:527`, `Viewer.tsx:826` (`<FollowPill name={by}>` on every slide), `PostCard.tsx:278` (when `follow` is set, `FeedView.tsx:519`) | follows an e621 tag named after the artist | only when `siteOf(post) === "e6"` (UX §15: no Follow pill on Inkbunny posts) |
| Share **new** | `player/share.ts:15-26` `shareUrlFor` (Player, `FeedScreens.tsx:43`); `Player.tsx:66-104`, `sheets.tsx:49` read the same params | decodes any results screen as e621 tags | Inkbunny results share `/search?site=ib&text=…`, never with the e621 key |
| Following **new** | `lib/following/feed.ts:21` `isNew` (`post.id > threshold`) | e621 ids | per-site test (§10) |
| Display **new** | `#{post.id}` / `Post ${post.id}`: `PostCard.tsx:225,273`, `sheets.tsx:271,285,295`, `Viewer.tsx:823,902`, `PostPage.tsx:245,254,347,412`, `FeedView.tsx:701` (tile aria-label); score: grid tiles `FeedView.tsx:642,708,718`, the card footer, `sheets.tsx:308`, `PostPage.tsx:412,424` | e621 id and score | `postLabel(post)` in `ids.ts` (`#<sub>`, page n of m) at every one; no score where `siteOf(post) === "ib"` (UX §15); these components join the one-post-through-every-module test (O6.12) |
| State panels **new** | `FeedView.tsx:249-262,529-559`; `StatePanels.tsx:26-56` | e621 words and back-off from the error string | by `cause` and `site` (§7) |
| Zoom/Save **new** | `Viewer.tsx:692`; `save.ts:12-15,21` | e621 files | §8 |
| Pictures **new** | `PostCard.tsx:151,161` `setFailed`; `Player.tsx:464`; grid `Tile` `FeedView.tsx:637` (no `onError`) | local only | also `ibFlags.picture(ok)` for Inkbunny posts (§4) |
| SW | `public/sw.js:96` `url.origin !== self.location.origin → return` | ignores cross-origin | already leaves the Worker origin alone; test it (O4.4) |
| Query | `query/build.ts:33` `newest: null`; `:96` `favoritesTags` | e621 | stay e621-only |
| CSP | `next.config.ts:64-66` connect/img/media-src | e621 hosts | add `NEXT_PUBLIC_IB_WORKER` origin only when set |
| Media rewrite | `next.config.ts` `afterFiles`, `/media/…` md5-shaped paths | e621 Save/zoom | Inkbunny Save/zoom goes to the Worker `/img/` |
| Route writers **new** | `play: String(p.id)`: `Player.tsx:130,140,150,162`, `feedParts.tsx:178`, `PostMenu.tsx:80,97`, `Features.tsx:94`; `view:`: `feedParts.tsx:237`, `PostPage.tsx:225`, `ComicPage.tsx:233`, `Viewer.tsx:237`; `read:` `Player.tsx:429`; slide match `Player.tsx:97` | e621 numbers | `postParam` / `matchesParam` |
| Route writers **new** | `{kind:"post", id}`: `PostCard.tsx:204`, `PostMenu.tsx:136`, `PostPage.tsx:225,413`, `Viewer.tsx:281`, `comics.tsx:351`, `sheets.tsx:263` | `/post/<id>` | `postRoute(post)` |
| Route writers **new** | e621 artist screen: `PostCard.tsx:199`, `actions.ts:55` (tag hold: artist and results), `Viewer.tsx:891` | e621 artist / results | `artistRoute(post, name)`, `searchRoute(site, q)` |
| Hearts **new** | `PostCard.tsx:63` (`celebrate`), `PostMenu.tsx:53`, `Viewer.tsx:568`; goo `goo.ts:40`, `PostCard.tsx:71`; `favs.ts:89-94` `reset()`, `:74` `changed` (read by `FeedScreens.tsx:292`) | gate on e621 creds; goo counts per page id; one shared epoch, so an e621 sign-in drops in-flight Inkbunny heart results and an Inkbunny sign-out wipes the e621 overlay; `changed` drops Favorites on either site's heart | gates by the post's site; goo by `favKey`; **a per-site epoch and `reset(site)`**; `changed` per site |
| Hearts **new** | `Following.tsx:239` `favState.overlay.has(p.id)`; `Player.tsx:287`, `Viewer.tsx:608` gate on e621 creds; `favs.ts:53-55` "Sign in to favorite" | e621 | `favKey`, `ibFlags` |
| Descriptions **new** | `PostPage.tsx:280`, `sheets.tsx:344` render via `lib/e621/dtext.tsx` (links "post #N" to e621) | DText | Inkbunny: plain text |
| Cache **new** | `src/feed/postCache.ts:43,49` keyed by the e621 user | e621 | §6 |
| Type guard **new** | e621 client `client.ts:338,346,420` take `number` | any number | take `E6Id`; a lint rule against comparing or stringifying `.id` outside `ids.ts`; `tsc` alone won't catch `String(p.id)` (the brand is `number &`), so this table and the one-post-through-every-module test are the guard |
| Avatar **new** | `Avatar seed post:${id}` (`PostCard.tsx:210`, `PostPage.tsx:248`, `PostMenu.tsx:41`, `sheets.tsx:291`, `Viewer.tsx:819,895`) | a Bends mark seeded by id | Inkbunny posts show the artist's real avatar (UX §0.3), the Bends mark only as the fallback |
| Harmless | `previewCard.tsx:26` | seeds only | none (`/post/[id]/card` gets no Inkbunny preview: UX.md) |

## 10. Both (S4)

UX v5 §10 supersedes PLAN P8's first-paint and failure rules (PLAN P8 points here); P8's ordering lemma
and property test stand.

- **Feed key**: `both:` + kind + e621 user + Inkbunny user + ratings + media. Dropped when either account
  changes.
- **`MergedQueue`** (in the core): two children; emits the largest head only when every live child has a
  loaded head (P8). Exposes the e621 child's `rawMax`, `countNewer` and mark query; forwards `retry`,
  `cancel`, `dispose`, `setRules`, `patch`, `remove` to the child that owns the id (`siteOf`).
- **First paint**: the e621 child keeps its saved first page (`loadFeedHead`). If Inkbunny's first page
  isn't in after 1.5 s, the screen shows the e621 child alone with the row "Loading Inkbunny…"; when
  Inkbunny's first page lands, a full `MergedQueue` is built off-screen and offered through the
  new-posts pill (tap → the merged feed at the top). Nothing slots into the list being read, and each
  list stays in order (the lemma holds per list).
- **A failing child**: its cause (§7) picks the row's words and action (UX §12's table, plus "Inkbunny
  signed you out · Sign in"); Retry restarts the Both feed; busy retries by itself after 30 s.
- **Following**: `isNew`, `dividerIndex`, `feedRows` take a per-site test (`lib/following/feed.ts:21`
  is `post.id > threshold`, always false for negative keys; P6 row). Key = (isNew, time).
- **Favorites**: Both orders by upload date; each site alone by "Recently favorited" (UX §8).
- Tests: P8's property test; the 1.5 s path (Inkbunny late → e621 alone → pill → merged); each failure
  cause's row.

## Worker notes

The Worker's code is stripped to `/img/` only (d0f1c35; the API and website routes, the sealing key and
the sign-in limiters gone; 38 tests, two review rounds). Deployed as 6d3e1003 (2026-11-30); `JAR_KEY` deleted. Deploying it is the
owner's yes (§8). Cloudflare facts used are in REVIEWS Gate 0 and the Worker's own
comments.
