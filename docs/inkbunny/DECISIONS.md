# Decisions

Append-only. The owner's earlier decisions (Cloudflare Worker, no email to Inkbunny, username + password,
the heart favorites on Inkbunny) are in PLAN.md §7.

## 2026-11-29 — Phase 1 answers (owner)

- **First sign-in: the last 7 days are New** (PLAN §7.5 confirmed). Why: 1,911 unread can't all be New.
- **Worker on `workers.dev` for now.** Owner prefers their own subdomain later; tracked as Q5. Why now:
  works today without moving DNS. Rejected for now: a custom domain (needs DNS on Cloudflare first).
- **Inkbunny sign-in gets its own row in Settings.** Rejected: nesting it under e621 in Account.
- **Allowed origins: production, localhost 3630/3640, this project's Vercel previews, and private LAN
  addresses on port 3640.** Why the LAN range rather than one IP: the Mac's address (192.168.1.21 today)
  can change. Cost: any page served from a private address on 3640 counts as ours, which is acceptable for
  a personal app; Origin checks are hygiene, not security (PLAN §3).

## 2026-11-29 — Phase 1 (first goal run)

- **Budget headroom is now 9.3 KB, not 0.5.** main's #61 (Sonner off the first load) took first load
  from 200.0 to 190.7 KB. PLAN §6's "make room first" still applies as a rule (measure, keep Inkbunny lazy),
  but S1 likely needs no trimming. Re-measure at the start of S1.
- **`/web/login` follows on-host redirects itself.** e6-sync's website sign-in follows redirects with a
  cookie jar; the Worker uses `redirect: "manual"` (PLAN §3), so it walks up to 3 hops whose `Location`
  stays on `https://inkbunny.net/`, merging `Set-Cookie` into its own in-memory jar, and refuses any
  other host. Rejected: `redirect: "follow"` (would lose the cookies of intermediate hops and could leave
  the host).
- **Worker logging is off in config** (`observability.enabled: false`), since Cloudflare turns logs on
  by default for new Workers. "Nothing logged" (PLAN §3) depends on it.
- **Worker tests run in plain Node vitest** with a stubbed `env` and an injected upstream `fetch`, not
  Cloudflare's vitest plugin: the handler uses only `Request`/`Response`/`fetch`, and this keeps
  `worker/` small. Live behaviour is covered by Gate 0's checks.
- **Branch**: the build runs on `claude/pensive-williams-51e2d7`, which holds the analysis commits
  (50eab61, c2fad4e) plus origin/main; the analysis branch is left as it was.
- No new owner questions from Phase 1's reading: PLAN, the code and Q1–Q4 settle everything so far.
- **PLAN P5 rewritten to the current `Post` shape.** e621's posts API moved to grouped `files` / `stats`
  on 2026-11-18 (`src/lib/e621/types.ts`), after the analysis named the old flat fields (`file`,
  `fav_count`, `is_favorited`, `score`). The adapter fills `files.original/sample/preview/meta` and
  `stats.*`; the screen file fills both `original` and `sample` (the player defaults to "original"), the
  full file lives in `ib.full` for zoom and Save only (P12). No proof changes: the same Inkbunny fields map to the same app meanings.

## 2026-11-29 — Gate 0 review round 1

- **The website session is sealed by the Worker** (AES-GCM, secret `JAR_KEY`, nothing stored). Why:
  Inkbunny's session cookie is HttpOnly on its own site and opens the whole account; kept raw in the
  app's storage, any XSS would lift it for direct use. Sealed, it only hearts, only through the Worker.
  The owner's decision 3 (one sign-in, both sessions, kept like e621's key) is unchanged in substance.
  Rejected: keeping the raw cookie (the review's material finding); a server-side session store
  (decision 1: the Worker stores nothing). Cost: one more owner step, `wrangler secret put JAR_KEY`;
  rotating the key signs everyone out of hearts only.
- **Sign-in limits**: per client (IPv4, or IPv6 /64) 10/min, per member username 10/min, all members
  60/min; guests per client only. Hearts 30/min per client, everything 600/min per client.
- **Not lowered: the all-routes limit**, and no limit on 403/404/preflight (REVIEWS round 1 #18).

## 2026-11-29 — Gate 0 review gate closed by the owner (Q7)

- **The Worker's review closes after round 4** with round 4's two material findings fixed and tested
  (REVIEWS round 4). Owner's words: "Yes to both" (close the review, and deploy). The same message is
  the yes for exactly one `wrangler deploy` (GOAL §4: one yes covers one deploy).

## 2026-11-29 — Q8: the API and website routes try a Vercel Function (owner)

- **Owner's words: "Try a Vercel Function"** (QUESTIONS Q8, option 1). Inkbunny ends any session used
  through the Cloudflare Worker (TESTING, second deploy), so the API and website routes can't stay there.
- **First a test, before any port**: a throwaway GET route, `/dev/ib-probe`, that takes no input and
  answers only on a preview deploy (behind Vercel's sign-in) and in development. One guest sign-in,
  three searches 1.5 s apart, one website page, sign-out; statuses, error codes and timings only.
  If Inkbunny ends those sessions too, stop and ask again.
- **Pictures stay on the Worker** for now: they need no session, and they worked there.
- Cost if it holds: decision 1 ("a Cloudflare Worker") gives way for the API and website routes; PLAN §3
  and the review gates move with the code. Rejected: anything to hide that requests come from Cloudflare.

## 2026-11-30 — Inkbunny views wear Inkbunny's colours (owner)

- Owner: "if we have an Inkbunny-specific mode I'd like it to be styled like our existing components but
  themed like Inkbunny." So: screens showing only Inkbunny swap the colour tokens for Inkbunny's (Tango
  greys, its nav green as the one accent); components, sizes and motion stay. Mixed (Both) screens stay
  e621-themed. UX §14, ENGINEERING §8b. Replaces UX v1's "no new visual language", which GOAL Phase 3
  asked for; the owner's word wins. Rejected: per-post colour in mixed feeds (noisy; the quiet footnote
  stays).
- Gate 0 facts carried into the drafts: API and website routes on Vercel, Worker for pictures only;
  `unread_datetime` is the inbox time (P7); picture hosts are regional mirrors.


## 2026-11-30 — Phase 3 screens OK (owner)

On the screens page (https://claude.ai/artifact/64bFp3AxWvnmU6dEcHRLb9), the owner answered "ok 1, 2"
and, on 3: "Don't need notice for 3 though, users will already be familiar with inkbunny".

- **1. The whole screen follows the theme, tab bar included** (the logo keeps its gold; a chip tap
  recolours at once). OK.
- **2. e621 can't be switched off.** OK.
- **3. No "(public)" notice on the first Inkbunny heart.** A heart behaves as e621's: no toast on
  success. Why: Inkbunny users already know their favorites are public. Rejected: the first-heart-of-a-
  visit "Favorited on Inkbunny (public) · Undo" toast (UX round 1 #14). UX v7 §9, ENGINEERING §6 (the
  `ib-public-noted` key gone), §7.

## 2026-11-30 — S1 budget re-measured

- **No trimming before S1.** A production build with `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test` loads
  190.7 KB cold on `/following` (10 files), the same as without it: the Worker origin only adds to the CSP
  header. 9.3 KB of room against S1's < 2 KB of first-load parts. Re-measure after the first-load parts land.

## 2026-11-30 — S1 split (GOAL §4: one context per review)

- **S1a: the id brand and the pure first-load parts.** `ids.ts` (opaque `PostId`: to the compiler it
  isn't a number, so `> 0`, `Math.abs`, arithmetic and `=== 5` don't compile; at run time it's the
  plain number), `Post.id: PostId` across the e621 code with no behaviour change (each spot that
  reads the number is marked `// P6: e621-only today`), `sources.ts` (UX §16). Why opaque rather
  than `number & brand`: a branded number still allows `> 0` and `Math.abs`, which P6 says must not
  compile.
- **`chipSites(feed, mode)` takes the feed** (ENGINEERING §2 wrote `chipSites(mode)`): Following and
  Favorites differ in rows 2, 3 and 5. `feedSite(feed, mode, saved)` holds §16's default and its one
  fallback rule.
- **S1b onwards**: `ibFlags` and the prefs fields, `theme.ts` with the `/ib-*` routes, then the lazy
  chunk and the screens.

## 2026-11-30 — S1b choices

- **`/ib-post/<sub>/<page>`: the URL's page is 1-based** (page 1 prints as `/ib-post/<sub>`), the
  route's and the key's 0-based (`submission_file_order`). Why: a shared link's "page 3" is the third
  page, as on Inkbunny. `play=`/`view=` carry `ib<sub>.<0-based page>`: internal, never shown.
- **The `/ib-*` routes parse only in a build with the Worker set** (`parseRoute`'s third argument,
  `IB_WORKER !== null` by default); otherwise they're not found, and their page files answer 404.
- **Until S1c's screens land, an `/ib-*` screen shows "Page not found"**, and the Viewer doesn't ask
  e621 for an Inkbunny param (it reads as missing). Unreachable from the UI until then.
- **`ibFlags` holds `user` (string or null), not `signedIn`**: "Signed in as x" needs the name, and
  `user !== null` is the flag. The Sources switch and chips live in prefs under `ib` (storage keys as
  ENGINEERING §6). A fresh profile writes nothing (tested).
- **`Read` stays e621-only** until the Inkbunny reader (S1c): making it a union now would ripple into
  the Viewer's reader for no gain.
- **The import rule** (ENGINEERING §3) is in eslint.config.mjs: `@/lib/ib` and `@/lib/ib/*` (but
  `ids`, `worker`), `@/state/ib*` (but `ibFlags`) and `@/server/ib/*` only from the chunk's own files,
  `lazy.ts`, the server routes and tests.

## 2026-11-30 — S1c: the theme, before the screens

- **S1 splits again**: S1c is the theme only (tokens, the two site blocks, the Shell's `data-site` and
  `theme-color`); S1d the lazy chunk, client, lane, adapter and queue; S1e the guest screens. Why: the
  theme touches every screen's CSS and is proven by a pixel diff on its own.
- **One new token, `--color-well-down`** (`#071631` on e621: a pressed or held tag). UX §14 has no row
  for it; Inkbunny's is `#1d2122`, the same step down from its well. The goo ink tab's literal navy
  became `--color-well` (ENGINEERING §8b lists it).
- **Derived tokens are declared again on `[data-site]`** (`--shadow-sunk-art`): Tailwind emits
  `@theme inline` tokens on `:root` too, where `var()` resolves once, so `@theme inline` alone wouldn't
  follow the site in plain CSS.
- **e621 renders the same**: 26 screenshots (13 screens × 375 and 1280, the e2e mock, a fixed clock)
  before and after: the 13 at 1280 are identical; at 375 the only difference is 1/255 in one channel
  inside the bottom scrim's gradient (`color-mix` rounding), invisible.
- **The Shell never renders on the server** (`ClientShell`, `ssr: false`), so S1b round 2 #4 (`ibFlags`
  off on the server) can't cause a hydration mismatch: closed.
- **The e2e dev server runs with the fake Worker and `IB_OFF=1`** (playwright.config.ts), as ENGINEERING
  §9 planned; e2e/ib-theme.spec.ts fails first if a reused server has another origin.
- **The e621 sign-in sheet carries `data-site="e6"`** (a `site` prop on `Sheet`), so it keeps e621's
  colours over an Inkbunny screen. Its e2e waits for S1e: no Inkbunny screen has a way to open it yet.
- **S1's first-load parts are 2.1 KB** (190.7 → 192.8), past §3's < 2 KB target by 0.1 KB; the budget
  (200) holds with 7.2 KB to spare. S1d/S1e add only the chunk's door to the first load; re-measured each.
- **S1c round 1**: the app mark takes a `themed` prop (FeedView's feed-end and caught-up marks read
  `raised-hi`, `raised`, `lip-gold`, `gold`); the logo copies (sidebar, Settings, Artists) keep the literals.
  The tab bar's blade gets its own token, `--color-blade` (e621 `#e9f2fa`, Inkbunny Tango's `#eeeeec`),
  rather than `--color-link`, which would have changed e621's pixels. TagInput's suggestions read the tag
  tokens. `THEME_COLOR` moved to `theme.ts` and is tested against both grounds and `layout.tsx`.
- **Left for S1e** (they need Inkbunny screens or feeds to exist): the Bends fallback mark of an Inkbunny
  artist with no avatar (UX §14: "takes the screen's accent and link colours"; `BENDS_COLORS` are e621's),
  and the e2e of a player and viewer keeping the feed's theme, a Both feed staying e621, a chip tap
  recolouring in the same render, and a sheet over an Inkbunny screen.
- **A deep link's status bar is e621's for one frame**: `layout.tsx`'s static `themeColor` shows until the
  Shell's layout effect, the same frame the client-only Shell first paints. Accepted: nothing of the page
  is visible before it.
- **S1c round 2**: `data-site` goes on `<html>` as well as `.shell` (the computer layout's window is
  Ground and sits outside the Shell); a site flip swaps the tab bar's colours with no cross-fade
  (`data-site-was`, set by `runTransition`); `--color-tag-artist` per site (Inkbunny's is fg).

## 2026-11-30 — S1d: the core (client, adapter, queue, feeds) behind one door

- **An Inkbunny post is told by its id (`siteOf`), not a `site` field** (P5 named one): the id brand
  already carries it everywhere, and two sources of truth could disagree. What only Inkbunny posts have
  rides in `Post.ib` (sub, page, pages, the full file, raw times, title, avatar, description).
- **The description stays out of `Post.description`** (e621's DText renderer would read Inkbunny's BBCode
  as markup); it is `ib.description`, shown as plain text in S1e. Feeds ask for none (`show_description=no`).
- **A video's `sample` is a still** (the huge thumbnail), as e621's: cards use `sample.jpg` as the poster.
- **An unknown `rating_id` reads as Adult**, the safest: the feed's ratings then drop it if Adult is off.
- **Favorites by name** look the user id up with `api_username_autosuggest` (exact, case-blind); no match is
  an empty feed. `api_search` favorites take an id only.
- **The lane drops what's queued at a sign-in or sign-out at once** (they'd be refused at send anyway).
- **e621-only blacklist metatags** (`id`, `score`, `filesize`, `status`, `user`/`uploader`/`username`,
  `userid`, `pool`) never match an Inkbunny post (O6.6): `id:` would have thrown in `e6Number`.
- **The second budget case** (Inkbunny on and signed in, `IbFollowing` loaded) waits for S2, which brings
  `IbFollowing`; S1d's door adds 0.3 KB to the first load (192.8 → 193.1).
- **The e2e host check** (nothing leaves for a host the mocks don't own, P1) lands with the first Inkbunny
  screen in S1e; S1d has no screen that calls Inkbunny.
- **S1d round 1**: `IbQueue` counts a page as read only once its posts are in hand (a failed or cancelled
  details call asks for it again); after an expired search, pages all shown already cost a search each and
  no details call, up to 50 past the five-page bound; one odd submission is dropped alone; a screen only
  ever sees the lane's own words.
- **The artist tag is lower-cased** (`tags.artist`), as e621's are, so the blacklist and tag targets match
  it the same way; `uploader_name` keeps Inkbunny's spelling for display.
- **A page key is the page's place in `submission_file_order` order**, not the raw value (it holds if
  Inkbunny's numbers have gaps).
- **The cap counts submissions as they're buffered**: a feed rebuilt under a new key (another rating) counts
  its posts again. Accepted: 600 is a guard against runaway reading, not an exact count.
- **A queue from an older account epoch fetches nothing**; its terminal "account changed" state (ENGINEERING
  §4) lands with S2's sign-in, the first thing that bumps the epoch.
- **A negated e621-only term never hits an Inkbunny post either** (S1d round 2, #5): `fox -score:>5` hides
  every Inkbunny fox, as the rule's other words say. "Never matches" is the one rule, both ways.
- **The lane's timeout needs no `AbortSignal.any`** (Safari before 17.4): one controller joins the caller's
  signal and a 20 s timer, and covers the body. The e621 lane has the same gap (`client.ts:102-107`):
  a follow-up outside this goal.

- **The lane's timeout is 65 s, longer than the route's own give-up** (S1d round 3, #1): three tries of up to
  10 s for headers and 10 s for the first chunk. A slow Inkbunny reaches the screen as the route's "busy"
  (with its 30 s pause); the lane's own timeout, past that, says "unreachable" and pauses every feed too.
- **`fav:me` and `fav:<name>` read the post's own site's heart** (S1d round 3, #3): on an Inkbunny post,
  `is_favorited` is the Inkbunny account's heart. Kept: "hide what I've hearted" means the same on both
  sites. Rejected: adding `fav` to the e621-only list, which would make `fav:me` never hide Inkbunny posts.
- **A submission the details call leaves out, or that doesn't adapt, counts as seen** (S1d round 3, #4), as
  the ratings' drops do: an expired search doesn't ask for it again.

## 2026-11-30 — S1e split in three; S1e: an Inkbunny post in every module

- **S1e is split** (GOAL §4: past what one context reviews well): **S1e** an Inkbunny post works in every
  module (the P6 call sites that open, share, name, hide, heart or show a post); **S1f** the guest screens
  (artist page with Gallery · Scraps · Favorites, favorites by name, Popular, search with autocomplete,
  the state panels by cause, the cap's end card, tag holds by site, `loadFeedHead`, the e2e host check);
  **S1g** the player and comics (pages, `/ib-comic`, `read=`), the post page and fetch by site, Zoom and
  Save through the Worker, the kill switch, then S1's UX and design rounds and the manual checks.
- **`src/nav/postLinks.ts` is the one place a post's links are decided** (`postScreen`, `isPostScreen`,
  `artistScreen`, `resultsScreen`, `sitePostUrl`, `siteArtistUrl`, `postShareUrl`, `postLabel`): no
  screen decides the site itself. First load (it's small, and every card uses it).
- **`idSeed(id)`** (ids.ts) is a post's stable positive number for what only needs a seed (Ken Burns,
  Prints): e621's id unchanged, an Inkbunny key's size. Never passed to a site.
- **Scroll restore's "newest first" is read per site**: within one site a newer post has the larger
  `idSeed`; a mixed list is never read as ordered (O6.9).
- **The heart on an Inkbunny post says "Sign in to Inkbunny to favorite" and changes nothing** until S2
  brings the sign-in (UX §9); no celebration plays for it.
- **`ib:<name>` is a blacklist metatag** matched only against an Inkbunny post's artist (case-blind), so
  "Blacklist this artist" on an Inkbunny post can't hide an e621 artist of that name; the toast says
  "<name> (Inkbunny)".
- **An Inkbunny artist's avatar** is an `<img>` in the mark's place (`Avatar photo=`), falling back to the
  Bends mark when it fails; avatars don't count toward the picture-trouble probe (cards and slides do).
- **An Inkbunny keyword in Post info searches Inkbunny** with spaces (`resultsScreen("ib", …)`); the
  Results screen for it is S1f's. The card's tag hold stays e621's until S1f gives it per-site targets.

## 2026-11-30 — S1f: the guest screens

- **The screens ride in the core's chunk**: `src/screens/ib/*`, re-exported by `src/lib/ib/index.ts`;
  `lazy.ts` gets `IbArtistScreen`, `IbResultsScreen`, `IbSearchPane` over `ibCore()`. A chunk of their own
  would cost the first load its name; the ESLint rule's `ignores` gains `src/screens/ib/**`.
- **Chips and segment live in the URL, in e621's spelling where there is one**: `s=scraps|favs` (the
  gallery writes nothing), `m=` the media letters (`i g v`, left out when all), `o=pop`. A stray value is the
  default, so a hand-edited link still opens. Media defaults to all, not `prefs.search.media`.
- **Favorites have no order chip**: UX §4 orders them by when they were favorited. The favs feed now sends
  `orderby=fav_datetime` (PLAN P-list had it; S1d left it out), so that is true.
- **A feed key is canonical**: an unset order and "Newest", `scraps: false` and no `scraps`, and padded
  text are one key, so the same posts never sit in the registry twice.
- **The count line follows the segment** ("24 submissions", "2 scraps", "2 favorites"): the total is
  Inkbunny's `results_count_all` of the feed's first search, before our ratings, media and blacklist; the line
  is just "Inkbunny" until it is known. `IbQueue.total` is `null` until then.
- **The avatar is the artist's own, from their own posts** (Gallery or Scraps); a Favorites feed holds other
  people's. What a visit has learned of a name (spelling, icon) is kept per name, so the Favorites segment
  keeps the avatar; a deep link straight to Favorites shows the Bends mark. No compact bar on this page and
  no Share button (⋯ has Copy link): neither was in the brief.
- **"No such artist" is one `username_autosuggest` exact-match check, asked once per name per visit and
  only when a feed came back empty** (the gallery, as the brief says, and also Scraps and Favorites, which
  can be empty for an artist who exists). A quiet artist then says "Nothing here yet" in the segment's words.
- **The guest-blocked artist state (UX §3) waits for S2**: it needs Sign in. Until then those posts are
  counted in the feed's "need you signed in" note, as everywhere.
- **State panels by cause live in `StatePanels` (`SitePanel`, `ibStateWords`)**; `FeedView` only decides
  "this queue has a `cause` and a `site`" and passes it on, so e621's panels, text and test ids are
  untouched (a test renders both). A busy row or panel counts 30 s (`IB_BACKOFF_MS` moved to the first-load
  `worker.ts`, re-exported by `client.ts`, so `FeedView` needn't import the lane). `signed-out` reads as
  "Something went wrong" until S2 brings its own words.
- **Try now is the queue's**: `SlideQueue.retryNow?()`; `IbQueue` lifts Inkbunny's back-off and retries;
  `FeedView` calls it when there is one, else e621's `skipBackOff` as before.
- **The cap ends a feed with its own words, not "That's everything"**, as a row under the posts shown, or a
  panel when none came; no button either way.
- **A held tag passes its category** (`onAction(tag, action, category)`, an optional third argument), so
  an Inkbunny screen can tell the artist's chip (`ib:<name>`, "<name> (Inkbunny)") from a keyword without
  guessing from the feed's posts. e621's handlers ignore it.
- **Inkbunny results share their own address** (`/search?site=ib&text=…`, chips included, no sign-in), and
  `decodeResults` reads such params as nothing (no tags, no link's settings), so a hand-written `v=1` can't
  apply a playback to an Inkbunny page.
- **Search's site switch**: shown only while Inkbunny is on; a saved Inkbunny shows e621 when it is off
  (as the theme already does). The pane replaces the whole body: field, footnote, Recent, Popular.
- **Autocomplete**: the keyword call first, then (for one word that can be a name) the artist call; each
  at `user` priority through the lane, so two calls are a second apart, and a change of text aborts both.
  Enter takes the row you moved to, else searches what you typed (e621's field picks the first row). "Favorites
  of <name>" follows the artist rows, for the first artist only. Avatars in rows are used only when the icon is a
  metapix URL the Worker serves.
- **Recent on Inkbunny** is `prefs.ib.history` (key `ib-history`): validated, capped at 20 like e621's.
  Saved searches on Inkbunny are not built (UX §5 says per site; no star on Inkbunny's Results yet).
- **Popular is a list of cards under the Search pane's field when it is empty**, "Popular this week" with the
  span as a dropdown chip (default Week; held in the pane, not the URL). The empty state says "Nothing popular
  today yet" and offers the next wider span.
- **For You's guard is `PostFilter.only: "e6"`**, set by `RecommendedQueue` and `IdListQueue`, which now skip
  a post of another site before it reaches `e6Number`; a source scan keeps `ForYou.tsx`, `Tune.tsx` and
  `lib/recommend/*` from naming any Inkbunny module but `ids`.
- **`loadFeedHead` is left as it is**: no Inkbunny feed saves a first page in S1f (that is Following's inbox,
  S2), so there is nothing for it to keep. O6.5 stays open for S2.
- **The e2e host check is `watchHosts(page)`** (`e2e/ib-mock.ts`): it records every host a page reaches and the
  artist-page and Search flows assert that none is `inkbunny.net`, `*.metapix.net` or any host the mocks
  don't own. The cap's e2e is the real 600 (about 20 s of lane time), since the cap is a constant.

## 2026-11-30 — S1f review round 1

- **Popular's span is in the address**: `/search?span=day|month`, Week left off. `Screen`'s `search` kind takes
  optional `params` (kept only for a valid span, in a build with Inkbunny), so a reload and a shared link keep it.
  A span change replaces the entry, so the Search pane mounts again (its field is empty then).
- **The missing-artist rule**: the check runs only when the Gallery segment came back empty with nothing counted
  against it (ratings, blacklist, sign-in, friends-only), never for a name this visit has seen posts for, never
  after the cap. The answer is "yes" (exact name), "no" (the autosuggest has nothing at all) or "unsure" (other
  names, not this one: the list can be cut short). Only "no" says "No Inkbunny artist called ‘x’". There is no
  cheaper exact check: a search by `username` returns an empty list for a missing user and a quiet one alike.
- **`stats.rated` is its own count** (not `stats.hidden`): hidden means "need you signed in", and a rating isn't
  that. Friends-only and hidden submissions are `IbQueue.unavailable`; only guest-blocked ones are `hidden`.
- **The busy countdown counts to the lane's own end of pause** (`ibPausedUntil` through `SlideQueue.resumeAt`),
  and the retry timer fires then, not 30 s after the screen showed.

## 2026-11-30 — S3 bridge library layer

- **S3 is split**: the library layer (`hashes.ts`, `bridge.ts`, `twins.ts`, `artistBridge.ts`, `bigStorage.getChecked`, `ib.md5`, `ib.e6Id`) was built in parallel with S1f in its own worktree, merged at 6375ac1 and 30ad658; the UI wiring (the "Also on e621" row, the e621 heart, the blacklist, For You, the confirm prompt) comes later, and S4 wires the twin drop.
- **`large`/`small` hashes are off by default** (`withLargeSmall`): whether they ever add a match on real e621 is not measured, and each adds requests.
- **Page-0 hashes only for a multi-page submission**: a 51-page comic would swamp a 100-post page; `e621Copies` reads every page's hashes against the shown set, which costs nothing.
- **The stricter rating wins** on a bridged post: a post must not look milder than either site rates it.
- **`ib.e6Id` on the post and on each matched page**: the bridged post keeps Inkbunny's `id` (so e621-only metatags such as `id:` still don't match it), and the e621 heart needs the e621 id.
- **An ambiguous artist is cached as candidates** (`{hit: null, candidates}`, a week) and always needs confirmation: it isn't re-asked, and a guess is never believed. A row with no live link never matches (fail closed).
- **The artist search is anonymous and in the bg lane**: `getArtistsByUrl` with no key, `lane: "bg"`, so a bridge lookup never queues ahead of what the user is looking at.
- **The cache index is under a Web Lock, with a fallback in the tab**: two tabs share one index; if the lock can't be had in 5 s the write runs in this tab (accepted: a race can orphan an entry past the 500 cap).
- **Disk calls have timeouts** (`DISK_WAIT_MS` 2 s): a blocked IndexedDB counts as a miss or a failed write rather than leaving a lookup in flight. `bigStorage.open` itself still has none (STATE follow-up).

## 2026-11-30 — S1h: the post page, fetch by site, cold links, Zoom and Save

- **One ask per submission, kept for the visit** (`src/lib/ib/post.ts`, in the core chunk): `loadIbPost(sub, page)` makes one
  `api_submissions` call with `show_description=yes` (feeds ask for none) in the user's lane, keeps the answer (every page
  came with it), and shares an ask that is out. The page and the viewer ask the same function, so a viewer opened from the
  page asks nothing. An answer is forgotten when the account epoch changes (a sign-in or sign-out), and a failed ask isn't
  kept. A page the submission doesn't have is its first.
- **"Not there" is an empty list, or a hidden submission**: an `api_submissions` answer without the id is "This post isn't on
  Inkbunny" (the same as a never-existing one); `hidden` reads the same, since Inkbunny keeps it from everyone. A
  guest-blocked or friends-only submission is a post whose `ib.blocked` says why, so its page shows the well. Not
  verified live: what Inkbunny answers for an id that never existed (an empty list, as the queue already assumes, or an
  error code, which would read "Something went wrong" with Try again). Owner check when S2 brings the real Inkbunny.
- **The post page is one page for both sites**, in the existing post page's chunk: `PostFrame` (tools, loading, missing,
  error, body) with `PostScreen` (e621, asked of e621) and `IbPostScreen` (asked of the Inkbunny core by dynamic import).
  The shell's `ibPost` case uses the existing lazy `PostScreen` slot (`PostOrComic`'s new `ib` prop), so no new lazy slot
  costs the first load a name. Inkbunny's page has no comic row and no "More from <artist>" (that is e621's search; an
  Inkbunny version would need its own search call and wasn't in the brief): the artist chip opens the artist's page.
- **The description is plain text**: `plainDescription` drops BBCode tags (`[b]`, `[url=…]`, `[name]`…) and keeps what they
  wrapped; nothing becomes a link or markup, and the e621 DText renderer isn't used. Keywords are one group, "Keywords",
  in `--color-tag-general`, which the Inkbunny theme already makes the muted colour. The file line shows the full file's
  size (`ib.full`), without a byte count (Inkbunny's API gave none).
- **The held tag on an Inkbunny post's page** goes to `onIbTag` (S1f's rules: artist chip opens their page, a keyword
  searches Inkbunny, Blacklist adds `ib:<name>`), loaded from the core, which the page already has.
- **The can't-be-shown wells** are `IbGate`: guest-blocked "Sign in to Inkbunny to see this post" with the lock (the compact
  Sign in stays `TODO(S2)`), friends-only "Only the artist's friends can see this", and any other missing picture "This
  post can't be shown here". Each has "Open on Inkbunny" as a link.
- **Cold links**: `/ib-post`, `/ib-comic` and `/ib-artist` already open with Inkbunny off (their screens load the core);
  S1h adds the §13 row, `ShowInkbunny` (`src/screens/ShowInkbunny.tsx`, for S1g's reader too): shown only where the screen
  opened with Inkbunny off, it loads the core, turns Inkbunny on in place and toasts "Inkbunny turned on · Undo"; if the
  core won't load, the switch slides back and the footnote is §1's. The logic is `turnInkbunnyOn` (tested with a loader that
  rejects). Back from a cold link already went to Following (`parentOf`); an e2e now says so.
- **The kill switch is the app honouring the Worker's `IB_OFF`** (GOAL S1, PLAN, ENGINEERING §7): the app reads `off` as
  "Inkbunny is turned off for now" with no retry, which S1f built (O12.3) and S1h's post page and viewer follow (no Try again
  for `off`). UX §13's "Show Inkbunny in the app" is a different thing, a switch for a cold link; there is no further
  in-app kill switch.
- **A build without Inkbunny** (`NEXT_PUBLIC_IB_WORKER` unset) now parses the three `/ib-*` links (they were "Not found"
  and a 404) and the shell shows `IbUnavailableScreen`: "Inkbunny isn't available on this site yet", Open on Inkbunny; no
  Inkbunny code loads. The page files return a page instead of calling `notFound()`. `play=`, `view=` and search results
  stay e621's in such a build (S1b's rule). ib-routes.test.ts's "a build without Inkbunny" test changed to say it.
- **Zoom and Save read `fullUrl(post)`** (`src/player/save.ts`): `ib.full.url` for Inkbunny, `files.original.url` for e621.
  The slide, the preloader and the post page read `files.original` (the screen file). Save fetches an Inkbunny file only
  from `${IB_WORKER}/img/…` and only a picture (a video, a URL off the Worker and a missing file give nothing, so the
  toast offers Open); it is named `<artist>_inkbunny_<sub>_<page>.<ext>` (page 1-based, as the share link). A full file
  that fails gets e621's toast, and Open opens the full file's Worker URL.
- **The viewer asks Inkbunny for a post that isn't in its feed** (a reload of `?view=ib<sub>.<page>`), through the same
  `loadIbPost`; one missing there reads "This post isn't on Inkbunny" (e621's "No post #n on e621" unchanged). A
  guest-blocked one hands over to its page, as an e621 post that is hidden does. The page stepping is S1g's.
- **For S1g**: `/ib-comic/<sub>` of a single-page submission should show or replace to `{ kind: "ibPost", sub, page: 0 }`
  (`<PostScreen ib={{ sub, page: 0 }} />` in `PushedScreen`); `loadIbPost` gives the submission with `ib.pages`, so the
  reader needn't ask again; `ShowInkbunny` is exported for the reader's cold link.

## 2026-11-30 — S1h review round 1

- **`plainDescription` strips only Inkbunny's BBCode names** (b i u s url color size left center right quote q name icon
  iconname thumb sup sub img), with an optional `=value` that has no space; `[img]…[/img]` goes whole, its address too.
  Any other `[bracketed words]` (`[WIP]`, `[Part 1 of 3]`) are the artist's own text and stay. Not on the list because Inkbunny's
  own docs aren't in the repo: any tag it has that isn't named stays visible as text, which is the safe side.
- **A failed Inkbunny ask is told apart from a missing post** in the viewer and on the page: the cause's words (`IbError.message`),
  Open on Inkbunny on the page's well (UX §0.5), Try again unless the cause is `off` (UX §12). e621's blocks are unchanged.
- **`post.ts` keys an ask to its epoch**: a caller in a new epoch never joins an older ask; an ask the account's change cancelled
  is made once more (inside `loadIbPost`, so the page and the viewer both get it). `kept` holds 200 submissions at most and drops
  other epochs' entries when it next writes. A reply that can't be adapted rejects ("Something went wrong") rather than being
  kept as missing.
- **With Inkbunny off, a held keyword or artist on a cold post page turns Inkbunny on first** (`ensureInkbunnyOn`, the same toast;
  a load that fails shows the row's footnote and does nothing else).
- **`/ib-post/<sub>/<n>` is canonical**: a page past the last is replaced by the submission's first at its own address.
- **The "Show Inkbunny in the app" row stays after Undo** (it shows for a screen that opened with Inkbunny off, and its switch is
  the way back). **UX §1's 200 ms busy dot is deferred**: it needs a CSS state on the switch; the switch is on, disabled, while the
  chunk loads.
- **`/ib-*` page files return 200 on purpose in a build without the Worker**: the shell then shows "Inkbunny isn't available on this
  site yet" (UX §13), so a shared link says why instead of a 404. They are no longer `notFound()`.
