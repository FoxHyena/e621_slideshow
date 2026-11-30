# Inkbunny: engineering

Draft v1, 2026-11-29 (Phase 3, written while Gate 0 waits on the owner). Builds on
`docs/path-a/ENGINEERING.md` (the app's architecture: §2 stores, §3 lane/feeds/paging, §5 budgets,
§7 PWA) and `PLAN.md` (proofs P1–P12). Section numbers here are referenced from UX.md and the slices.

## 1. Shape

```
app (browser)                                    Worker (worker/, Cloudflare)          Inkbunny
 src/lib/ib/            lazy chunk "ib"           POST /api/<script>.php   ──────────►  api_<script>.php
   client.ts   lane ≤ 1 req/s, sid, errors        GET  /img/<path>         ──Referer─►  sf.ib.metapix.net
   adapt.ts    adaptSubmission → Post             POST /web/login          ──────────►  login.php, login_process.php
   queue.ts    IbQueue implements SlideQueue      POST /web/fav            ──────────►  s/<id>, submissionfav_process.php
   ids.ts      PostId brand, siteOf, keys         (stores nothing, logs nothing,
 src/state/ib.ts         ib session store          session sealed under JAR_KEY)
 src/state/ibFollowing.ts  marker M, threshold T
```

Everything under `src/lib/ib/` and `src/state/ib*.ts` is reachable only through one dynamic import
(§3). The e621 code knows about Inkbunny only through `ids.ts`'s tiny first-load half (§3) and the
`site` field on `Post`.

## 2. Modules

| Module | Job | Notes |
|---|---|---|
| `src/lib/ib/ids.ts` (first load, < 0.5 KB) | `type E6Id`, `type IbKey`, `type PostId = E6Id \| IbKey`; `ibKey(sub, page)` = `−(sub·10,000 + page)`; `siteOf(post \| id)`; `submissionOf`, `pageOf`; `e6Number(id)` (the only way an e621 call gets a number; throws on an IbKey) | P6 brand. `Post.id: PostId`. |
| `src/lib/ib/client.ts` | `ibCall(script, fields, { lane, signal })` → JSON; the Inkbunny lane; error map (§7); guest session bootstrap (`login` guest + `userrating` Adult on) and silent renewal on error 2 (O3.1) | POSTs `FormData`/`URLSearchParams` to `${NEXT_PUBLIC_IB_WORKER}/api/<script>.php`; never builds an inkbunny.net URL (O1.1) |
| `src/lib/ib/adapt.ts` | `adaptSubmission(sub, page) → Post` (PLAN P5); `ibImage(url)` rewrites `https://sf.ib.metapix.net/<path>` → `${W}/img/<path>`, anything else → null | screen file in `files.original` and `files.sample`, full in `ib.full` (P12) |
| `src/lib/ib/queue.ts` | `IbQueue implements SlideQueue`: search → `api_submissions` for the page's ids (≤ 100) → adapt → `acceptPost` (blacklist, media) | one `rid` per feed; error 4 → re-search and skip shown ids (O7.4) |
| `src/lib/ib/feeds.ts` | feed specs: artist gallery / scraps, favorites by name, Popular (`orderby=favs`, `dayslimit`), keyword search, Following inbox, your favorites | registered with `registry.custom(key, make)`; keys start `ib:` |
| `src/lib/ib/following.ts` | pure: `inboxTime(sub)`, `isNewIb(post, T)`, `dividerIndexIb`, `normTime` (fixed-width µs UTC strings) | P7; unit-tested like `src/lib/following/` |
| `src/lib/ib/web.ts` | `webLogin(u, p)`, `webFav(session, id, add)`, `webLogout(session)` → the Worker's results | the session is the Worker's sealed blob; a reply with a new `session` replaces it, `signed-out` drops it |
| `src/state/ib.ts` | session store: `{ sid, user, member, session (sealed), remember, robot }`; sign-in, sign-out (calls `/web/logout` and `api_logout`, then forgets both whatever they answer), "Inkbunny signed you out" | sid + blob saved only with Remember, like e621's key (`e6ss:v1:ib-creds`) |
| `src/state/ibFollowing.ts` | marker M per account (`ib-seen:<user>`), threshold T (12 h), first sign-in T = now − 7 days | O7.* |
| `src/state/favs.ts` (changed) | `toggle` branches on `siteOf(post)`; Inkbunny overlay/server maps keyed by `submissionOf(id)`; the Inkbunny call is a dynamic import of `lib/ib/web` | O6.3; `reset()` clears both (OR.2) |

## 3. The lazy-chunk boundary

- **One door**: `src/shell/lazy.ts` gains `const ib = () => import("@/lib/ib")` (an index that
  re-exports client, adapt, queue, feeds, web and the `ib*` stores) and `IbScreens` (artist page, search
  tab, sign-in sheet) as `lazy()` components in the same chunk. Nothing else imports `src/lib/ib/*`
  statically except `ids.ts` (pure, tiny).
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

`client.ts` keeps its own sequential chain, a copy of the e621 lane's rules: priorities `user > page >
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
| HTTP 503 `{result:"off"}`, 429, 1015, 1027, `busy` | Worker | "Inkbunny is resting, try later"; Inkbunny feeds pause; e621 untouched (O12.3) |
| `robot` | `/web/login`, `/web/fav` | hearts become "Open on Inkbunny" for the visit (OD.4) |
| `friends-only` | `/web/fav` | "Only the artist's friends can favorite this" |
| `signed-out` | `/web/fav` | "Sign in to Inkbunny again to favorite" |
| `changed` | `/web/*` | "Inkbunny's site changed; favoriting is off for now" + Open on Inkbunny |
| network error / 502 | Worker | "Can't reach Inkbunny" + Retry |
| guest-blocked / friends-only submission | adapt | dropped from feeds (url null); a direct link shows "Sign in to Inkbunny to see this" |

## 8. CSP, service worker, Save/zoom

- `next.config.ts`: when `NEXT_PUBLIC_IB_WORKER` is set, append its origin (only) to `connect-src`,
  `img-src`, `media-src`. Unset → CSP unchanged and no Inkbunny UI. `form-action 'self'` stays.
- `public/sw.js` already ignores cross-origin requests (`:96`); a unit/e2e check keeps it so (O4.4).
- Save and zoom on an Inkbunny post fetch `ib.full` through `/img/` with CORS (the Worker echoes
  `Access-Control-Allow-Origin` for our origin), not the e621 `/media` rewrite.

## 9. Testing the app side

- Unit: `src/lib/__tests__/ib-*.test.ts` (adapter per field with a synthetic fixture, ids/brand, P6
  call sites, following/marker, queue paging + rid expiry, error map).
- e2e: `e2e/ib-mock.ts` intercepts `${W}/**` (`page.route`) with synthetic JSON (fake URLs on the
  Worker's `/img/` that serve `e2e/fixtures/img.png` / `clip.webm`), beside `e2e/mock.ts` for e621.
  `W` in e2e is `https://ib-worker.test`, set through `NEXT_PUBLIC_IB_WORKER` in the Playwright web
  server's env. The P1 check: every request to an inkbunny.net or metapix host fails the test.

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

## Worker notes from the Cloudflare docs (read 2026-11-29)

- Config: `wrangler.jsonc` is recommended for new projects; required `name`, `main`, `compatibility_date`.
- **Logs are on by default** (`observability.enabled` defaults to true, every request sampled): set
  `"observability": { "enabled": false }` (OW.4).
- Rate Limiting binding: `ratelimits: [{ name, namespace_id: "<int string>", simple: { limit, period } }]`,
  `period` is 10 or 60 only, per location and approximate; `await env.X.limit({ key })` → `{ success }`.
  Needs wrangler ≥ 4.36.
- `redirect: "error"` becomes the default only for compatibility dates ≥ 2026-12-22: always pass
  `redirect: "manual"` explicitly.
- Multiple `Set-Cookie`: `headers.getAll("Set-Cookie")` (Workers-specific); Node's test runtime has
  `getSetCookie()`. The handler uses whichever exists.
- Free plan: 100k requests/day (then error 1027), 10 ms CPU, 50 subrequests per request.
- Types: `wrangler types` → `worker-configuration.d.ts`. Tests: Cloudflare recommends
  `@cloudflare/vitest-plugin`; our handler only needs `Request`/`Response`/`fetch`, so plain Node vitest
  with a stubbed `env` and injected upstream `fetch` is enough and keeps `worker/` light.
