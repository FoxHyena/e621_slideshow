Folded into OBLIGATIONS, ENGINEERING §6, DECISIONS, REVIEWS and STATE on 2026-11-30; kept as the build log.

# S3 Bridge: library layer notes

Library and unit tests only; no UI wiring. Nothing here is exported from `src/lib/ib/index.ts` and no
first-load file imports it (grep clean). All of it sits in the lazy Inkbunny chunk.

## Built

| File | What |
|---|---|
| `src/lib/ib/hashes.ts` | `cleanMd5` (32 lowercase hex or null: nothing that could add a term or comma to a query), `ibHashes(post)`, `submissionHashes(post)` (all pages), `hashesOfKinds` |
| `src/lib/ib/bridge.ts` | P10 `lookupOnE621(posts, {creds, signal?, lane?, withLargeSmall?})` → `{ matches: Map<PostId, Post>, failed: Set<PostId> }` (`failed`: posts unmatched because a request failed or was cut off at 320, never to be remembered as "not on e621"); `lookupHashes`; `MD5_BATCH = 100`; `bridgePost(ib, e6)` → `{post, e6Id}`; `bridgePosts`; `forYouIdsFromIbFavorites` |
| `src/lib/ib/twins.ts` | P9 `ShownMd5s` (cap `SHOWN_CAP = 3000` posts), `isTwin`, `e621Copies` (the links), `twinVerdict` |
| `src/lib/ib/artistBridge.ts` | P11 `bridgeArtist(name, search, {signal?, now?})` (search is `(pattern, {limit, signal}) => ArtistRow[]`), `urlPattern`, `validIbName`, `ARTIST_TTL_MS` (a week) |
| `src/lib/ib/adapt.ts` (+ `IbHashes`, `IbPostExtra.md5` in `src/lib/e621/types.ts`) | additive: `IbFileRaw` gains `initial/large/small_file_md5`; each page's `ib.md5 = {full?, initial?, large?, small?}` (lowercased, only 32-hex values). No existing field changed. |

## Obligations (status after review round 1)

O9.1, O9.2, O9.3: partly (predicate proven; the feed drop/link is S4 / S3 UI). O10.1: passing. O11.1: partly (real request pending `getArtistsByUrl`, on the parent branch).

Tests per row:

| Row | Tests |
|---|---|
| O9.1 | `ib-twins.test.ts` › O9.1 · single page, full hash…; any of the four hashes counts (initial, large, small); nothing shown or other bytes; case-blind |
| O9.2 | `ib-twins.test.ts` › O9.2 · never dropped…; linked to the e621 posts that hold its pages (the drop is S4's; the link list is `e621Copies`) |
| O9.3 | `ib-twins.test.ts` › O9.3 · an e621 post that cites the Inkbunny page as its source, with other bytes…; the source never decides |
| O10.1 | `ib-bridge.test.ts` › O10.1 · 250 hashes go out as 3 requests of at most 100; initial_file_md5 is added only where it differs; a page of 100 whose initials differ takes two requests; large and small left out unless asked; uses the lane, never a raw fetch; through the real client (URL, 2 req/s gap) |
| O11.1 | `ib-artist-bridge.test.ts` › O11.1 · finds the e621 artist…ignoring case; cached a week; after a week asks again; a miss is cached too; a miss is a same-name suggestion that needs confirmation; name escaping (14 bad names send nothing) |

Also tested: abort (throws AbortError), e621 error (posts stay unmatched, later batches still run, nothing
throws), duplicate hashes (asked once, both posts match), best-match order, For You helper, blacklist on a
matched post (`blacklistedBy` hides it by an e621 tag; `ib:` still applies; e621-only metatags still don't
match). ib-adapt gained one test (hashes). Suite: 633 → 694.

Mutation checks (broken, watched fail, restored): twin rule `pageCount !== 1` → `false` (2 tests failed);
twin rule on `files.meta.md5` only instead of all four hashes (3 failed); `MD5_BATCH` 100 → 101 (4 failed).

## Decisions

- **The artist search is injected** (`ArtistSearch = (pattern, {limit, signal}) => ArtistRow[]`), not imported.
  `getArtistsByUrl` exists on the parent branch (0dae98f); after the merge wire it as
  `(p, o) => getArtistsByUrl(p, { ...o, lane: "bg" })`. Row shape per e621ng: `{id, name, is_active?, urls: {url, normalized_url?, is_active?}[]}`;
  links are read from `normalized_url` (else `url`) and must be `inkbunny.net/<name>` (case-blind, `www.` ok).
  A row with no live link never matches (A1 reversed the old "believe a lone row with no links" rule).
- **Hashes only count if 32 hex.** Keeps a bad value from adding a comma or a term to `md5:`. The shared
  fixture's `md5full0` is therefore not carried into `ib.md5`; the new tests use `ib-bridge-fixtures.ts`.
- **`lookupOnE621` matches page 0 only** (the post it is given), so a multi-page submission gets one match for its first page. S4 or the UI must use the per-slide `ib.e6Id` (set on each matched page by `bridgePosts`), never the card's, for page k. Looking up every page is not done: Looking up every page of a
  51-page comic would swamp a 100-post page. `e621Copies` does read every page's hashes against the shown
  set, which is free.
- **Abort throws, error doesn't.** A caller leaving the screen must not read an abort as "no matches".
  Errors and aborts are never cached (artist bridge); misses are.
- **`bridgePost` returns `{post, e6Id}`**, with the e621 tags unioned per category into a copy of the
  Inkbunny post (id, `ib`, `files` kept by reference). The post's own `id` stays Inkbunny's, so e621-only
  metatags like `id:` keep not matching it (PLAN O6.6). No new field on `Post`.
- Lookup default lane is `"page"`; the artist bridge's caller picks (suggest `"bg"`).

## Open

- Measure on real e621 whether `large`/`small` hashes ever add a match (`withLargeSmall`, default off).
- Confirm the artist row shape live once `getArtistsByUrl` is wired.
- UI wiring: "Also on e621" row, e621 heart on cross-posts, blacklist using `bridgePosts`, For You feed
  from `forYouIdsFromIbFavorites`, confirm prompt for `kind: "guess"`; S4 wires `ShownMd5s`/`twinVerdict`
  into the merged feed. Cache the lookup result per feed so it isn't asked twice.
- Whether e621 accepts `md5:` lists with 100 entries is from PLAN P10 [M]; not re-measured here.

## Review round 1 fixes

- A1 a row with no readable links is never a match (fail closed). A2 a full page (100) with no exact link
  triggers `*inkbunny.net/<name>` then `…/<name>/` before a miss is cached. A3 one search in flight per
  artist (30 concurrent calls: 1 search); `unavailable` is remembered 60 s. A4 key
  `e6ss:v1:ib-artist-bridge:<name>`, `{at, data}` envelope, an index key, 500 keys max (oldest out),
  cached shape validated on read. A5 a non-list reply is `unavailable`, nothing throws. A6 e621 names must
  be valid tag names. A7 several linked rows: prefer the one named like the artist, else `guess`.
  Links are read from `normalized_url` (else `url`) per the real e621 row shape; the `url_string` guess is gone.
- B1 bridged post takes the stricter rating. B2 `ib.e6Id` on the post (and each matched page); pages get
  e621 tags/rating too (pages beyond page 0 only where `matches` holds them: the lookup asks page-0 hashes).
  B3 abort checked first; `lookupOnE621` returns `{matches, failed}`. B4 `limit = 320`, hashes still 100.
  B5 malformed e621 ids are skipped.
- C1 `ShownMd5s.add`: S4 must add only emitted, post-blacklist posts. C2 `files?.meta?.md5`.
- D1 tests reset the lane and globals, use fake timers for the 550 ms gap, assert fetch never called.
- Mutation checks: link-less row believed (A1: 1 test failed); rating not stricter (B1: 2 failed).

## Review round 2 fixes

- Dedupe and abort: the shared artist search runs under its own `AbortController`, stopped only when every
  waiter has left; each waiter leaves on its own abort (AbortError) without affecting the others.
- Ambiguous rows: exact name, then name minus a trailing `_(artist)`, else a `guess` with `needsConfirm` and
  `candidates: [{id, name}]`. Choice: it **is cached** (a week) as `{hit: null, candidates}`, so it isn't
  re-asked; it is never cached as a confirmed match.
- Index: read-modify-write under `navigator.locks.request("e6ss:ib-artist-bridge", …)` when present, else
  an in-tab queue. An unreadable index (`bigStorage.getChecked` gives `{ok:false}`; a small additive read
  in `src/lib/bigStorage.ts`) evicts nothing and isn't rewritten; one that isn't a list is restarted without
  evicting; only keys with the cache's prefix are ever deleted; the index is capped at 500.
- Inactive artists and links are skipped; a lone row named unlike the artist on a full first page is
  checked with the exact patterns first. A reply cut off at 320 marks its hashes `failed`. The For You
  helper and `bridgePost` require a positive whole e621 id. Cache writes aren't awaited (a memory layer
  answers meanwhile); expired or ill-shaped entries are deleted when seen.
- Mutation checks: abort when any waiter leaves instead of the last (3 tests failed); ignoring an
  unreadable index (1 failed).

## For ENGINEERING §6 (to fold in)

| Key | Holds | Kept |
|---|---|---|
| `e6ss:v1:ib-artist-bridge-index` (bigStorage) | the list of `ib-artist-bridge:<name>` keys, oldest first, at most 500 | updated under the Web Lock `e6ss:ib-artist-bridge` (else one tab's queue); only keys with the bridge's own prefix are evicted |

The `ib-artist-bridge:<name>` row's `data` is `{ hit: {id, name} | null, candidates?: {id, name}[] }`.

## Review round 3 fixes

- Locks: reading `navigator.locks` or calling `request` failing, or a lock not granted in 5 s
  (`LOCK_WAIT_MS`, its own AbortController), runs the write in this tab; work that fails inside the lock is not
  run again. The index read-modify-write is proven to run inside the lock.
- The disk read on the ask path gives up after 2 s (`DISK_WAIT_MS`) and counts as a miss; it is skipped when the
  shared ask is already aborted, so a blocked IndexedDB can't leave an entry in flight for the page's life.
- One `put` applies the memory cap; an expired entry is removed from the index as well as the store; an
  entry whose write failed isn't indexed, and evicted keys are deleted only after the index is written.
  An expired "unavailable" mark is dropped when seen, and an error after every waiter left isn't recorded.
  The "exact searches" shortcut applies only when the lone row's name equals the Inkbunny name (not `_(artist)`).
- Tests: the "answer doesn't wait for the disk" test now fails if it does; a late joiner after an abort;
  memory expiry and bound; `beforeEach` waits for pending cache writes.
- Mutation checks: no fallback after a lock failure (2 failed); no timeout on the disk read (the hangGet test; the second failure in that run was a side effect). Only the hangGet test covers the 2 s disk timeout.
- **Follow-up, not done:** `bigStorage.open` (opening IndexedDB) has no timeout of its own; it is
  pre-existing, and every caller of `bigStorage` shares the exposure.

## Review round 4 (clean) cleanup

- Disk calls inside a write are bounded by `DISK_WAIT_MS`; a hung one counts as a failed write, so a hung
  `set` doesn't block the next `remember`. The index is read before the entry is written; unreadable means
  neither is written. `forget` re-reads the key inside the lock and keeps a fresh entry another tab wrote.
  "Couldn't ask" marks are pruned (expired ones, then a cap of 200). An AbortError from `search` itself
  (the client's own timeout) with no caller abort is `unavailable`, not an abort.
- **Accepted limit:** if the Web Lock can't be had (another tab holds it past `LOCK_WAIT_MS`), the write
  runs in this tab without it; two tabs can then race on the index and orphan an entry beyond the 500 cap.
