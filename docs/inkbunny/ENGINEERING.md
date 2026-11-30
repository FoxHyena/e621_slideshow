# Inkbunny: engineering

Seeded in Phase 1 with the P6 call-site list; the full architecture (modules, lane, lazy chunk, routes,
storage keys, error map, mocks, CSP/SW) is written in Phase 3.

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
