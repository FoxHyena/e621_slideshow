# S3 Bridge: library layer notes

Library and unit tests only; no UI wiring. Nothing here is exported from `src/lib/ib/index.ts` and no
first-load file imports it (grep clean). All of it sits in the lazy Inkbunny chunk.

## Built

| File | What |
|---|---|
| `src/lib/ib/hashes.ts` | `cleanMd5` (32 lowercase hex or null: nothing that could add a term or comma to a query), `ibHashes(post)`, `submissionHashes(post)` (all pages), `hashesOfKinds` |
| `src/lib/ib/bridge.ts` | P10 `lookupOnE621(posts, {creds, signal?, lane?, withLargeSmall?})` → `Map<PostId, Post>`; `lookupHashes`; `MD5_BATCH = 100`; `bridgePost(ib, e6)` → `{post, e6Id}`; `bridgePosts`; `forYouIdsFromIbFavorites` |
| `src/lib/ib/twins.ts` | P9 `ShownMd5s` (cap `SHOWN_CAP = 3000` posts), `isTwin`, `e621Copies` (the links), `twinVerdict` |
| `src/lib/ib/artistBridge.ts` | P11 `bridgeArtist(name, search, {signal?, now?})`, `urlPattern`, `validIbName`, `ARTIST_TTL_MS` (a week) |
| `src/lib/ib/adapt.ts` (+ `IbHashes`, `IbPostExtra.md5` in `src/lib/e621/types.ts`) | additive: `IbFileRaw` gains `initial/large/small_file_md5`; each page's `ib.md5 = {full?, initial?, large?, small?}` (lowercased, only 32-hex values). No existing field changed. |

## Obligations now passing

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

- **The artist search is injected** (`ArtistSearch`), not imported. `src/lib/e621/client.ts` has no
  `/artists.json` call and its `request`/lane are private; adding one was outside the files this slice
  could touch. **Needs a follow-up in the e621 client** (about 15 lines): export
  `getArtistsByUrl(pattern, creds, signal?, lane = "bg")` calling
  `request("/artists.json", { params: { "search[url_matches]": pattern, limit: 10 }, creds, anonymous: true, signal, lane })`,
  throwing `E621Error` on a non-list, and pass `(p, s) => getArtistsByUrl(p, creds, s)` to `bridgeArtist`.
  The row shape (`urls[]` or `url_string`) is a guess from e621ng, since e621 pages are blocked here:
  `bridgeArtist` checks every returned link really is `inkbunny.net/<name>` (case-blind, `www.` ok) and
  believes a lone row only if it lists no links at all. Check the real shape in the owner's first run.
- **Hashes only count if 32 hex.** Keeps a bad value from adding a comma or a term to `md5:`. The shared
  fixture's `md5full0` is therefore not carried into `ib.md5`; the new tests use `ib-bridge-fixtures.ts`.
- **A multi-page card's lookup uses its page-0 hashes** (the post it is given). Looking up every page of a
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
- Add `getArtistsByUrl` to the e621 client (above) and confirm its row shape live.
- UI wiring: "Also on e621" row, e621 heart on cross-posts, blacklist using `bridgePosts`, For You feed
  from `forYouIdsFromIbFavorites`, confirm prompt for `kind: "guess"`; S4 wires `ShownMd5s`/`twinVerdict`
  into the merged feed. Cache the lookup result per feed so it isn't asked twice.
- Whether e621 accepts `md5:` lists with 100 entries is from PLAN P10 [M]; not re-measured here.
