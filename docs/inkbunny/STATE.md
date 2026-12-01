# State
Phase: 3 — Plan the app side       Updated: 2026-11-30
Branch: claude/pensive-williams-51e2d7 (holds the analysis commits 50eab61, c2fad4e + origin/main merged). Push target: the same name on origin.
PR: none
Worker: https://elicks21-ib.oreothehyena.workers.dev (second deploy 2026-11-29, version 9bb4db01: the reviewed live fix)                    Owner checks O1–O7: all pass from a Vercel preview (2026-11-30)

## S5 (the site switch), branch `s5-switch` from 26f591e (2026-12-01)
Built: one app-wide switch (eLicks21 · stInkBunny · Both) at the tab bar's right end (tap, flick, press-slide; sidebar row on a computer), one saved key `site` with the old chips as the first pick, colours and the second tab (Popular on stInkBunny) follow it, Search follows it (asks on Both), Following, Favorites and Artists follow it, Both with one site signed in (two-line banner), Your favorites on Both with the count line, the first arrival and welcome toast. Mixed search is S6 (owner). DECISIONS "S5 built" and what follows it; UX §16, §18; REVIEWS "S5 round 1, 2". First load 200.0 KB (e621-only, limit 200), 227.0 KB (Inkbunny on, signed in, limit 228). Unit 1143; e2e (e2e/ib-switch.spec.ts and the affected specs) pass; the screenshot spec `ib-switch-shots.spec.ts` runs with E6_SHOTS=<folder>. Owner checks on a real phone: the three hands on the switch with a thumb, the circle and the rise, the tab bar at 320 and 375, the goo on the bar, the welcome toast.

## S6 (mixed search on Both), branch `s6-mixed-search` from b53b99c (2026-12-01)
Built: Search on Both is one box for both sites (owner-locked as drawn): plain words to both, a minus hides on both (Inkbunny by keyword, client-side: whether its own search takes a minus is unknown), words only e621 has narrow e621 and one line names them, Order chip Newest · Most favorited (the sites take turns), one suggestion list with both counts and "artist on e621 / Inkbunny" rows, the side's mark in the field with "Search tags / keywords / both", Results through S4's MergedQueue (`bothSearch`), per-site failure row, Play, share link round trip (an e621-only visitor gets e621's half), Recent on Both its own list; `search-site` retired. Code: `src/lib/query/mixed.ts` (first load, tiny), `src/lib/ib/mixed.ts`, `bothFeeds.ts` `bothSearch`, `src/screens/ib/BothSearch.tsx`, `BothSearchField.tsx`, `BothResults.tsx`. DECISIONS "S6 built"; UX §5, §18; REVIEWS "S6 round N". e2e: `e2e/ib-mixed-search.spec.ts` (behaviour), `ib-mixed-search-shots.spec.ts` (screenshots with E6_SHOTS=<folder>). Numbers: unit 1170; full e2e (3 workers) 601 passed, 2 failed (video:97 known flake; ib-following:339 passes alone); first load 200.4 KB e621-only (limit 200, the owner raises it to 210), 227.6 KB Inkbunny on and signed in (limit 228); four review rounds (REVIEWS "S6 round 1-3", round 4 clean).

## Next step
Gate 0 is met for everything but production: from a Vercel preview, the guest checks (G1–G5) and the
owner's sign-in, heart, un-heart and sign-out (O1–O7) all pass through the app's `/ib` routes
(TESTING). P7 is settled: the inbox time field is `unread_datetime`. Phase 3: drafts v2 of
ENGINEERING.md and UX.md (09baedc; new: UX §14, the Inkbunny theme, the owner's ask) went through the four
allowed rounds (now UX v7, ENGINEERING v6). The owner OK'd the screens page (no public notice on hearts). **Phase 3 is done. Phase 4 (S1 Guest) is under way**: the Worker is stripped to pictures, reviewed clean in two rounds, deployed (6d3e1003) and checked live. `connect-src` now allows the Worker (9ba0456). First load measured on a production build with `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`: 190.7 KB of 200 (9.3 KB room; S1's first-load parts target < 2 KB), so no trimming. S1 is split (DECISIONS "S1 split"): S1a (the id brand, `ids.ts`, `sources.ts`) is done: committed (ccbc0ad), two clean review rounds, first load 191.1 KB. S1b (`ibFlags` and prefs, `theme.ts`, the `/ib-*` routes and `postParam`, the import rule) is done: three review rounds, the last clean; first load 192.1 KB. S1c–S1f are done (Checklist). S1g and S1h ran in parallel worktrees; both are merged. The S1 UX and design round 1 is done (REVIEWS "S1 UX and design round 1": 12 fixed, 3 declined). **S1 is done** (four UX/design rounds, manual checks against the mock and the real site as a guest). **S2 is built and merged** (S2a, S2b, S2c; S3a too), and the owner walked it live on localhost:3630 (2026-11-30, TESTING "owner walk" sections): sign-in, inbox, hearts, watched artists, favorites and the sign-out set pass. The walk found and fixed: sids with commas (0f6cbfd), Inkbunny's code on a sign-in error, videos playing their full file (3b2b426), guest-blocked posts shown to members (aec1a22), one heart per post, Inkbunny's (4a72cbd; S4's heart favorites both), and "Your Inkbunny favorites" on Inkbunny's search (ef677f6). The S2 UX/design rounds are done (four rounds; round 4's UX was clean and design's last two "important" items, the long robot-check toast and no danger ring on a wrong password, were declined as e621's own; for the owner). S3b is merged (fdafa2e). **S4 Both is built and merged** (f6c5085: S4a and S4b with their code rounds, then one whole-slice round; REVIEWS "S4 merge review"). **The S4 UX/design rounds are done** (four rounds; REVIEWS "S4 UX and design round 1-4"; owner calls: a cue that one heart favorites both sites, a site glyph beside the footnote's site word). **Next: Phase 5**, then Phase 6. Owner: Q10 (Inkbunny-on first load is now 262.5 KB) and TESTING "S4: Both" B1–B8. Owner checks still open: L6, L10/F6/F7 (a day later), L11, F3, F8, F9, H2, H5–H7, W3.

Lessons from the live run, already in the code: Inkbunny's own `general-loggedin` input tells signed
in from out (the sign-out is a script, not a link); picture hosts are regional mirrors (`va.` from
Vercel, `sf.` from home), so the P5 adapter keeps only the path.

Before production (Phase 6, not now): the owner answers **Q9** (where the rate limits live), then sets
`IB_ON=1` for Production along with the merge. `IB_JAR_KEY` is set (Preview and Production). The
Origin check holds on previews; on a LAN address it is still unchecked.

Open follow-ups (owner walk): a member's post hidden by their own Inkbunny ratings (`hidden`) is counted as unavailable ("isn't on Inkbunny"); word it as a rating; a guest never sees a guest-blocked post (`api_submissions` leaves it out), so the guest well "Sign in to see this post" shows only from a cold link.

Open follow-ups (S4 merge): since S3b, loading the Inkbunny chunk starts `getIbSeeds()` → `getRec()`, so an Inkbunny-on user signed in to e621 runs a For You profile sync (a GET of their e621 favorites) without opening For You; decide whether `getIbSeeds` should wait for For You. Inkbunny's inbox usually misses Both's 1.5 s first paint (more than one request on its lane): its posts then come behind the pill (B6 will show how often).

Open follow-ups (S1h): the owner should confirm Inkbunny's real BBCode tag list (`section`, `hr`, `spoiler`, `list`… are not
stripped: `plainDescription`, `src/nav/postLinks.ts`); `useIbPost` and `useViewedPost` pass no abort signal, so a screen left
mid-ask still finishes its (shared, kept) ask; the 200 ms busy dot on the "Show Inkbunny in the app" switch.

Open follow-ups (S3 library): `request()` in `src/lib/e621/client.ts` throws a raw SyntaxError on a non-JSON 200 (a Cloudflare page); `bigStorage.open` has no timeout (pre-existing); measure whether `large`/`small` hashes add matches on real e621 (needs the owner's OK to make real e621 requests).
Open follow-ups (S1f): a feed dropped by a chip or span change keeps its in-flight Inkbunny call until the registry evicts it (pre-existing; a quick double tap spends a lane slot); dispose a non-kept feed when its last ref drops.

Follow-ups: strip the Worker to pictures only (review + the owner's deploy yes); a longer sign-in
timeout; the Worker's test exports so `wrangler dev` works; G6 on a `va.` picture path through the
Worker; the deferred minors in REVIEWS.

## Checklist
- [x] Phase 1: read PLAN, code, e6-sync, CF docs; re-grep P6 (ENGINEERING.md); OBLIGATIONS.md. Gate met 2026-11-29: no new questions.
- [x] Gate 0 (production steps remain, Phase 6): [x] Worker written + 60 tests (0e1ac0c); [x] round 1 (20 findings, REVIEWS.md); [x] round 2 (9 findings, 1 material, fixed; 78 tests); [x] dev page; [x] round 3 (12 findings, 2 material status bugs, fixed; 91 tests); [x] round 4 (8 findings, 2 material, fixed; 99 tests) — closed by the owner (Q7); [x] owner `wrangler login` + `JAR_KEY` secret; [x] first deploy (Q7 closed, owner yes); [x] live checks G1–G17 run: G4, G7–G9 (screen), G12–G15, G17 pass; G1–G3 flaky (empty 200s), G6 full file 302 → fix written; fix round 1 (9 findings, 1 material, fixed; 112 tests); [x] fix round 2 (9 findings, 1 material, fixed; 124 tests); [x] fix round 3 (10 findings, 4 material, 8 fixed, 2 accepted; 136 tests); [x] fix round 4 (clean; minors deferred); [x] second deploy (9bb4db01, owner yes); [x] live checks found Inkbunny ends sessions used through the Worker (Q8); [x] Q8: Vercel Function, preview test passed; [x] port written (src/server/ib, /ib routes; 122 tests); [x] port review round 1 (security none; 12 minors, fixed; d182925); [x] port review round 2 (3 material, fixed); [x] port review round 3 (clean; minors deferred); [x] preview guest checks (G1–G5 pass from Vercel; Origin check holds on previews; 4129bee); [x] owner sign-in on the preview: O1 pass, O6 pass (P7: `unread_datetime`), O2 `off` (no key yet); [x] IB_JAR_KEY on Vercel; [x] website sign-in fixed to Inkbunny's marker (fda80b5, eb402ac; reviewed clean); [x] O1–O7 all pass from the preview; [x] P7 field settled (`unread_datetime`); [x] before production: Q9 answered (Vercel Firewall rule, 2026-12-01), IB_ON=1 and NEXT_PUBLIC_IB_WORKER set for Production, the owner's yes ("Let's do it"); [ ] the merge
- [x] Phase 3: [x] drafts v2 (09baedc); [x] round 1 (UX 15, Plan 15, all fixed; 41d2957); [x] round 2 (UX 11, 7 material; Plan 12, 7 material; all fixed; c552ff7, e056854); [x] round 3 (UX 16, 3 material; Plan 19, 8 material; all fixed); [x] round 4, final (UX 10, 3 material; Plan 6, 2 material; all fixed; UX v6, ENGINEERING v6); [x] owner OK on the screens Artifact (1 and 2 OK; 3 dropped: no public notice on hearts; DECISIONS 2026-11-30)
- [x] S1 Guest (obligations: P1, P4, P5, P6, P12): done 2026-11-30 at 69e1d3d (unit 850, e2e 396 passed + the 7 environment-only, first load 196.3 KB)
  - [x] Worker strip written (d0f1c35); [x] round 1 (0 material; 07e13fc); [x] round 2 (0 material; b5a2ded); [x] owner deploy yes + deploy (6d3e1003) + `JAR_KEY` deleted; [x] live picture checks (TESTING "Third deploy"); [x] `connect-src` (9ba0456); [x] budget measured with the Worker set: 190.7 KB, no trimming; [x] S1a written: `PostId` brand across the app, `ids.ts`, `sources.ts` (ccbc0ad; first load 191.1 KB); [x] S1a round 1 (0 material; 33fedaa); [x] S1a round 2 (clean); [x] S1b written: `ibFlags` + prefs fields, `theme.ts`, `/ib-*` routes + `postParam`, the import rule (first load 192.1 KB); [x] S1b round 1 (2 material, fixed); [x] S1b round 2 (1 material, fixed); [x] S1b round 3 (clean); [x] S1c written: the theme (tokens, site blocks, Shell `data-site` + `theme-color`; pixel diff clean); [x] S1c round 1 (1 material, fixed); [x] S1c round 2 (1 material, fixed); [x] S1c round 3 (clean): S1c done; [x] S1d written: `adapt`, `client` (lane, guest, epoch, error map), `IbQueue`, `feeds`, the `ibCore` door with its marker, e621-only blacklist metatags, `e2e/ib-mock.ts`, OR.1 e2e (first load 193.1 KB); [x] S1d round 1 (1 material, fixed); [x] S1d round 2 (1 material, fixed); [x] S1d round 3 (clean; 4 minors fixed or recorded): S1d done; S1e split in three (DECISIONS); [x] S1e written: an Inkbunny post in every module (`postLinks.ts`, labels, share, Open on Inkbunny, avatars, no score or Follow pill, `ib:` blacklist, heart guard, picture reports, sheets, seeds, scroll restore, SW test, O6.12 test); [x] S1e round 1 (2 material, fixed); [x] S1e round 2 (1 material, fixed); [x] S1e round 3 (clean): S1e done; [x] S1f written: artist page (avatar, count, Gallery · Scraps · Favorites, chips), favorites by name, Results, Search switch + autocomplete + Recent + Popular, state panels by cause, tag holds by site, Inkbunny share links, For You guard, e2e host check; [x] S1f round 1 (3 material, fixed; 0db22fe); [x] S1f round 2 (3 material, fixed; 4f2e7d4); [x] S1f round 3 (clean; 3 nits fixed): S1f done; [x] S1g (player and comics, run in parallel in its own worktree): three review rounds, the third clean; merged (3b37eb5), Inkbunny e2e 61/61 on the merge; [x] S1h (post page, Zoom/Save, cold links; parallel worktree): three review rounds, the third clean; merged this branch in and moved both slices onto one submission fetcher (`ibSubmission`); that merge reviewed (0 important in code, fixed in 2b2bb41); merged here; [x] S1 UX/design rounds 1–4 (round 4: code and UX clean, the one design important fixed; REVIEWS) and the manual checks at 375×812 and 1280, against the mock (the shot spec) and the real site as a guest (TESTING "S1 Guest — manual checks"); [x] the e621 sign-in sheet's colours over an Inkbunny screen (e2e): done in S3a (e2e/ib-bridge.spec.ts)
  - [x] S1h written and merged with S1g (final tree: unit 849, first load 195.9 KB, e2e: only the 7 environment-only failures) (branch `s1h-post`): the Inkbunny post page and fetch by site (one fetcher with S1g: `ibSubmission` through `useIbSubmission`, page and viewer), the missing / guest-blocked / friends-only states, cold links with the "Show Inkbunny in the app" switch, "Inkbunny isn't available on this site yet" for a build without the Worker, Zoom and Save through the Worker's `/img/` (`fullUrl`); e2e/ib-post.spec.ts; DECISIONS "S1h", REVIEWS "S1h build log"; [x] S1h review rounds 1–3 (round 3 clean); compact Sign in on the guest well stays `TODO(S2)`; S1g's single-page `/ib-comic` must hand over to `ibPost`
- [ ] S2 Signed in (P3, P7, decisions 3–5), split in three (DECISIONS "S2 split"): built, merged (S2c merge reviewed clean, 92436a0), owner's live walk mostly passed; [x] S2 UX/design rounds 1–4 (round 4: UX clean; design's 2 remaining "important" items, long robot toast and no danger ring on the password, declined as e621's own; REVIEWS)
  - [x] S2a sign-in, sessions, sign-out (branch `s2a-signin`): the Inkbunny sign-in sheet, both sessions, Remember, sign-out, Settings › Sources, the compact Sign in wells, PRODUCT principle 4; unit 902, first load 196.5 KB, two review rounds (code + security each), round 2 clean (REVIEWS "S2a review round 1, 2"); merged here (on a blocked well, Open on Inkbunny is quiet under Sign in and tonal alone). Owner's live walk: TESTING "S2a" L1–L11 (after the merge); P3's day-long half (O3.4) is L10
  - [x] S2b Following inbox (branch `s2b-inbox`): marker M, threshold T, New, Updated, divider, rid expiry, the "Sign in" rows and the e621 · Inkbunny chip (Both is S4's); unit 933, e2e only the known failures, first load 197.3 KB (e621-only); two code review rounds, round 2 clean (REVIEWS "S2b review round 1, 2"). **Open: QUESTIONS Q10** (an Inkbunny-on, signed-in cold /following is ~245 KB). Owner's walk: TESTING "S2b" F1–F10
  - [x] S2c the heart (branch `s2c-heart`, from 8cd51f1 + 6f95bd8): `webFav`, `webQueue`, `ibHeart` and every fallback (friends-only, refused, busy, unreachable, expired session with the pending heart, Reading only with the outlined "Open on Inkbunny ↗" pill), the second "Inkbunny" pill on a matched post (replaced by one heart, Inkbunny's, at the owner's walk: 4a72cbd), `favs.reset(site)`, watched artists (`ibWatches`: Artists › Following, the artist page, the inbox's count and "watch no one"), Favorites on Inkbunny's chip, Hide favorited on the inbox. DECISIONS "S2c"; OBLIGATIONS OD.4/OD.5/OR.2/O6.3 and O-S2c.1–6 passing; owner walk in TESTING "S2c" (the owner presses the real hearts). First load 199.1 KB (e621-only) and 254.0 KB (Inkbunny on, signed in; Q10 open).
- [ ] S3 Bridge (P9 linking, P10, P11): [x] library layer done and reviewed (4 rounds, the last clean), merged at 30ad658 with the default artist search wired (`getArtistsByUrl`, bg lane); [x] **S3a** (branch `s3a-bridge-ui`, from S1's tip; DECISIONS "S3 split"): the md5 lookup in feeds and on a cold post, e621 tags for the blacklist, the "Also on e621" footnote and row, the e621 heart on a matched post, the artist bridge and its confirm, e621's sign-in sheet colours over an Inkbunny screen (e2e); [x] **S3b** (branch `s3b-foryou`, from 6e4cce8; DECISIONS "S3b"): Inkbunny favorites into For You through matched e621 posts (`readSeeds`, `src/state/ibSeeds.ts`, `rec.setSeeds`/`withSeeds`, not recommended back, kept a day with Remember, For You waits for what was kept) and the Sources footnote (UX §17); OBLIGATIONS O-S3b.1–9; owner checks TESTING "S3b" FY1–FY7; unit 1080, e2e 486 passed, first load 199.0 KB (e621-only), 255.7 KB (Inkbunny on, signed in); three review rounds, the third clean (REVIEWS "S3b review round 1–3"). Open follow-up: `setSeeds` compares ids only
- [x] S4 Both (P8, P9 dropping), split in two (DECISIONS "S4 split"; branch `s4-both` from e0254b4)
  - [x] S4a (chip, Sources note, `MergedQueue`, twins dropped in the feed, Favorites on Both): `src/lib/ib/merge.ts`, `bothFeeds.ts`, `src/screens/ib/BothFavorites.tsx`, `BothRow.tsx`; OBLIGATIONS O8.1, O9.1-3, O-S4a.1-2 passing; unit 1103 (+34), e2e 504 passed + ib-both 6/6, first load 199.1 KB (e621-only), 258.3 KB (Inkbunny on, signed in); review rounds: see REVIEWS "S4a"
  - [x] S4b (Following on Both with both markers, the 1.5 s first paint, the combined mark, the one heart that favorites both sites): `BothFollowing.tsx`, `bothFollowing` in `bothFeeds.ts`, `favs.ts` `both`, `PostFoot` "Also on Inkbunny", `markSeen(…, quiet)`; OBLIGATIONS O8.2, O-S4b.1 passing; unit 1124, e2e 504 passed + the 7 known (full run), first load 199.3 KB (e621-only), 262.5 KB Inkbunny on and signed in (ceiling 265, QUESTIONS Q10 update); review rounds: REVIEWS "S4a round 1-2", "S4b round 1-2"
  - [x] S4 UX and design rounds (REVIEWS "S4 UX and design round 1-4"): four rounds; round 4 still had 3 UX "important" items (the heart not saying it favorites two sites; no shots of some rare states; sites told apart by the footnote word only), all left for the owner; design's round 4 was clean. First load 199.5 KB (e621-only), 262.7 KB (Inkbunny on, signed in)
  - Owner checks pending: TESTING "S4" B1-B8
- [ ] Phase 5: manual pass. [x] the mocked half (2026-12-01, branch `phase5`; TESTING "Phase 5: manual pass (mocked)"): every screen at 375 and 1280 against the mocks with the console watched (no page errors; only the deliberate failures log), Inkbunny off clean, break-ui worst cases through the mocks (3 breaks fixed: long keyword and name chips on the post page and Post info, a long name in the not-found state, BBCode raw on the comic page; the rest held), `e2e/phase5.spec.ts` kept as the regression. [ ] the owner's half: the real-account tables (L, F, H, W, FY, B) in TESTING
- [ ] Phase 6: draft PR, local URL handed over

## Blocked on
Nothing for Phase 3. Production waits on Q9 and the owner's yes. Done: `IB_JAR_KEY` on Vercel; O1–O7;
`wrangler login`; `JAR_KEY` secret; Worker deploys 2669b52f and 9bb4db01; Q8 answered.

## Notes for a fresh session
- Worker: `pnpm -C worker install --ignore-workspace` (the root pnpm-workspace.yaml would claim it), then
  `pnpm -C worker typecheck && pnpm -C worker test`. `npx wrangler deploy --dry-run --outdir <tmp>` builds
  without an account.
- Work branch is `claude/pensive-williams-51e2d7` (worktree `pensive-williams-51e2d7`), per the session
  that started this run; the analysis branch stays as it was.
- main moved: #61 took first load from 200.0 to 190.7 KB, so PLAN §6's "199.5, 0.5 KB headroom" is stale
  (see DECISIONS 2026-11-29 budget entry).

## S1g (player and comics), branch s1g-player
Written: the player and viewer step through every page (`src/lib/slideshow/pages.ts`: slides, page and post steps, the owners a
visit has seen), the cap counts posts and the player stops on its own cap block (`TODO(S4)` for Both), `/ib-comic/<sub>`
(`IbComicScreen`, lazy through `ibCore()`), the card's "Comic · 12 pages ›" well, `read=ib<sub>.<page>`, a submission as
its own comic source (`ibComicOf`), `ibSubmission` (a submission by number, kept for the visit), the Bends fallback mark in
Inkbunny's colours, and the deferred S1e theme e2e. Tests: `src/lib/__tests__/ib-player.test.ts` (11), `e2e/ib-player.spec.ts` (18);
page-stepping and the cap were mutation-checked. Not done (S1h): the post page, Zoom/Save, cold `/ib-post`, the kill switch.
Owner check: Inkbunny's `type_name` is "Comic" for a comic (read from the API docs, not a real reply). Review rounds: the parent runs them.

S1g review round 1 (two reviewers, 5 important, 5 nits): all fixed; the new unit file is `ib-submission.test.ts` (5), e2e `ib-player.spec.ts` now 25. See REVIEWS "S1g review round 1". The compact Sign in on a blocked post waits for S2.
S1g review round 2 (1 reviewer, 3 important, 3 nits): all fixed; see REVIEWS "S1g review round 2" and DECISIONS. `ibSubmission`'s API is documented in DECISIONS for S1h to unify onto.
S1g review round 3: clean (4 nits fixed); `ib-busy.test.ts` added. Ready to merge.

## S1 UX and design round 1 (results)

12 findings fixed, 3 declined (REVIEWS, DECISIONS 2026-11-30). On the final tree: unit 850; `tsc` and `eslint` clean; full e2e 379 passed, 18 skipped,
8 failed: exactly the 7 environment-only ones (comics :143 and :264, desktop :130, screens-v6 :164 and :464, viewer :185 and :212) plus `ib-post.spec.ts:53`,
which expected the artist keyword in lower case and was updated (the file passes, 64/64 with `ib-screens` and the new `ib-round1.spec.ts`, 16 tests).
Budget (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`, port 3632, server stopped): first load 196.2 KB of 200 (was 195.9), 407.7 KB with idle prefetch.
Screenshots retaken (28 a size) in the session's `shots-s1-r2`.

## S1 UX and design round 2 (results)

14 findings (3 important, the rest nits): all fixed or answered, 4 declined (REVIEWS "S1 UX and design round 2", DECISIONS 2026-11-30). Results: unit 850; `tsc` and `eslint` clean; full e2e (3633) 385 passed, 20 skipped, 8 failed: the 7 environment-only ones plus `settings.spec.ts:76` (a known flake; the file passes alone); `ib-round1` 22 and the other Inkbunny specs pass. Budget (3634, stopped): first load 196.3 KB, 408.0 KB with idle prefetch. Shots in `shots-s1-r3` (31 a size).

Open follow-ups (S1 UX): e621's TagInput suggestions are as wide as the input, so long tag names truncate at 375 the same way Inkbunny's did; not changed here (e621 is out of scope).

## S1 UX and design round 3 (results)

See REVIEWS "S1 UX and design round 3". Open follow-ups (S1 UX): Popular's grid toggle; the "Show Inkbunny" row's place at 1280 vs 375; the post page's two ⋯ / Share paths, Post info's initial focus on the artist row, the Play FAB over the first chip at 375 and the 1280 single column for Artist, Popular and Search are the same as e621's (inherited).
Round 3 results: unit 850; `tsc` and `eslint` clean; full e2e (3633) 395 passed, 20 skipped, 8 failed: the 7 environment-only ones plus `states-v6.spec.ts:61` (a flake; the file passes alone, 16/16). Budget (3634, stopped): first load 196.3 KB, 408.3 KB with idle prefetch. Shots in `shots-s1-r4`.

## S1 UX and design round 4 (results)
The last round (GOAL §4: four at most). Code and UX clean; design's one important (the guests-hidden artist's
Open on Inkbunny had no glyph) fixed with the shared component, and Post info's Inkbunny line put in the
footnote's order (69e1d3d). Final tree: unit 850, e2e 396 passed + the 7 environment-only, first load 196.3 KB.
Open follow-ups (S1 UX round 4; the `off` wording is done, DECISIONS 2026-11-30): artist-not-found Search could carry the name into the field; a chevron on the comic page's
artist row and Open on Inkbunny in the comic ⋯ sheet; Popular-empty at Month has no action; the turn-on toast
sits over the first card's fav pill; the reader chip's chevron direction (inherited).

## S2a, S3a and S2b merged (scratch `merge-s3a`, then fast-forwarded here)
Unit 984; e2e 446 passed + the 7 environment-only; first load 198.0 KB e621-only (2 KB room), 250.5 KB with
Inkbunny on and signed in (Q10, waiting on the owner). Open follow-ups: `IbQueue.bridged()`/`adopt()` can miss a
late twin that lands between the 4 s cap and the page push (push first, then adopt); the first inbox page waits
up to 4 s on a slow e621.


## S2 UX and design round 1 (results)

26 rows in REVIEWS "S2 UX and design round 1" from 29 findings (UX 15, design 14): 12 fixed (wording, wrapping, hit areas, fills, one Search-site bug), 14 declined with reasons; two copy
questions left for the owner (the "Or" row above e621's landing; the sidebar's "Not signed in" on Inkbunny screens). Results: unit 1012; `tsc` and `eslint` clean; full e2e (3691) 484 passed, 85 skipped, 1 failed
(`settings.spec.ts:76`, a known flake: passes alone); new `e2e/ib-round-s2-1.spec.ts` (8). Budget (production build with the Worker set, 3692, stopped): first load 198.9 KB e621-only (was 199.1), 254.0 KB Inkbunny on
and signed in (Q10), 414.5 KB with idle prefetch. Shots: 100 (50 a size) in the session's `shots-s2-r1` and, after the fixes, `shots-s2-r2`; `e2e/ib-shots.spec.ts` now takes the S2 screens too (`-g S2`).
Open follow-up: the white smear on the tab bar in the heart shots (goo caught mid-flight by `animations: "disabled"`, not reproduced as a DOM leak): look on a device; the three-page card's Reading only pill at 375 has no shot.


## S2 UX and design round 2 (results)

13 rows in REVIEWS "S2 UX and design round 2" (UX 6 and design 8 findings, plus the owner's two answers): 2 important (the Reading only footer overflowing at 375, found by both; the Show button's hit area), both fixed; 4 nits fixed, 5 declined with reasons. Owner decisions built: "Or sign in to Inkbunny" now sits under e621's landing card; the 1280 sidebar footer says "e621: Not signed in" while Inkbunny is on (unchanged when off). Not clean: a round 3 is needed.
Checks: unit 1012; typecheck and lint clean; full e2e (3691) passed apart from known flakes (following:283, ib-following:243/333, all pass alone); new `e2e/ib-round-s2-2.spec.ts` (5); first load 198.9 KB e621-only, 254.1 KB Inkbunny on and signed in, 414.5 KB with idle prefetch. Shots: `shots-s2-r3` (before), `shots-s2-r4` (after), in the session scratchpad. Still with the owner: the white smear on the tab bar (shots 90-92).


## S2 UX and design round 3 and 4 (results)

See REVIEWS "S2 UX and design round 3" and "round 4". Round 3: 1 important (sidebar footer cut, fixed). Round 4: UX none; design 3, one a regression of the fix (balance added), two declined as e621's (for the owner). New `e2e/ib-round-s2-3.spec.ts`. Shots: `shots-s2-r5`, `shots-s2-r6`.

## Release check (2026-12-01, at 878cf9a)
Unit 1175, `tsc`, `eslint`, Worker tests 38: clean. Full e2e (3 workers, port 3782): 628 passed, 124 skipped, 3 failed:
`settings.spec.ts:76` (the known flake; passes alone 3 of 3) and `screens-v6` "Sort drops 8" and "title row floats"
(the environment-only pair: the page is 360 wide in headless Chrome at 375, a scrollbar's 15 px; a bisect over this
branch lands on a docs-only commit, cad4903, so the code doesn't decide it; main passes them on this machine).
Budgets on a production build (local prod, 3640): e621-only 201.0 KB (limit 210), Inkbunny on and signed in
228.2 KB (guard 232). Production: Q9's Firewall rule live; `IB_ON`, `NEXT_PUBLIC_IB_WORKER` set. Left: the merge
(the owner's), then the owner's checks on real accounts (TESTING: L6, L10, L11, F3, F8, F9, H2, H5–H7, W3, B1–B8).
