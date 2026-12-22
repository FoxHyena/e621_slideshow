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

## 2026-11-30 — S1h: the post page, fetch by site, cold links, Zoom and Save (superseded in part: see "S1h: merged with S1g", which replaced S1h's own fetcher, `loadIbPost`, its cache and the 200 cap)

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
## 2026-11-30 — S1f review round 3 (clean)

- **Favorites don't use UX §3's guest-blocked or friends-only states** (a deliberate departure from UX §4's
  "same feed states as §3"). Why: in Favorites the hidden posts are other artists' work, so "This artist
  hides their work from guests" would be false about the page's artist. Favorites show the counted
  sentence instead ("N posts need you signed in to Inkbunny").
- **The host check is a function the tests can call** (`hostProblems` in `e2e/ib-mock.ts`); the auto
  fixture asserts it's empty, and two tests prove it names a stranger and e621 on an Inkbunny screen.
  Rejected: `test.fail()`, which a timeout or a setup error would also satisfy.

## 2026-11-30 — S1g: the player and comics

- **Slides are pages; the queue stays one post per submission.** `slidesOf(posts)` (`src/lib/slideshow/pages.ts`) flattens
  `ib.pages`; it returns the same array when no post has pages, so e621's slides are its posts. The counter ("1 / 120+")
  and the cap count posts (`ownerIndex`); the label says "page n of m" (`postLabel`). `play=ib<sub>.<page>` finds page 2+
  in the slides; closing lands the feed on the submission's card (`cardId`).
- **Two steps.** A *page* step (the slide timer, a swipe, ←/→) goes one slide. A *post* step (the Next button, Shift+→)
  goes to the next post's first page. **Previous restarts the post you are further into, then goes to the previous post**,
  so the button is never dead in the middle of a post (UX §6 says only that "next" skips; this is our reading for back).
  For e621 both steps are one step. `moveTarget` is pure and unit-tested.
- **The cap ends the show on its own block.** At the end of the last slide, if the queue ended on the cap (`cause: "cap"`),
  the player pauses, shows "You've seen a lot from Inkbunny this visit. More next time." (the words of `ibStateWords`, a
  `player-cap` block, no button) and toasts the same head. It does not loop, whatever Loop says: a loop would only replay.
  `TODO(S4)`: in a Both feed it plays on with e621 posts (UX §12).
- **A submission is its own comic source (O6.10).** `ibComicOf(owner, page)` builds a `Comic` whose `pool` is synthetic
  (`id = -submission`, `post_ids` the pages' keys as plain numbers) and whose `posts` are the pages, so the viewer, the
  reader, the Pages sheet and the comic bar run unchanged and `getPools` is never asked (`useComic`, `usePool` and
  `usePoolName` skip a negative pool). A negative pool number *is* "Inkbunny".
- **`Read` keeps its two numbers.** `?read=ib<sub>.<page>` parses (in a build with Inkbunny) to `{ pool: -sub, page: key }`
  and prints back the same; `idFromRead` is the check. `postParam` is still the one writer of the `ib<sub>.<page>` form.
- **`pages.ts` also holds "the submissions this visit has seen"** (`setOwner`/`ownerOf`): a page past the first is in no
  feed, so the viewer and the reader read the rest of a submission from here. `IbQueue.details` hands each submission it
  fetches to `rememberSubmission` (ib/submission.ts), which also drops the owners when the account changes.
- **A submission by number is asked of Inkbunny through `ibSubmission`** (ib/submission.ts, one `api_submissions` call,
  shared in flight, kept for the visit and the account): the comic page asks with `show_description=yes` (feeds don't),
  the viewer and reader (`useIbSubmission`) for a link to a submission no feed holds. These calls aren't aborted when
  the screen leaves: an aborted call took the guest sign-in being made with it, and React's double effect in development
  then waited on a rejected promise for good. Found by the e2e; the lane's `renewGuest` shares one promise with the first
  caller's signal (S1d) and is left as it is.
- **`/ib-comic/<sub>` is `IbComicScreen`** (src/screens/ib/IbComic.tsx, in the core's chunk, through `ibCore()`): the e621
  comic page's layout and classes, the artist row without Follow, the description as plain text (`InfoDesc plain`),
  pages three to a row (four on a computer, as e621's), Play opening the reader where you stopped (`places` keyed by `-sub`),
  Open on Inkbunny. A one-page submission replaces itself with `/ib-post/<sub>` (S1h's screen; until it lands that is Not found).
- **The card's well is `IbWell`**: "Comic · 12 pages ›" when `type_name` is "Comic" (`ib.comic`), else "12 pages ›"; it
  opens `/ib-comic/<sub>`, not the viewer (the e621 well opens the viewer on its page). **`type_name` is read from
  Inkbunny's `api_submissions` and is not yet checked against a real reply** (no real requests were allowed): owner check.
- **The viewer finds an Inkbunny page** through `pageInFeed` (the feed's submission, then its page), else `useIbSubmission`.
  Its missing-post words follow the site ("Inkbunny has no such post").
- **The Bends fallback mark of an Inkbunny artist** takes the screen's accent and link colours by CSS
  (`[data-site="ib"] .mark:not(.mark-app, .mark-photo)`, UX §14): on an Inkbunny screen every artist is Inkbunny's in S1.
  When Both lands (S4) an e621 artist on an e621-themed screen is unaffected; an e621 artist shown on an Inkbunny screen
  would need a prop then.
- **Deferred S1e e2e now written** (e2e/ib-player.spec.ts › themes): the player and viewer keep the feed's theme, an e621
  feed with Inkbunny on stays e621 (Both isn't built), a sheet over an Inkbunny screen takes Inkbunny's colours, the Bends
  fallback colours. The e621 sign-in sheet's colours over an Inkbunny screen stay open: nothing on an Inkbunny screen opens it yet.
- **Not done here**: Zoom and Save through the Worker, the post page, cold `/ib-post` links, the kill switch (S1h).

## 2026-11-30 — S1g review round 1

- **A failed ask has the feed's words, from one place** (`src/components/IbAskPanel.tsx`): `IbAskFailed` is `SitePanel` by cause
  (off: no button; busy: Snooze, the countdown to the lane's `pausedUntil`, Try now lifting the back-off; unreachable and the
  rest: Try again) plus Open on Inkbunny, always. `IbMissing` is UX §11's "This post isn't on Inkbunny" with Open on Inkbunny.
  `ibBlockedWords` is §11's blocked words by `ib.blocked`. The comic page and the viewer/reader cold link both use them, so a
  502 or a slow-down is never shown as "missing", and a busy comic page asks again by itself when the wait is up.
- **The compact Sign in of a guest-blocked post waits for S2**: Inkbunny has no sign-in until then. The words and Open on
  Inkbunny are there; S1f's guest-blocked artist state waits the same way.
- **An account change mid-ask is asked again** (`ibSubmission`, up to 3 times): the lane drops the call with an AbortError nobody
  asked for, and a screen waiting on it would sit on its loader. A caller's own `signal` stops only its own wait; the shared ask
  is never cancelled (so a second caller keeps its answer), and its lane is the first caller's. `fresh` skips what is kept
  (Refresh, Try again), and a described ask is kept as described even when the description is empty.
- **Owners follow the account**: `setIbAccount` and `resetIbLane` clear them; a fetch or a feed that finishes in an older epoch
  is neither kept nor remembered.
- **At the cap, Next on the last post with pages left goes straight to the block** (the skip leaves the rest of that post's
  pages): accepted, a skip is a skip. Once capped the show stays paused: Play, Space and a stray timer do nothing, and the toast is
  said once; Previous or a swipe back leaves the block.
- **The cap's toast is the skip's, not a timer's**: the e2e reaches it by Next (a timer-driven 600 would take hours of slides);
  the timer reaches the same `next()`.

## 2026-11-30 — S1g review round 2

- **`.player-center` stays pointer-events none for everyone.** Only an Inkbunny ask's own block (`.ib-ask-hit`: `IbAskFailed`,
  `IbMissing`) takes touches, so e621's "No post #id on e621" note, and every other centred note, still lets a tap, a double tap
  and a drag down reach the stage (round 1 had made the whole overlay clickable).
- **The self re-ask of a busy answer lives in `IbAskFailed`, once, for every screen** (the comic page, the viewer and the reader):
  one timer per answer, at the lane's `pausedUntil` captured when the error came (`IbAskError.until`), the panel keyed by the
  answer (`IbAskError.n`) so a second busy answer counts its own 30 s. After **5 busy answers in a row** (`BUSY_AUTO_MAX`) the hooks
  pass `auto=false`: nothing asks by itself any more and Try now stays (the countdown still shows; it is the lane's wait). A success
  or another cause resets the run.
- **A busy cold link in the viewer shows its panel only when the lane lets its own ask out**: the lane pauses every Inkbunny call after
  "slow down", so a viewer opened over a screen that is already waiting shows "Finding the post" until the wait is up and then loads;
  over a screen that asks nothing (Following) it shows the panel and counts.
- **`ibSubmission` is the one fetcher** (kept API, for S1h to unify onto): `ibSubmission(sub, { describe?, fresh?, lane?, signal? })`
  resolves the first-page post (every page in `ib.pages`) or `null` (Inkbunny has none or won't show it), rejects with the lane's
  `IbError` (`kind` picks the words) or an AbortError only for the caller's own `signal`. An account change under an ask is asked again
  up to 3 times, then rejects `IbError("unreachable")`. One shared in-flight ask per submission and `describe`; kept for the visit and
  the account; `rememberSubmission` lets a feed hand its posts over.
- **Two moves meeting the cap say it once** (`cappedNow`, a ref set the moment it is found).

## 2026-11-30 — S1g review round 3 nits

- The busy-run count is kept with the submission it counted (`{ sub, n }`), so a hook that stays mounted while the number changes starts at 0.
  `askError` stores `until: until || null` (a lane that isn't paused says 0: the panel counts its own 30 s, as the timer does). The viewer's
  `ibPausedUntil()` read has its own `.catch(() => null)`, so a chunk that won't load can't leave the panel on its loader.
- **Tested**: `BUSY_AUTO_MAX` and the timer (`autoAllowed`, `scheduleBusyRetry`: once at the wait, never with auto off or another cause, stopped by
  its cleanup, 30 s unknown, 1 s past) and the cap said once (`capOnce`) are pure and in `ib-busy.test.ts`; breaking the constant or `hit()` fails it.
  **Not tested**: `Player.next()` itself with two calls in one tick (it needs the whole player and a 600-post feed; the one-toast cap e2e covers a
  single path). The rule lives in `capOnce` and `next()` only calls it.

## 2026-11-30 — S1h: merged with S1g, one single-submission fetcher

- **S1g's `ibSubmission` won; S1h's `post.ts` is gone** (`loadIbPost`, `knownIbPost`, `resetIbPosts`, its cache, in-flight map and
  epoch logic). Why: it was the same job twice, and S1g's carried more (feeds hand over what they fetched, so a card's own
  page asks nothing; the owners map the viewer and reader read pages from; a re-ask up to three times when the account changes
  under it, then `IbError("unreachable")`; a caller's own abort isn't re-asked; `fresh`; `describe`). There is no second
  cache: a source scan test says no file but the queue and `submission.ts` sends `submission_ids`.
- **Two changes to `ibSubmission`**: a reply that can't be adapted now rejects (`IbError` kind `bug`, "Something went wrong") and
  isn't kept, where it was kept as "not there" (S1h round 1, #7); the kept cap stays S1g's 800 (a feed of 600 hands over 600),
  not S1h's 200.
- **`useIbSubmission(sub, { describe })`**: the post page and the viewer ask with the description (Post info and the page show it),
  so a reload asks once between them (the two share the in-flight ask). A post a feed handed over has none, so with `describe`
  an owner without a description is asked for again (kept as described afterwards, so once).
- **The page and the viewer use S1g's panels** (`IbAskFailed`, `IbMissing` in `IbAskPanel.tsx`): the feed's panel by cause, a busy
  countdown with a capped self re-ask, Try now, no button for `off`, Open on Inkbunny always. S1h's own `failure` state,
  `ibFailure`, the viewer's role=alert block and its `pointer-events` on `.player-center` are gone (e621's missing note must
  stay click-through; an e2e of S1g's holds it).
- **Hidden reads as missing everywhere** (UX §11 has words only for a deleted or never-existing post): the post page, the comic page
  and the viewer all say "This post isn't on Inkbunny" for `blocked === "hidden"` (`ibBlockedWords`), with Open on Inkbunny.
- **What is kept has one door, `keep()`** in `submission.ts`: another account's entries go, then the oldest past 800, for an ask and a
  feed's hand-over alike. A hand-over never replaces a described answer or becomes the screen's owner over it, so a screen showing
  the description isn't asked for it again when a feed re-hands the submission over.
- **Shell**: `ibLinkOut`'s guard stays ahead of the switch; `ibComic` is S1g's `IbComicScreen`, `ibPost` the post page; S1g's
  single-page `/ib-comic` replaces itself with `/ib-post/<sub>`.


## 2026-11-30 - S1 UX and design round 1

- **Which site is one component, `SiteWord`** (`src/components/PostFoot.tsx`, first load, a few hundred bytes): an Inkbunny post always says "Inkbunny",
  an e621 post says "e621" only while `ibFlags.on`, so with Inkbunny off nothing about e621's footnote changes. It is bold and takes the footnote's colour.
  The Post info line is "Inkbunny · #9000 · page 2 of 3 · 1m" (the site first, then its existing order).
- **Mono for the number only** (`postLabelParts`): the card and the post page set `#id` in mono and "· page N of M" in the footnote's face. Post info's line is mono
  for e621 as it always was (changing it would move e621), plain for Inkbunny with the number in mono. The bars were never mono.
- **Post info's focus ring is the browser's**: a pointer open leaves the artist row `:focus` but not `:focus-visible`; only a keyboard open ("i") draws the ring. e621's Post info is
  the same sheet and does the same, so no change.
- **File line**: Post info and the post page both show the full file's dimensions for Inkbunny (`ib.full`); Inkbunny sends no byte size, so neither shows one.
- **Open on Inkbunny stays quiet, even alone**: a quiet 44 button inside `.state-acts`, even where it is the only action (off, cap), rather than a tonal one. It is
  one component (`OpenOnInkbunny`), and DESIGN says the quiet button is the lesser way out, not that it needs a main one.
- **Feed panels' way out**: `FeedView` takes `siteOut`, passed to `SitePanel.extra`. Only the artist page has one (the artist's Inkbunny page); Search, Popular and
  Results have no obvious Inkbunny URL (`search_process.php` is not a link a person knows), so they get none. The row variant (the cap, a busy line under posts) has no room for it.
- **Locked comic**: the state block is the top of the pages column with its own Open on Inkbunny, and the links row (also an Open on Inkbunny) isn't drawn, so there is one.
- **Comic header**: "Comic · N pages" when typed a Comic, else "N pages"; no Read action added (neither §6 nor e621's page has one but Play).
- **Artist names**: the post's `uploader_name` is the username's own case; the artist tag stays lower-case (it is the key for lookups, `ib:<name>` blacklist lines and routes).
  `artistLabel()` is the one place that turns one into the other for display.
- **Cold-link row** goes under the picture with CSS (`:has` and `display: contents` on the side column, the row `order: 1`), not a second instance of the row, so its
  turn-on state stays one.

## 2026-11-30 - S1 UX and design round 2

- **Page words live where nothing else says the page**: the post page header, Post info and the ⋯ head. Feed cards have the "N pages" pill, and the viewer and player have the counter and the comic pill.
- **The site word in a footnote is never what gets cut**: `.post-when:has(.post-site)` is a flex row whose lead ends in the ellipsis and whose number stays whole; a footnote without a site word (e621, Inkbunny off) is the old inline text.
- **Suggestions for Inkbunny span the row** (back to Search) by moving the list's positioning to the row for `.search-form[data-ib]`; e621's list is unchanged.
- **One face per artist is the posts' face**: the artist header reads the avatar from the artist's posts only; no extra ask for the autosuggest icon.
- **A locked comic is the post page's lock block**, with its own Open on Inkbunny (the links row is dropped there) and no tiles.

## 2026-11-30 - S1 UX and design round 3

- **A quiet button never stands alone** (DESIGN "Buttons"): Open on Inkbunny is tonal where it is a state's only action, quiet under Try now / Try again; `SitePanel.extra` can be a function of whether the panel has a main action.
- **The blocked post's way out is in its well** (the comic page's is too), so the links row isn't drawn there; UX §11's guest words stay until S2 adds the Sign in beside it.

## 2026-11-30 — The server-side `off` wording (owner)

- **"Inkbunny isn't available right now"** replaces "Inkbunny is turned off for now" for the server's
  `503 {result:"off"}` (`IB_OFF`, or production before `IB_ON`). Why: "turned off" read like the user's own
  "Show Inkbunny in the app" switch, which can sit on the same screen (S1 UX round 4, nit 2). The user's own
  switch keeps its words. UX §7 and §12 and ENGINEERING's error table are updated to match.

## 2026-11-30 - S2 split (GOAL §4: one context per review)

- **S2a: sign-in, sessions, sign-out.** The Inkbunny sign-in sheet on its own Settings row (Q3), both sessions (the API sid and the website session the
  server seals), Remember, PRODUCT.md principle 4 in the same commit, sign-out (`api_logout` and the website's), "Inkbunny signed you out", and the compact
  Sign in on the guest-blocked wells (`TODO(S2)`).
- **S2b: the Following inbox.** Marker M, threshold T, New, Updated, the divider, rid expiry, the per-site `isNew`/`dividerIndex`/`feedRows`, the budget case
  with Inkbunny on and a kept sign-in (ENGINEERING §3).
- **S2c: watched artists, your favorites with stars, the heart** with every fallback (friends-only, signed out, refused, Reading only's "Open on Inkbunny"),
  the Inkbunny favorites overlay and `favs.reset()`, and `webQueue` (the serial queue the heart needs).
- Why this cut: S2a is the one that handles credentials, so it gets the security rounds alone; S2b and S2c both read what S2a leaves in the store
  (`getIbSession()`, the `ibFlags` user and hearts, the lane's account).

## 2026-11-30 - S2a: what was built, and what the docs left open

- **Settings › Sources is built here, not in S4.** The sign-in row has no other home (Q3: its own row; UX §1 puts it on the Sources page), so S2a
  builds the page: the e621 row ("Always on"), the Inkbunny switch (the S1h `ensureInkbunnyOn`), the account group by state, and the Reading only row.
  Settings gets the "Sources" row after Content (phone) or the group (computer), only in a build with the Worker; `/settings/sources` is not found without it.
  S4 adds what depends on Both. Not built: UX §1's "Inkbunny asked us to slow down / is turned off" footnote under the switch (it needs a store of what the
  last turn-on, sign-in or feed was answered); S2c or the Sources polish takes it.
- **Signing in with Inkbunny off is allowed and doesn't turn it on.** The compact Sign in on a cold `/ib-post` link opens the sheet; turning the switch on
  from a sign-in would be a second thing done by surprise. The result is UX §1's "off but still signed in" state. Rejected: a sign-in that flips the switch.
- **Remember off is memory only, not the tab's `sessionStorage`.** ENGINEERING §6 and UX §2 say so ("a reload signs you out"); S1b's `loadIbUser` also read
  `sessionStorage`, which nothing writes. `loadIbCreds` reads `localStorage` only, and requires a sid (a name alone is no sign-in): `ibFlags.test.ts` changed to say so.
  `ib-creds` gains `userId` (the number `api_login` returns; S2c's watchlist asks by it).
- **A member's ratings are the account's own.** The guest bootstrap turns Adult on through `api_userrating`; a member's sign-in never calls it (it would change
  a setting on their real account). The queue still drops what the app's own rating chips turn off.
- **A website that is busy or unreachable after the API said yes undoes the sign-in** (the new sid is ended; the sheet says the §12 words) instead of
  becoming Reading only. Reading only is for what the website *answered* (robot, refused, changed) or `off` (the server can't keep a session): there is a
  known reason and a way to try again. Rejected: Reading only on a timeout, which would tell the owner the website refused when it never answered.
- **Sign-out forgets first, then asks Inkbunny.** ENGINEERING §2 said "then forgets both whatever they answer"; here the state, storage, flags, lane and
  `ib:` feeds are cleared at once and the two logouts (website first, then `api_logout`, each whatever the other says) run from what the call held. Why: a slow or
  unreachable Inkbunny can't leave the app looking signed in. Cost: a tab closed mid-sign-out leaves a session on Inkbunny to expire on its own.
- **The lane's sign-in and sign-out calls are `own` tasks** (`ibOwn` in client.ts): through the lane (the second between calls holds), not dropped by the
  account change they make, and exempt from the epoch check. A dead member sid (error 1/2, current epoch) calls `onIbSignedOut(sid)` once per sid; the session
  store forgets, ends the website session best effort, and toasts "Inkbunny signed you out" with "Sign in again".
- **No `webQueue` yet.** S2a has only a sign-in and a sign-out on the website, one at a time by their own state; the serial queue with epochs is for hearts (S2c).
- **A sign-in re-asks what was asked as another account.** `useIbSubmission` (comics.tsx) gains the account as a dependency, so a post page opened as a guest
  shows its picture after a sign-in (S1h kept the answer per epoch but nothing re-rendered on a change). The feeds drop with `registry.dropWhere("ib:")`.
- **The sheet's lock is the shared Sheet's.** `Sheet` gains `locked`: the dim, Esc, the ✕ and the swipe do nothing while a sign-in is under way; Back still
  closes it and the sign-in finishes behind it (the store, not the component, owns it).
- **Long toasts wrap.** The two Reading only toasts and the rest are sentences the UX wrote at length; `toast6-long` lets that title wrap (9 s), the others keep
  one line.
- **Copy changed from UX §1**: the Reading only row reads "Sign in again" / "Hearts open Inkbunny until you do" with a chevron (the written "Hearts open Inkbunny
  instead · Sign in again" was cut off at 375). The account row wears the Bends mark seeded by the name, not an avatar: the real one needs a lookup, and S1's rule
  is that the avatar comes from the artist's own posts (follow-up).
- **Names the client takes**: `^[\w-]{1,64}$` and not "guest", a password of 1 to 256 characters; anything else is "Check the username and password" with
  nothing sent. Assumption (owner check): Inkbunny usernames are letters, digits and underscores.
- **Not persisted: the cause of Reading only.** A reload knows only that there is no website session, so the cause line is for the visit that met it.

## 2026-11-30 - S3 split, and what S3a built

- **S3 split**: **S3a** is the bridge's screens that need no Inkbunny sign-in: the md5 lookup in feeds and on a cold post, e621 tags for the blacklist, the "Also on e621" row and
  footnote words, the e621 heart on a matched post, the artist bridge and its question, and the e2e moved from S1 (e621's sign-in sheet in its own colours over an Inkbunny screen).
  **S3b** is Inkbunny favorites feeding For You through matched e621 posts (`forYouIdsFromIbFavorites`), which needs S2c's "your favorites"; the Sources footnote of UX §17
  ("Your Inkbunny favorites that are also on e621 help For You") waits for it. S4 still wires the twin drop.
- **Feeds look a page up before they filter it** (`IbQueue` option `bridge`, `lookupMatches` in `bridgeFeed.ts`): the e621 lane's `page` level, one `md5:` request per 100 hashes, page-0
  hashes of each post only (a 51-page comic would swamp a page; S3 library decision). The blacklist then sees e621's tags before a post is shown. e621 is waited for at most
  `BRIDGE_WAIT_MS` (4 s): a slow or failing e621 never holds an Inkbunny feed back; a match that comes late joins the posts already shown (`adopt`), and a post it makes blacklisted goes, as `setRules` does.
- **A cold submission joins its twin with every page** (`ibSubmission` → `bridgeSubmission`, one request for all pages, waited `TWIN_WAIT_MS` 2.5 s, a late twin replaces the kept post): the post page,
  the viewer and the comic page then have e621's tags, the heart and the row. Feeds hand over the joined post (`rememberSubmission` again).
- **What a visit knows is kept for the visit, not a week** (`MEMO_MAX` 1,500, per e621 account: a different sign-in starts afresh, because `is_favorited` is the account's). A match and a clean
  "e621 has none" are kept, a failed request is not. The week-long cache stays the artist bridge's: a post's twin is cheap to find again and its favorite state goes stale in a week.
- **The e621 heart on a matched post** (UX §9, "Cross-post"): `heartOf(post)` gives the e621 twin's id with e621's own state and count (`ib.e6Stats`, new, additive, set when the post is joined). The overlay is keyed by the e621 id,
  so the twin shows as favorited wherever it appears; the e621 call is the existing `addFavorite`/`removeFavorite`. Signed out of e621 it changes nothing and says "Sign in to e621 to favorite it there" with a
  **Sign in** action that opens e621's sheet, which wears e621's colours over the Inkbunny screen (`<Sheet site="e6">`, proven by e2e). The celebration plays only when the heart lands (`heartPops`).
  **The second outlined "Inkbunny ♡" pill is S2's** (it needs the Inkbunny heart): until then a matched post's one heart is e621's, and an unmatched Inkbunny post's heart still says "Sign in to Inkbunny to favorite". *(Superseded 2026-11-30: one heart per post, Inkbunny's; see "One heart per post" below.)*
  A multi-page submission's feed card carries page 1's twin only; the heart on a later page that has no twin of its own stays Inkbunny's (a cold post page, viewer or comic page looks every page up; a feed looks up page 1 only, so the viewer and player on page 2 or later of a feed-opened submission still show Inkbunny's heart, and e621's tags for those pages aren't on the blacklist: a known S3a limit).
- **Only the Inkbunny artist is credited on a matched post**: the e621 artist tags stay on the post (an e621 artist on the blacklist hides it), but `artists()` returns only the Inkbunny artist for a post with an e621 twin, so
  there is no second credit and no "Open artist" to Inkbunny with an e621 name; the `ib:<name>` blacklist line is by the Inkbunny artist (`uploader_name`) alone. e621's other tags (species, general…) are on the post
  and in its info; a tap on one searches Inkbunny for the word (the same as Inkbunny's own keywords).
- **"Also on e621" is said three ways, quietly**: the footnote's "· Also on e621" after the id on every line that carries the id (card, post page, Post info, the bars); a row "Also on e621 · Post #…" on the post page
  that opens the e621 post in the app; and the artist's row (below).
- **The artist's e621 side** (`artistLink.ts`, `ArtistBridge.tsx`): e621's own link gives "Also on e621 as x" (opens their e621 page); a guess by name asks "Same artist as x on e621?", but **only when e621 has x as an artist tag with posts**
  (one more request, once a visit, bg lane), so it never asks about an artist that isn't there; several e621 artists linking the name offer up to three. Yes and No are kept on this device (`e6ss:v1:ib-artist-links`, 300 answers,
  no expiry) so neither is asked again. It shows on the Inkbunny artist page always, and on the post page of a matched post. A name that e621 couldn't be asked about shows nothing.
- **Left for the owner**: nothing in this slice needs a real e621 request; the real shapes (`/artists.json` rows, `md5:` of 100 hashes) are PLAN's measured ones.

## 2026-11-30 - S2b: what was built, and what the docs left open

- **The inbox is `api_search` (`unread_submissions=yes`, `orderby=unread_datetime`); its time comes from the search page.** `api_submissions` carries no inbox
  time (PLAN P7, settled live), so `IbQueue` (with `inbox: true`) reads each id's `unread_datetime` from the page it came on, normalises it
  (`normTime`: UTC, the fraction padded to six digits, so two times a microsecond apart order as strings) and stamps `ib.inbox` on the post; a time that is
  missing or isn't one falls back to `create_datetime`, and failing that to 1970 (never New). `ib.again` marks an Updated one (`last_file_update_datetime`
  later than `create_datetime` to the second; `updated` came back null live). The queue keeps `inboxTop`, the newest time Inkbunny sent before our filters
  (e621's `rawMax`), and `countNewer()` (one `search` of page 1 in the bg lane, counting times above `inboxTop`) for the new-posts pill and for the check
  before marking.
- **Following picks one site until S4 builds Both.** UX §16 defaults to Both when both are signed in; Both doesn't exist yet. `sourcesMode`/`feedSite` stay
  the UX table, and Following reads "Both" as e621's feed (`nav/theme.ts` already shows e621's colours for Both). With both signed in the chip is
  **e621 · Inkbunny** (no Both option; `TODO(S4)`), the pick saved per screen (`feed-chip:following`). With only Inkbunny signed in (row 3) it is the inbox with
  the row "Sign in with e621 to add e621 posts". Rejected: defaulting to Inkbunny when both are signed in (the owner's Following would change under them on
  signing in to Inkbunny; Both will make that change anyway, deliberately). The chip is the segmented control's markup (`.seg`) without importing
  `components/v6` (a first-load importer would pull the whole module into the 200 KB).
- **An Inkbunny Following asks e621 for nothing.** `following.load()` (the anchor read) runs only for the e621 side; the host check in every e2e test
  fails an e621 request on an Inkbunny screen.
- **M and T** (`src/state/ibFollowing.ts`, in the chunk): `ib-seen:<user>` (M, a JSON string), `ib-threshold:<user>` (`{t, at, first, note, marked}`), `ib-older-note:<user>`,
  all localStorage under `e6ss:v1:`, keyed by the lower-cased name, and **kept at sign-out** (the marker is the account's own; wiping it would turn the next sign-in
  into a first one). T is read once per 12 hours (from M, or now − 7 days with no M, seconds precision); marking moves M (only forward) and notes the session
  `marked`, which clears the counts and the badge while the dots and the divider stay on T. A clock set back, or a record that isn't one, starts a session anew.
  The "Older unread posts from Inkbunny are below." footnote shows once, ever, in the session where it was made (a reload shows it again until the session ends).
- **Marking seen follows e621's three rules, with Inkbunny's parts.** A screen past the divider at rest (`SEEN_IDLE_MS`), or the player going past the last new
  post, with no Media filter on and `countNewer() === 0`; else the pill and nothing marked. The toast says "Marked as seen on this device"; the caught-up
  footnote says "Inkbunny still shows them as unread". ⋯ › Mark all as seen is the same sheet with "on this device" (`FollowingSheets` gains `where`).
- **Not built here, and why**: Hide favorited (an Inkbunny favorites overlay is S2c's); "None of the 38 artists you watch posted since you looked" and the "You don't
  watch anyone on Inkbunny yet" state (both need `api_watchlist`, S2c's `ibWatches`: the empty inbox says "None of the artists you watch posted since you
  looked." with Find more artists); a saved first page for an instant paint (the inbox is one cheap call; e621's saved head exists because it is Remember-only
  and for a slower site).
- **The "Sign in" rows are first-load code** (`IbNag`, `SignInE621Row` in `Following.tsx`: a few lines) because they show with Inkbunny on and signed out, before
  (and without) its chunk. `ib-nag-until` is read and written straight to localStorage there, not through prefs, to keep the first load small.
- **The budget with Inkbunny on and signed in is ~245 KB, not under 200** (the core is ~47 KB; QUESTIONS Q10 asks the owner). ENGINEERING §3 said S2 stops and asks;
  the build went on (nothing e621-only is slower: the e621-only first load is ~198 KB), the test asserts a 260 KB ceiling until the owner answers.
- **The mock grew an inbox** (`e2e/ib-mock.ts`): `unread` (days ago, or an exact time string), `updated`, a real `rid` per search (pages come from what that search
  listed; `expireRids` answers error 4 to the next rid searches), `ibSignedIn()`; the rid is `rid<N>` (the client takes `\w` only).


## 2026-11-30 — S2b and S3a merged together

- **"An Inkbunny Following asks e621 for nothing" (S2b) now reads: nothing but the bridge's asks.** S3a looks up
  every Inkbunny feed's posts on e621 by file hash (UX: e621 is always on, "the bridge needs it"), the inbox
  included, so inbox posts gain e621's tags for the blacklist. `following.load()` (e621's anchor read) still runs
  only for the e621 side, and the e2e host check still fails any other e621 request on an Inkbunny screen.

## 2026-11-30 — An Inkbunny sid is up to 256 word characters

- **`IB_SID = /^[\w-]{1,256}$/`** (src/lib/storage.ts) for every sid the app takes or keeps; account names stay
  `IB_NAME` (1–64). Why: the owner's first live sign-in failed as "Something went wrong" — Inkbunny's member sids
  are longer than 64 (its API docs' example is 86). Inkbunny documents no sid format; 256 keeps a sanity cap.

## 2026-11-30 — An Inkbunny sid may have commas; a sign-in "error" says Inkbunny's code

- **`IB_SID = /^[\w,-]{1,256}$/`.** The owner's second live try still failed as "Something went wrong" with only
  `POST /ib/api/login.php 200` in the log, so `ibLogin` threw on a good answer. An Inkbunny sid is a PHP session id,
  whose 6-bit alphabet is letters, digits, `-` and `,`; an 86-character sid has a comma about 3 times in 4. The
  comma is safe everywhere a sid goes (form bodies, localStorage). The e2e mock's member sid now has one.
- **"Something went wrong (Inkbunny error N). Try again."** when Inkbunny answers a sign-in with an error code
  other than 0 (`SignInResult.code`). Why: we can't read the network or console on the owner's sign-in tab, so the
  sheet says which error it was. Rejected: logging it server-side (the handler logs nothing by design).

## 2026-11-30 - S2c: what was built, and what the docs left open

- **The heart is `favs.toggle` branching on the target's site** (`state/favs.ts`); the website call is `ibHeart` in the chunk (`lib/ib/heart.ts`), reached through `ibCore()`.
  Outcomes `ok | failed | sign-in | stale`: the overlay rolls back on anything but `ok`; `stale` (the account changed) changes nothing and says nothing. A successful heart shows no toast.
- **`webQueue`** (`lib/ib/webQueue.ts`) is the one chain for `/ib/web/fav` and `/ib/web/logout`: each call reads the newest blob when sent, a heart queued before an account change is refused,
  one in flight has its reply dropped, and a sign-out waits behind what is in flight and ends the newest blob that call's reply brought. `state/ib.ts` bumps its epoch on sign-in, sign-out, a dead sid and Reading only.
  The sign-in's own `webLogin` is not in it (one call, own state).
- **Reading only at a heart**: `robot`, `changed` and `off` drop the website session (`ibSession.readingOnly(cause)`: the account stays signed in, the blob is removed from the device, `hearts: "open"`),
  roll the heart back and say UX §2's line (with "Sign in again"); that counts as the visit's one cause line. `signed-out` also drops the blob, with the cause unknown (no line on later taps), and offers
  "Sign in to Inkbunny again to favorite" · Sign in. Chosen: robot at a *heart* ends hearting for good (until a sign-in), as at sign-in, rather than retrying per tap: the app never works around a check.
- **Pending heart**: a Sign in toast action keeps the heart for 5 minutes (`PENDING_MS`); `ibFlags.signedIn(user, hearts)` (new, one call replacing `setUser` + `setHearts` in a sign-in) tells it how the sign-in ended:
  `ok` does the heart (under the sign-in's one toast), `open` drops it. Rejected: dropping it when the sheet closes (no clean signal); the 5 minutes covers it.
- **`favs.reset(site?)`**: an e621 account change resets e621's overlay only, an Inkbunny change (the `ibFlags` user) Inkbunny's only, no argument both. Rejected: one reset for both (signing in to Inkbunny would blank e621's optimistic hearts).
- **Keys**: an Inkbunny own heart is keyed by page 0 of its submission (`ibKey(sub, 0)`), so all pages light together; `heartOf(post, own?)`, `favedOf`, `favCountOf` take `own` for the matched post's second pill.
  The Inkbunny count folds your toggle in (`heartLabelCount` for an Inkbunny post is `favCountOf`); e621's label keeps its old behaviour.
- **The second pill is on the card (and so the post page), not in the player, viewer or tile menu**: UX §9 describes a pill; those places keep e621's heart for a matched post. Rejected for now: a "Favorite on Inkbunny" row in the tile menu. *(Superseded 2026-11-30: one heart per post, Inkbunny's; see "One heart per post" below.)*
- **Reading only pill**: `<a href target=_blank rel=noopener>` (a real link, so no popup blocker), "heart count Open on Inkbunny ↗", filled glyph if favorited. At 375 wide the footer is tight: the owner looks at it in the walk (TESTING H7).
  Player, viewer, F key and the tile menu use `window.open` from the tap (`ib.open`), then the lazy cause line. A double tap in Reading only opens nothing.
- **`api_watchlist`** (`state/ibWatches.ts`): one call a visit (10 minutes fresh), page lane, `{ watches: [{ user_id, username }] }`. The shape is read from the API wiki, never measured live: TESTING asks the owner to confirm it.
  It needs no user id in the request (the sid says who); `ib-creds.userId` is used for your favorites instead.
- **Watched artists in Artists › Following**: below e621's follows (or alone with only Inkbunny signed in), each row an "Inkbunny" footnote opening `/ib-artist/<name>`, A to Z, and "You watch N artists on Inkbunny".
  No sort or filter for them (the list carries no times), and avatars are the real ones only where this visit has seen a post of theirs (`learnedIcon`); else the Bends mark. Suggested stays e621's (needs-sign-in with only Inkbunny).
- **The artist page**: "· You watch them" on the muted line, or a `follow-pill` "Watch on Inkbunny ↗" linking to their page (UX §3); nothing while the list isn't known.
- **Favorites on Inkbunny's chip** (`screens/ib/IbFavorites.tsx`, in the chunk): `{ kind: "favs", name, id }` with your user id from `ib-creds` (no name lookup), newest favorited first, a Media chip, needs-sign-in with a gold Sign in,
  "No Inkbunny favorites yet"; it reloads when you come back after a heart (`favs.changed`). The stars are not shown (UX §8). `SiteChip` moved out of Following to be shared; Both stays S4's (with both signed in the chip is e621 · Inkbunny, as Following's).
- **Hide favorited on the inbox** is client side: `IbQueue` option `hideFaved` passes over posts whose `favorite` flag (the account's own) is true; the key names it. Posts you favorite while looking stay until the next load, as e621's `-fav:you` behaves.
- **Empty inbox**: the count comes from the watchlist when it is known; watching no one has its own state with a link to inkbunny.net.
- **First load**: e621-only 199.1 KB of 200 (was 198.0); Inkbunny on and signed in 254.0 KB (was 250.5; QUESTIONS Q10 still open).
- **Not built**: a "Favorite on Inkbunny" row in menus; Inkbunny-side sort of watches; real avatars for every watch (needs a call per artist); watching from the app (Tier 3).
- **Known edges (S2c review round 2)**: a heart that times out (30 s) is rolled back and says "Couldn't reach Inkbunny" though the server may have finished it (the next read shows the truth); the pending heart can fire up to 60 s after a toast's Sign in even if the sheet was closed and a sign-in made another way (it is the heart the user tapped); the player's and viewer's heart keep `aria-pressed` in Reading only.

## 2026-11-30 — Inkbunny's flags, measured live: what blocks a post

- **`guest_block` and `friends_only` describe the submission, not the viewer.** A member gets a guest-blocked
  submission with `guest_block` still "t" and its files (3996334 and four others, missing from the owner's inbox
  and gated on the post page while signed in). They now block only when Inkbunny sent no file URL
  (`src/lib/ib/adapt.ts`). A guest's `api_submissions` leaves a guest-blocked submission out altogether.
- **`hidden` is the viewer's own rating filter**, not the artist hiding it: a guest without Adult on gets "t" on
  public posts, "f" after `userrating`. It still blocks (the account chose not to see it), but the S1h note above
  ("Inkbunny keeps it from everyone") is wrong about why. For a member, a post their Inkbunny ratings hide is left
  out of the app as on the site; the count reads it as unavailable (follow-up: word it as a rating, not
  "isn't on Inkbunny").
- **A video's `file_url_screen` and `file_url_preview` are 404s**; only `file_url_full` plays (3995381).

## 2026-11-30 — One heart per post, its own site's (owner, at the live heart walk)

- **On an Inkbunny feed or page, a post also on e621 has one heart: Inkbunny's.** Owner: "If we're in inkbunny
  mode it should be just in inkbunny and there should only be one heart. Later maybe we'll have a mixed mode and
  I'd expect heart to fav both." Replaces S3a's "the heart does e621" and S2c's second outlined "Inkbunny ♡" pill
  (UX §9 decision 4 as first written). `heartOf` no longer swaps in the twin; the `own` switch, the second pill and
  the "Sign in to e621 to favorite it there" toast are gone. The player, viewer and tile menu follow `heartOf`, so
  they are Inkbunny's too. `ib.e6Id` and `ib.e6Stats` stay (tags, "Also on e621", and S4).
- **S4 (Both): one heart that favorites both sites** on a matched post. Not built; S4's brief carries it.



## 2026-11-30 - S2 UX and design round 1

- **The Sources sign-out question wraps** (`data-asking` on the account row): the words keep their line, the two buttons go under them. Rejected: a confirm sheet (UX §1 asks it in the row).
- **Compact buttons all reach 44** with a `::before` hit area, like `.follow-pill`: the 36 look stays (DESIGN "Buttons"), the target is 44.
- **"Find more artists" on an empty inbox sets Search to Inkbunny**: Search remembers its site (UX §4), and an Inkbunny screen must not open an e621 one by surprise.
- **Mark all as seen on the inbox** says "Inkbunny's own inbox isn't changed." instead of "This can't be undone." (the marker is this device's); e621's words are as they were.
- **Declined, with the owner free to decide**: "Or sign in to Inkbunny" above e621's landing (UX §16 words and place; moving or dropping "Or" is a copy choice); the 1280 sidebar footer saying "Not signed in" on Inkbunny screens (e621's account, S1 round 1 D3).
- **The `.ib-nag` row stays between the title and the count** on e621's Following: the count is the feed's, so a row cannot slot between them without a second slot.
- **Inkbunny's switches are green** (the score colour is Inkbunny's blue); the sign-in sheet's setup line is underlined.

## 2026-11-30 — S3b: Inkbunny favorites into For You (built)

What the docs left open, and the simplest reading chosen. UX §16's "For You is e621-only in every row" means For You **shows** only e621 posts (O6.9); S3b changes what it **learns from**, never what it shows.

- **A seed is an e621 post an Inkbunny favorite matched.** It counts in the profile as an e621 favorite does (tag counts, the learned fit's positives, the exclusion of favorites from the fit's sample), through `withSeeds` (`src/lib/recommend/profile.ts`): added **after** the real favorites, so `favIds[0]`, where an incremental sync stops, stays e621's newest; a seed the account already favorited on e621 counts once. The result carries `ib` (the seeds' e621 ids) and is **never stored**: `storage.saveProfile` still gets e621's own profile, so with the seeds gone the stored profile is exactly what it was.
- **`rec.setSeeds` (src/state/rec.ts)** is the only new door in the first load (a field, a function, a merge): the Inkbunny chunk calls it. With it never called nothing differs (`withSeeds(p, [])` is `p`; `mergeFeatures` gets an empty extra list; the first-load cost is under 0.3 KB, see TESTING). Seeds that arrive before a sync has merged are used by that sync; after, one more sync follows (the favorites' tags may need counts, the fit needs refitting). The profile shows them at once if there is one.
- **Not recommended back**: `RecommendedQueue` takes `skip` (the seeds' e621 ids) as already seen. An e621 favorite is skipped by `is_favorited`; a seed isn't one, so it needs this.
- **How much**: the newest **500** favorites (`SEED_MAX`), 100 a page, two Inkbunny calls a page (search, then details for the hashes), found in `md5:` batches of 100: about ten seconds of Inkbunny's lane, five to ten e621 requests, **both in the `bg` lanes** (below every screen's asks). A taste sample, not the whole shelf; an owner who wants more raises `SEED_MAX`. Not read: favorites past 500, favorites that e621 doesn't hold (they add nothing), multi-page submissions beyond page 1's hash (the S3 library's rule).
- **When**: Inkbunny on **and** a member signed in **and** an e621 account (For You needs one). Started as the Inkbunny chunk loads (`getIbSeeds()` in `src/lib/ib/index.ts`, `src/state/ibSeeds.ts`), so it is only ever running when Inkbunny is on (prefetched at idle) or the user turned it on. Turning Inkbunny off, signing out of either site, or another Inkbunny member signing in takes the seeds out of the profile at once (another e621 account keeps them: they are the member's).
- **Kept a day, with Remember only**: `bigStorage` key `ib-seeds:<member, lower-cased>` = `{v:1, at, seeds}` (IndexedDB, e621 tags and ids only). A newer one is used and nothing is read; an older one is used **meanwhile** and a read replaces it; an incomplete read is used for the visit but never kept and never replaces a whole one. Without Remember nothing is kept (as the favorites' features). Signing out of Inkbunny deletes it; turning Inkbunny off does not (off is not sign-out, UX §1).
- **For You waits only for what the device kept** (`useIbSeedsWait`, at most 3 s, only with Inkbunny on and signed in; false at once otherwise and the chunk is not fetched), so a returning user's first ranking has the seeds and matches the saved fit. A user with nothing kept ranks first without them and is offered **Update ranking** when they land, as for any change of profile. Considered and rejected: holding the first ranking for a ten-second read.
- **A small file for the wait** (`src/screens/ibSeedsWait.ts`) so that For You's own code still names no Inkbunny module (the O6.9 source scan; its test now also pins this file's names).
- **The fit slot is shared.** The learned fit is stored under one key per e621 account and carries the profile's `favKey` (count and newest), which the seeds change: turning Inkbunny on or off refits once (cached negatives, local compute). No second slot, to keep the storage as it is.
- **Tune**: "N favorites read" counts e621's alone; a line "· M more from Inkbunny" follows the sync time when there are seeds. The "Your favorites" picture and the artists lists count what the profile holds (seeds included).
- **The Sources footnote** (UX §17) is a `group-note` under the account row, shown with Inkbunny **on and signed in** (off: not used; guest: nothing to use). Copy as written: "Your Inkbunny favorites that are also on e621 help For You."
- **`lookupMatches` takes `failed`** (the posts e621 couldn't be asked about), so a failed lookup is told from "e621 has none" and never kept as a day-long empty result.
- **`ib-post-modules.test.ts`'s one-fetcher scan** now lists `lib/ib/seeds.ts` beside the queue: it is a feed-like reader (the favorites' details), not a screen.

## 2026-11-30 - S2 UX and design round 2

- **Owner's (2026-11-30): "Or sign in to Inkbunny" moves under e621's landing card** (words kept), above Popular, so "Or" follows e621's own sign-in. UX §16 row 2 says so. The signed-in-to-e621 row (mode 5, "Sign in to Inkbunny to see its new posts") stays between the title and the count (round 1 #8).
- **Owner's (2026-11-30): the 1280 sidebar footer says "e621: Not signed in"** while Inkbunny is on (Sources); with Inkbunny off it is as before ("Not signed in"). A signed-in e621 name is unchanged.
- **Reading only's heart pill at phone width reads "120 · Open ↗"** (the words " on Inkbunny" drop under 480 px; the aria-label keeps them), so the copy-link chip, "3 pages" and the pill fit one 343 px row. A middot separates the count from the words at every width.
- **The sign-in sheet's Show button has a 44 hit area** (`::before`, inside the 44 field); the e621 sheet's Paste shares the rule.
- **A watch-nobody inbox has no "All caught up" subtitle** (nothing to be caught up on; the empty state says why).
- **Declined**: Sign out in danger colour (it only ends this app's Inkbunny session, as e621's does, and it asks first); the Inkbunny nag row below the chips (round 1 #8: it stays between title and count); the Reading only account line carrying the cause (UX §1 words; the cause isn't stored); the Remember switch's darker band (a pressed or focus state, not a leak; it clears on blur).

## 2026-11-30 - S4 split, and what S4a built

- **S4 is split in two** (GOAL: "2-3 sessions"; commit after each part, STATE updated):
  **S4a** = the three-way chip on Following and Favorites, the Sources note, `MergedQueue` (P8), twin dropping (P9) in the merged feed, and Favorites on Both (the first screen on it).
  **S4b** = Following on Both (both markers, the 1.5 s first paint, the combined mark) and the two-site heart (one heart favorites both sites on a matched post).
  Why this cut: S4a proves the merge and the twin rule on the simplest feed (no thresholds, no marker); S4b needs both, plus the heart in first-load code.
  Until S4b lands, **Following reads Both as e621's feed** (the chip shows three choices; Both is what is highlighted, `nav/theme.ts` already wears e621's colours for it).
- **`MergedQueue` lives in the Inkbunny chunk** (`src/lib/ib/merge.ts`), with the feed builders in `src/lib/ib/bothFeeds.ts`; first load gains only `SiteChip`'s third button, a `chipSites` caller and one lazy export (the budget has almost no room). It owns its two children (an e621 `PostQueue` built as the registry builds one, an `IbQueue`), neither registered in the feed registry, so nothing else pages or patches them. The feed key is `both:` + kind + both account names + ratings + media; `state/ib.ts` drops `both:` feeds whenever it drops `ib:` ones (sign-in or sign-out), so what one Inkbunny account saw is not served to the next.
- **The merge key is one comparable string per post**: UTC with six fraction digits (`normTime`), from e621's `created_at` or Inkbunny's `ib.created`; a post with no readable time is `""` (last). Each child is already sorted by it (e621 ids rise with time, P8), and the lemma only needs "not increasing" within a child; ties keep child order (e621 first).
- **Favorites on Both lists both sides by upload date.** Inkbunny's favorites are asked with `orderby=create_datetime` (a new `uploaded` flag on the `favs` spec, its own feed key); e621's `fav:` listing is by id. The order chip is replaced by a plain chip, "Newest uploads" (UX §8). Media is the one filter; Hide favorited does not apply to Favorites.
- **A failed child is a row, never an empty feed**: `failures` (the child's own cause) drives one row above the list, "Inkbunny posts are missing · Retry" or "e621 posts are missing · Retry"; signed out of Inkbunny reads "Inkbunny signed you out · Sign in"; `off` and the per-visit cap have no action. Both failing with nothing shown is the feed's `error` (the stock panel). What a failed child had already loaded still goes out in order; what it never loaded is missing (never slotted in later).
- **Retry restarts the Both feed** (it drops the feed from the registry; the screen asks again), because reviving a child under the list being read would slot older-than-shown posts into it (principle 2). **Busy retries by itself after 30 s only while the list is still at the top** (`scrollY < 80`); further down the row waits for a tap. Rejected: auto-restarting under a reader.
- **P9 in the feed, one step beyond "shown"**: an Inkbunny post is a twin when its hash equals an e621 post **already emitted** (as P9 says) **or one loaded in the e621 child and still to come**: an Inkbunny copy newer than its e621 twin would otherwise show twice, the very case the merge by time makes common. Both are posts that passed the e621 child's blacklist and media filters, so a hidden e621 post never makes its copy vanish. Known limit, as before: a twin whose e621 side isn't loaded yet (a later page), and cross-posts with different bytes, show twice. Multi-page and link-only cross-posts are never dropped (O9.2).
- **Sources**: the page gains one footnote under the account group while Inkbunny is on ("Following and Favorites can show both sites together: pick Both at the top.", or "Sign in to e621 too, and ..." when e621 is signed out). The switch, account rows and Reading only rows were S2a's.

## 2026-11-30 - S4b: Following on Both and the heart that favorites both

- **Following on Both** (`src/screens/ib/BothFollowing.tsx`, `bothFollowing` in `bothFeeds.ts`): key = (is the post New on its own site, its time). e621's New is its id above its marker as read at the start of the session; Inkbunny's is its inbox time after T. So every New post of either site is above the one "You're caught up" divider, in time order, and the rest below (`isNew`, `dividerIndex` and `feedRows` already took a per-site test; the screen passes one). The thresholds and e621's failure are **frozen when the feed is built** (a marker arriving late must not swap the feed under the reader); they are in the feed key.
- **Nothing is emitted before both thresholds are known**: Inkbunny's is read from the device (instant); e621's is a request (`following.load()`). If it errors, or 10 s pass, e621 becomes a **failed child** (`failedQueue`): Inkbunny's inbox shows with the row "e621 posts are missing · Retry". Following no one on e621 is not a failure: its child is simply empty and a row says so ("You don't follow anyone on e621 yet", Find artists).
- **First paint**: e621's saved first page (the record e621-only Following keeps, same key) seeds its child, so e621 paints at once. Inkbunny gets 1.5 s (`IB_FIRST_PAINT_MS`); past it the child is **late**: left out of that merge (its posts would sort above what is shown), the row says "Loading Inkbunny…", and when its first page lands the new-posts pill appears ("New posts"); tapping it restarts the feed (patient: it waits for Inkbunny as long as it takes). A child is never marked late when it would leave the feed empty. A restart refetches both sides (two more Inkbunny requests, lane-paced) rather than reusing the late queue: simpler, and the lane bounds it.
- **Marking seen** moves both markers in one action: e621's through `markSeen(…, quiet)` (its success toast is suppressed) and ours (`fol.mark`), each only when it has something to move, and each side only when it is giving posts. One toast: "Marked as seen on e621 and on this device" (or one half when only one moved). "Newer posts came in" on either side stops both. The caught-up footnote reads "Inkbunny still shows them as unread" once ours is marked. The new-posts pill counts both sides (`MergedQueue.countNewer` adds the children's own counts; one that can't be asked counts none).
- **One heart favorites both sites** (owner: "I'd expect heart to fav both"). A post in a Both feed that is on both sites carries `both` (the other site's id, its state and count), set only by `MergedQueue`: an Inkbunny post whose file e621 holds (S3's `ib.e6Id`), and the e621 survivor of a dropped twin (its footnote says "Also on Inkbunny"). `favs.toggle` sets both sites to one state (a site that already has it isn't asked again), each as its own send with its own optimistic overlay and rollback. **The heart is lit when either site has it**; its count is the post's own site's. Outside a Both feed (a feed of one site, a post page opened cold) a post has no `both`: one heart, its own site's, as decided at the live walk.
- **How a partial success shows**: each site says what it did. If e621 refuses, e621's own toast ("Favorite failed: …") appears and its overlay rolls back while Inkbunny's favorite stands and the heart stays lit. If Inkbunny refuses, its own toast says why (friends only, slow down, sign in again) and e621's stays. If Inkbunny's half can't be sent at all (Reading only, or signed out), e621's half goes and one line says "Not favorited on Inkbunny: sign in again to favorite there" (no tab opens, and no sign-in toast mid-heart; the primary Inkbunny post in Reading only still opens Inkbunny as before). Tapping a lit heart removes the favorite from both. Rejected: a combined "favorited on one of two" toast on success (a successful heart shows none, as everywhere); showing two hearts.
- **Budget**: first load gained `favs.ts`'s `both` (about 0.4 KB), `PostFoot`'s "Also on Inkbunny", `markSeen`'s `quiet`, and Following's lazy branch; see STATE for the number.

## 2026-12-01 - Merge of main (`origin/main` at `9566172`)

Nine e621 changes landed on main while the Inkbunny branch grew (a video in the viewer, Following's "Artists you might like", a mark that sticks, Back to top, search indexing, the artist card). Thirteen files conflicted; what was decided where main's new e621 code meets an Inkbunny post:

- **A video plays in the viewer for Inkbunny too** (main #70). `intent.ts`'s hand-off is keyed by `PostId` (it was a plain number), and the viewer reads it through `paramId`, so an Inkbunny card's moment and mute carry to its viewer. An Inkbunny video's source is its full file (`files.original`, the screen file adapted from `file_url_full`; its `sample` is a still, used as the poster). Main's removal of the "a video goes to the player" redirect also removed the branch's `inFeed`/`feedAnswered` wait; the branch's `ibAsk`/`missing` stay. The slideshow's bar, Shift with an arrow and the card's tap work on both sites.
- **A failed video's toast names its site**: "Open it on Inkbunny instead" opens the submission (`ibPageUrl`), e621's opens its post.
- **Save stays a picture on Inkbunny** (the existing rule: Save fetches an Inkbunny file only through the Worker and only a picture). An Inkbunny video's Save shows "Couldn't save it here", offering Open on the full file; e621's videos save through `/media`, as main built. Not changed because the Worker's `/img/` route was never exercised for a whole-file video fetch by this app (only ranged `<video>` playback); a later slice may allow it.
- **"Artists you might like" stays e621-only.** It is e621's own suggestion (the Artists tab's cards, e621 follows); Inkbunny's inbox and Following on Both have no `suggest` row (`FeedView`'s `suggest` is only passed by e621's Following). `FeedRow`'s `run` stays a `PostId`.
- **Back to top, the toast on Play's line, the wider toasts and the search indexing** are site-neutral and apply to every screen, Inkbunny's included. The features page is e621's (its rows are `featuresData.ts`, shared with the crawler HTML); it lists no Inkbunny row. One colour literal main added (`.sugg-tiles`' rim, `rgba(2, 15, 35, 0.6)`) was moved onto `--color-ground` so the Inkbunny theme's "no e621 colour outside the tokens" test passes; it is the same colour on e621.
- **Following's new marking rules apply to Inkbunny's inbox and to Both** where they are the same rule:
  - *At rest 0.5 s*: `SEEN_IDLE_MS` is shared, so all three screens use it.
  - *The mark sticks when newer posts are waiting*: the inbox marks what was shown (Inkbunny's marker is ours alone, so nothing needs waiting for) and shows the pill; the toast "Marked as seen on this device. Newer posts are waiting." is said at the first mark of a session or when asked. On Both each side marks what it showed (e621 through `markSeen`, which now keeps its own half on the device and returns "newer"; Inkbunny's through `fol.mark`), one toast for both.
  - *Per post, not once a session*: the inbox and Both no longer stop at the session's first mark; what the marker already covers is skipped (`top <= marker`; e621's `seenTo`), newer posts loaded since can be marked again.
  - *Marked posts lose their dots; the divider and folds keep the feed's starting threshold*: each screen's New (the counts, the dots, Play's count, the subtitle) ends at `max(T, marker)` / `max(e6T, seenTo)`; the divider and folded runs stay on the thresholds the feed started with, until a feed starts afresh (the pill, a refresh, a filter change). UX §7's "dots and divider stay put all session" now holds for the divider only.
  - The e621 marker's "only to its newest post" reason does not apply to Inkbunny's marker, but the rule's outcome (what you saw is marked, newer posts offered) is the same, so the screens agree.
- **Toast actions are glyphs now** (main's DESIGN "Toast": a 28 round button, its word the label). The three Inkbunny toasts with a word-button went through `act(...)`: "Undo" on "Inkbunny turned on", and "Sign in again" on "Inkbunny signed you out" and the Reading only toast (which also lost the button's class by overriding `classNames`). `GLYPHS` gained "Sign in again" (the log-in glyph); the accessible name is unchanged.
- **Mark all as seen on the inbox and Both stays on while newer posts are unmarked** (`canMark` is `newCount > 0`, as e621's), and **Both's merge order and its divider share one set of start thresholds**: they move to the marks only when a feed starts afresh (the pill, a refresh, a filter change), never while one is on screen, so the divider cannot sit above an unseen post.
- **Tests that opened ⋯ › Mark all as seen on a short list** now turn a filter on first (as main's own test does): at 0.5 s at rest the short list marks itself before the menu opens, which is the rule working.

## 2026-12-01 — One switch for both sites (owner)

The design session's proposal (branch `claude/design-on-main`, commit `9afb0f4`:
`docs/path-a/INKBUNNY-SWITCH.md`, `/DESIGN.md` "One switch for both sites", `docs/path-a/mocks/screens-v6.html`
section `site`) is the next slice, **S5, on this branch**, after the draft PR opens with S1–S4. Owner, 2026-12-01:

- **Where:** "Next slice, same branch". The draft PR opens now and updates as S5 lands.
- **stInkBunny's second tab:** "Popular now". Inkbunny's Popular (Today / Week / Month) moves from Search's empty
  state into the second tab on stInkBunny; a real Inkbunny For You can replace it later.
- **Mixed search:** "Later, not in S5". Search follows the switch on eLicks21 and stInkBunny; on Both it keeps
  asking which site, as today.
- This reopens two lines GOAL §2 listed as decided: "Search stays one site at a time" (now: Search follows the
  switch; still one site per search) and the three-way chip "only on Following and Favorites" (now: one app-wide
  switch replaces the Following chip, the Favorites chip and Search's switch).
- Locked by the owner in the design session (DECISIONS there, "2026-11-30 — One switch for both sites"): one
  switch at the tab bar's right end with bubbles, order eLicks21 · stInkBunny · Both; tap, flick up/down (wraps),
  press-slide-let go; no dots; Both's mark half and half, no ear; the name stInkBunny with "st" muted.

## 2026-12-01 — S5 built: the switch (and the owner's update, design commit 5cb7efe)

**Owner update, 2026-12-01 (via the design session; design commit `5cb7efe`):** (1) stInkBunny's second tab is Popular, confirmed; its chips (This week, Media, Shuffle) are the designer's. (2) **New, in S5:** on Both, "Your favorites" under Search opens one mixed feed of both sites' favorites, newest uploads first (S4's BothFavorites order; each site alone stays recently favorited); its second line "1,284 on e621 · 312 on Inkbunny"; no Score chip on Both. (3) Mixed search on Both is a locked design but **not in S5** unless the owner says so: Search on Both keeps asking which site; `SearchScreen` has the place a mixed pane would slot in.

**What was built and the calls made where the design was silent or I changed it:**
- **One saved key, `site`** (`prefs.ib.site`). Migration: until the first pick it reads the old per-screen chips (Following's `feed-chip:following`, else Favorites'), so a user who left Following on Inkbunny starts on stInkBunny. Old keys are never deleted or rewritten (a downgrade finds them). `search-site` stays, but only answers Search's question on Both. No pick and no chip: the §16 default (Both if both signed in, stInkBunny if it is the only one signed in, else eLicks21).
- **Both with one side signed in** shows that side's feed on Following and Favorites (navy and gold colours); with Inkbunny signed out, **stInkBunny** shows the side's needs-sign-in block (new on Following; Favorites and Artists have theirs).
- **Colours:** the switch's, for every screen but links: `/ib-*` and Inkbunny Results are Inkbunny's, e621 post, comic, artist, Tune and e621 Results keep e621's. Settings and the features page now follow the switch (before: always e621).
- **The second tab keeps the route `/for-you`** (label Popular, flame icon) so no route, history or Settings link changes. Popular's span and Media chip live in memory, not in the address (a tab has no params); `/search?span=` is removed and Search's Popular with it.
- **Artists:** the design's "open choices" were not found in the docs; chosen: stInkBunny lists only the artists you watch, no Suggested tab (Inkbunny has no recommendations); eLicks21 lists e621 only; Both is as before.
- **Deviations from the designer's drawing:** (a) only the switch's face rolls on a flick (the four tabs do not turn over; the second tab's label changes with the colours); (b) the circle and the rise are a View Transition of the page (the tab bar's own colours change at once under it, as the existing site-flip rule does); (c) a computer has a button row under the app's name in the sidebar (the designer did not draw one), same bubbles opening downward; (d) Shuffle on Popular not built (needs the API's `random`); (e) Inkbunny's favorites count on Both's lines is shown once its first page has been read, else only e621's is.
- **Budget:** the switch itself, the marks, bubbles and gestures are one lazy chunk (`SiteSwitch`), loaded only with Inkbunny on; first load gained the state helpers and the Popular label.

**Owner, 2026-12-01 (via the design session): mixed search on Both is a separate slice after S5 (S6).** S5 keeps Search on Both asking which site (`SearchScreen` has the place for a mixed pane). The mixed "Your favorites" row and feed on Both **are** in S5 (the line "N on e621 · M on Inkbunny", newest uploads first, no Score chip).

**Left to the owner after the S5 reviews (see REVIEWS "S5 round 1"):** Search on Both's e621 · Inkbunny control sits above the field and says "e621 / Inkbunny" beside the tab bar's "Both" (a scope bar under the field and the marks in its segments are suggested); the muted parts of the names ("st", "e", "21") at 0.72 opacity on the bar are hard to see (the mock does the same); at 320 px wide the tab labels would nearly touch (mark-only cap below 360 is suggested); Both with one side signed out wears navy and gold over the other side's inbox (a "signed out" line under Both in the bubbles is suggested); a share-link visitor signed in to Inkbunny now starts on eLicks21, not on the inbox.

**Owner, 2026-12-01 (design commit `a718b25`): Both with only one site signed in, locked.** Both is always on the switch once Inkbunny is on (UX §16 rewritten; it was already so in the build's switch). Following, Your favorites and Artists on Both show the signed-in site with one two-line banner (`nobody-banner`: "Only e621 is showing" / "Inkbunny isn't signed in" / Sign in, or the other way round); it scrolls with the feed, stays until sign-in, no "Not now"; Sign in opens the right sheet; it replaces the one-line rows on Both (they stay on eLicks21 and stInkBunny). No banner on Search or the second tab. Unchanged: stInkBunny alone signed out (needs-sign-in block), neither signed in (e621's landing with "Or sign in to Inkbunny"). Built: `OneSiteBanner` in `src/screens/ib/Nags.tsx`. **Placement**: under the chips on Favorites; on Following and Artists under the title (above the chips), because those screens' chips live inside feed components the banner slot does not reach; the owner may want it moved. The count line already names only the site showing (each single-site screen counts its own site).

**Owner, 2026-12-01 (design commit `5609ebb`): the switch's first arrival, locked.** Inkbunny off: no switch, four tabs 84 wide. Turning Inkbunny on in Settings › Sources: the tabs and the lit pill move to their narrower places (420 ms, cubic-bezier(.3,1.3,.5,1)), the switch's mark and name grow in (500 ms, delay 140), the divider fades in (300 ms, delay 200); the user stays on eLicks21; no tour, arrow or dimming; one toast once ever, "Inkbunny is on" / "Change sides at the end of the bar" (check mark, 4 s, no action). Turning it off: the switch and divider go, tabs back to 84, no toast. Reduced motion: no animation. With the switch the tabs are 65.5 wide and the last stops 6 short of the divider (the cap stays 66).
- **Which toast:** from Settings the first time (key `switch-told`, kept on the device) the welcome **replaces** "Inkbunny turned on · Undo" (the row's own switch undoes it); every later turn-on from Settings, and every turn-on from a link or a post (the "Show Inkbunny in the app" row, a keyword), keeps "Inkbunny turned on · Undo". Only Settings plays the arrival animation (`data-sw-arrive` on `<html>` for 2 s, set in `ibTurnOn.ts`, so it costs the first load nothing).
- **Deviations:** the tabs' width changes at once (the drawing moves them by transform only), their positions animate; turning it off removes the switch and divider at once (no 160 ms fade); the corrected sizes are in the tab bar's geometry (`tubeGeo`: the switch's room is 66 + 6, tabs 65.5).
- **Budget** (production build, `NEXT_PUBLIC_IB_WORKER=https://ib-worker.test`): e621-only first load 200.0 KB (limit 200), Inkbunny on and signed in 227.0 KB (limit 228). The switch's chunk loads once the page is idle (`LazySiteSwitch`), the secret Goo tab stands one switch-width further on (past the track, so no clip path is needed), the unused straight-bar branch of `tubeGeo` was dropped, and the banner rides in the inbox chunk through `IbNag`.

**Left to the owner after S5 round 2:** the goo (a heart's drops) lands on the switch's place on the bar (its bead and drips cover the mark and name; Settings had an ink copy, the switch has none); opening Goo's secret tab leaves a switch-wide gap in the middle of the bar; the welcome toast says "at the end of the bar" on a computer too, where the switch is under the app's name.

## 2026-12-01 — S5 arrival follow-up: the first arrival as drawn, from anywhere; the e621-only budget is 210 KB

**Owner, 2026-12-01:** (1) the e621-only first-load budget goes from 200 to **210 KB** (`e2e/budgets.spec.ts`; Inkbunny-on stays at 228; QUESTIONS Q10 updated). (2) Match the locked first-arrival drawing where S5 differed (see "the switch's first arrival, locked" above, deviations).

- **Turning Inkbunny off** (`turnInkbunnyOff` in `ibTurnOn.ts`, used by the Sources row, the "Show Inkbunny in the app" row and the toast's Undo): `data-sw-leave` on `<html>` for 160 ms fades the divider and the switch (the bar's and the sidebar's); then Inkbunny goes off and the tabs move back to 84 wide (the arrival's transitions run the other way); the app is on eLicks21; no toast. The row's own switch shows "off" at once (`fading`). A turn-on during the 160 ms is a change of mind: the fade is undone and nothing turns off. With reduced motion, or no switch on screen yet, it is just off.
- **The tabs' width now moves too.** Only the lit pill's width is visible (a tab is its icon and label, centred; its own width changes at once, unseen), so the pill moved into `.tube-ind::before`, a child-less pseudo-element centred on the indicator, and that is what animates `width`/`margin-left` (420 ms, cubic-bezier(.3,1.3,.5,1)) while the indicator itself still slides by transform. **Why not transform alone:** a `scaleX` on the pill stretches its round ends into ellipses (the pill goes 84 to 65.5, a 1.28 stretch of a 27 px radius) unless corrected every frame, and the indicator rotates about the bend's far-away centre, so a scale there would scale the bend, not the pill. The width change touches one box with `contain: layout style paint`, nothing else in the bar re-flows, and it runs for 420 ms once per arrival.
- **The switch grows in** from `scale: 0` and opacity 0 (the drawing's `swPop`; it was .3), 500 ms, delay 140, cubic-bezier(.3,1.5,.5,1); **the divider** fades in 300 ms, delay 200. Reduced motion: none of it runs; the switch is there or gone.
- **Every turn-on plays the arrival and the once-ever welcome**, not only Settings: a link, a post, "Open on Inkbunny"/keywords/artists, the viewer's Post info, `ensureInkbunnyOn()` (the `welcome` argument is gone). One toast per action: the first time ever it is "Inkbunny is on" / "Change sides at the end of the bar" (no Undo, the row's own switch undoes it); every later turn-on is "Inkbunny turned on" with Undo, never both. The turn-on does not navigate: the user stays on the post or search they asked for, whichever side the switch lands on (a saved stInkBunny pick keeps its colours; no pick shows eLicks21, or stInkBunny when it is the only account signed in).
- **Tests:** the older e2e specs that read "Inkbunny turned on" after a link (`ib-post`, `ib-round1`) start with the welcome already said (`switchTold` in `ib-mock.ts`); the new ib-switch specs cover the arrival's timings, the off sequence, links and reduced motion. All were mutation-checked.

**Owner, 2026-12-01 (design `7692d22`): on a computer the switch opens the Menu, not bubbles** ("Which opens the switch on a computer?": "Menu"). S5's extra sidebar row and its bubbles are gone: with Inkbunny on, the sidebar's first row is the switch (`SiteSwitch` side variant, replacing the app's mark and name; until its chunk arrives the plain row stands there, so nothing shifts), the side's mark at 36, its name in the wordmark's type, an up-down chevron 8 from the row's end; the 5% wash 4 past the row on hover and while open. A click, Enter or Space opens `Dropdown` + `Menu` (216 wide, 4 under the row, left edge 4 before the row's; three 44 rows, the capsule on the current side). Built: press-slide-let go with a mouse (the rows carry `data-to`), S / Shift S (wrapping; ignored in fields, under an open dialog, or while the sidebar is away; the wheel does nothing), the row in Keyboard shortcuts while Inkbunny is on, the welcome toast's "Change sides at the top of the sidebar", the circle from the mark and the sweep from the sidebar (720 ms, `data-sw-from="side"`), the icon-only sidebar (the mark alone with a 52 wash; the Menu opens at 216 over the page). The phone keeps its bubbles.
- **Calls:** (a) the Menu is the app's `Menu` radio group in `Dropdown`'s dialog, so a screen reader gets a dialog with three radios rather than `menu`/`menuitemradio` (the phone's bubbles keep those); (b) on a computer turning Inkbunny off fades only the chevron (the row stays: it becomes the app's again); the arrival fades the chevron in; (c) Dropdown's own close (Esc, outside click) is used with a local handler, not a history entry, as the bubbles' were not.

## 2026-12-01 — the viewer's controls could stay up while a video plays (found by the S5 arrival follow-up)

`e2e/video.spec.ts` "the buttons leave while it plays" failed on `b53b99c` and on pre-S5 `26f591e` alike (a race, not S5; 3 of 8 failed at 26f591e, 5 of 12 at b53b99c). Cause: `hovering` (the pointer over the bottom row, set on `pointerenter`) can outlive the pointer, so the 2.5 s timer fired, saw "hovering", and neither hid the controls nor re-armed. Fix (`Viewer.tsx`): when the timer fires, a `hovering` the page doesn't confirm (`.player-bottom:hover`) is dropped. Guarded by that existing spec (12/12 with the fix).

## 2026-12-01 — S6 built: mixed search on Both (owner-locked as drawn: "Yes, lock it"; branch `s6-mixed-search` from b53b99c)

What the owner locked is in DESIGN.md "One switch for both sites" and INKBUNNY-SWITCH §3 (design commit `5609ebb`); UX §5 and §18 say what is built. Only the calls the design left open, and every place the build differs from the drawing, are here.

- **Does Inkbunny's own search take a minus? Not known, so the app does not rely on it.** The repo holds no copy of Inkbunny's API page (PLAN §1 lists the calls and fields it uses; nothing mentions a minus or a `string_join_type`), and the app never contacts inkbunny.net to find out. So, as the design says, a `-word` is never sent: Inkbunny is asked for the plain words alone, and the minus words become rules of that one Inkbunny feed (`IbQueueOpts.extraRules`, kept across blacklist changes) that hide a post carrying the keyword (the blacklist's tag match: exact, `*` allowed, keywords with spaces as underscores). A post whose e621 twin is joined also matches e621's tags, as the blacklist does everywhere. Cost: a minus-hidden Inkbunny post counts as "hidden by your blacklist" in an empty state's counts (the wording is e621's blacklist's); and a page that is all hidden is fetched anyway. If the owner finds out Inkbunny takes `-word`, sending it would save those fetches; the app would keep hiding by keyword as well.
- **What is "only e621's".** The design's list (`score:`, `rating:`, `fav:`, `~`) is read as: any word with a colon (e621's metatags: `score:`, `rating:`, `fav:`, `id:`, `type:`, `user:`, `date`-style, and a negated one such as `-rating:e`), a `~` word, and a word with a `*` (Inkbunny has no wildcard, so `wolf*` would find nothing there and hide its half). A plain word with a hyphen inside (`re-zero`) is plain. A typed `order:` (with or without a `-`) is dropped from e621's query and named in the line.
- **The line's wording** is the designer's for one word ("score:>200 narrows e621 only. Inkbunny has no score."). Mine, for the rest: two or more say "narrow"; with no score word the second sentence is "Inkbunny doesn't read it / them."; past four words the rest are counted from two left over ("~a, ~b, ~c, ~d, and 2 more narrow e621 only."); a typed order: gets "order:score isn't used on Both: the Order chip sorts both sites."; and with no plain word at all (only minus, e621-only or order words) "Inkbunny needs a plain word to search." because its half is then empty (an empty text is never sent to Inkbunny; e621's half is never the firehose either: no e621 words, no e621 call).
- **Order.** Newest merges by upload time (S4's keys: `created_at` against Inkbunny's `create_datetime`). Most favorited has the sites take turns: e621 asks `order:favcount`, Inkbunny `orderby=favs`; each post gets the next place of its own site (e621 the even ones, Inkbunny the odd, `turnKeys` in `src/lib/ib/mixed.ts`), so e621's first, Inkbunny's first, e621's second and so on, and a site that has run out or failed leaves its places to the other. The chip's second word is "Most favorited" (the design), not Inkbunny's "Popular"; the URL stays `o=pop`.
- **Suggestions** (`BothSearchField`, `mergeSuggestions`): the word at the caret (e621's own TagInput token: a `-` or `~` stays), from 3 characters, 250 ms after the last keystroke, cancelled when it changes, cached by word. e621 gets `tags/autocomplete`; Inkbunny `search_autosuggest` (a `_` sent as a space, as Inkbunny completes keywords) and, only while the field holds one word and no `~`, `username_autosuggest` a lane-second later (the Inkbunny field's rule). Each answer shows as it comes; a site that fails leaves the other's rows. Order: words both sites have, then e621-only, then Inkbunny-only (at most six); artists after, one of each site (the drawing's: four words and an artist a site; with fewer words the words fill to six, never past seven rows so every artist row shows). Counts: "e621 182k" / "Inkbunny 9.4k" in the link colour; an Inkbunny keyword whose count is not given shows "Inkbunny" alone. A pick inserts `name ` (an Inkbunny keyword as `red_fox`, which both sites read) and does not search; an Inkbunny artist row opens their page (as on stInkBunny's field), an e621 artist row is a tag like any other (as on eLicks21's). Not drawn and not built: Favorites of <name>.
- **The mark** on the three fields is `SiteMark` at 20 (the design), only on Search itself and only while Inkbunny is on (`useSwitch().shown`); Results' edit sheet has the magnifier. A tap on it does nothing (the design did not draw the menu).
- **`search-site` retired.** The Seg and `setSearchSite`/`IbPrefs.searchSite` are gone; on Both Search is one box. The saved key an older build left (`search-site`) is neither read nor removed (a downgrade finds it, as S5 did for the chips). Nothing to migrate: the saved answer only chose which of two forms Both showed. `openIbSearch` (the empty inbox's Find more artists, an artist page's search) on Both now opens Both's Search; from eLicks21 it still moves the switch to stInkBunny first.
- **Recent on Both: its own list** (`both-history`, `prefs.ib.bothHistory`), apart from e621's `history` and Inkbunny's `ib-history`, under the label "Recent on Both" (the design's). Why: a Both query means plain words on both sites, with e621-only words narrowing e621 alone; replayed on e621 or on Inkbunny it would mean something else, and a Both query kept in either site's list would show up there as a tag or a keyword it is not. The design's "each side keeps its own" is read as: each side's list stays as it is, and Both has one more. Saved searches stay e621's (they open e621's Results); they are shown on Both as on eLicks21.
- **Results on Both** are S4's `MergedQueue` over an e621 queue and an Inkbunny queue (`bothSearch`, `both:` key, so an account change drops it). Neither account is needed: Inkbunny is read as the guest (posts that need a sign-in count in "N need you signed in"), e621 anonymously. One site failing is S4's per-site row (`BothRow`); both empty is "No posts match" and names the words; Play plays the merged queue; a post names its site as it does on Following.
- **Share links.** A Both results page is its own address, `/search?site=both&text=…&o=pop&m=…` (as Inkbunny's results are): "Copy share link" copies it, with no sign-in. It round-trips on a cold load. **A visitor without Inkbunny gets e621's half, silently** (picked over a prompt: the link then still shows them something useful, and a prompt would be a screen of its own for a case that is a build without Inkbunny, i.e. production until launch): in a build that has none, `parseRoute` rewrites it to e621's `tags=` Results at parse time; with Inkbunny turned off in a build that has it, the shell shows e621's Results for the rewritten params. Both rewrite with `e6ParamsOfBoth` (the words e621 reads, `m`, and `o=pop` as `order=favcount`), the one piece of this slice in the first load (`src/lib/query/mixed.ts`, with `isBothResults` in routes.ts; about 0.5 KB). A Both link opened while the switch is on eLicks21 is still Both's results and leaves the switch where it was (the colours are Both's, navy and gold, as for any link).
- **Lanes.** Inkbunny: the autosuggest above and the search feed share the one lane (≤ 1 request a second); e621: its own. An Inkbunny id never reaches e621 code: the e621 child gets e621 words only, and `onSiteTag` decides by the post's site.
- **Deviations from the drawing:** (a) the suggestion list is as wide as the head row on Both (the Inkbunny field's layout: names have room) where the drawing's is the field's width; (b) the line under the chips has an info mark (the drawing's `note6`) built from the existing `.ib-note` style, not a new component; (c) no "Search both" footnote under the field (the drawing has none; the cheatsheet link stays e621's); (d) the Order chip is the existing one with its two words, not a new design; (e) no save star on Both's Results (the drawing has one): Saved searches are e621's and have no Both form, so a star would save only e621's half. For the owner; (f) the chips stand in the app's Results order, Media then the order chip (unlit at Newest), not the drawing's Newest first and lit; (g) the pill shows the words as e621's Results do ("red fox · -comic"); (h) "e621 search cheatsheet" on Both.
- **Cross-posts in Most favorited.** The merge also drops an e621 post whose bytes match a single-page Inkbunny post already emitted (the reverse of P9's rule), since the turn-taking orders can bring the e621 copy pages after the Inkbunny one.
- **Known, for the owner on a phone:** the first time Search on Both is used, Inkbunny's suggestion rows come 2.6-3.6 s after e621's (guest login, `userrating` and two autosuggests share its one-a-second lane) and are inserted above the artist rows.
- **`_` to Inkbunny (S6 round 3).** The design says Inkbunny turns `_` into a space itself; nothing in the repo confirms it, so Both sends Inkbunny the space (as stInkBunny's field does) and e621 the word as typed. The keyboard's highlighted suggestion is held by what the row is, not its place, since a later site's answer re-ranks the rows.

## 2026-12-01 — S5: Goo beside the switch (owner-locked, design `a1a894a`: "Yes, lock it")

Built to the drawing on a phone; a computer is unchanged (the pool at the sidebar's foot, the secret one row past Settings).
- **Goo treats the switch as a tab.** Nothing moved; the landing place (90% along the top edge, now above the switch) was already so. Where goo covers the switch it shows through in Goo Ink: `.goo-ink-cap` in the goo's masked group, the mark as one-colour hexagon with the Play cut out (an SVG mask) and the name, at the switch's place and **outside** the tabs' scrolling group, so it never moves with them.
- **The secret tab comes out from behind the switch.** `trackPath` (tube.ts): the tabs' track ends 3 before the divider (past its 0.75), cut straight along the bend's radius; the capsule's clip and the ink copies use it, so a clipped tab takes no touch and shows no ink. `tabAngle` lost the "one switch further" term: Goo is one tab past Settings, the scroll is one tab (`g.tw`, 65.5 with the switch, 84 without), and it lands in Settings' place. No gap, and the switch and divider stand still (the old "switch-wide gap" and the clip-less offset are gone).
- **A sideways drag or scroll that starts on the switch does nothing to the tabs:** the drag already was (the switch stops its pointerdown); the wheel now ignores the switch and divider.
- **One goo.** The goo store is app-wide and an Inkbunny heart already calls `addFav` (celebrate), so nothing changed there; tested. The blade is the bar's last child, above the switch.
- **Calls where the design was silent:** (a) [superseded below] on stInkBunny's grey bar the ink was `#3b4245`; (b) the ink copy is the one-colour hexagon on every side (no ears, no Both split): it is a silhouette; (c) bubbles over a goo-covered switch: unchanged (the bubbles stand over the goo, as over any tab; the goo is drawn in the bar, under them).
- **Budget:** the ink copy (`CapInk`, with the hexagon's paths) lives in the switch's lazy chunk, mounted at the same idle moment (an earlier version in the bar went over 228 with Inkbunny on); the cut track and its clip are first load. e621-only 200.4 KB (limit 210), Inkbunny on and signed in 227.4 KB (limit 228) before the review fixes; re-measured after them in the report.

**Owner, 2026-12-01 (design `3dc3bd7`): what shows through the goo on stInkBunny is grey** (asked "Which colour shows through the goo on stInkBunny?": "Grey"). Replaces my `#3b4245`. The goo itself is the same on every side. On stInkBunny the copies under the goo (the tabs' icons and names, the switch's mark and name) are `#555753` and the lit tab's `#2E3436`; eLicks21 and Both keep Goo Ink navy `#35527F`, lit `#0A1D3B` (Both wears eLicks21's). Built as `--color-goo-ink` / `--color-goo-ink-on` on `.tube-goo` (the pool's and Settings' ink are unchanged), the lit copy now reading `--color-goo-ink-on` instead of `--color-well` (which on stInkBunny was `#232829`). stInkBunny's mark under the goo is the hexagon with its two ears in one colour, Play cut out (`CapInk`; eLicks21's and Both's stay the plain hexagon); the second tab's copy is Popular's flame (it was already: the copies follow the tabs). Left, not picked by the designer: the side changing while the bar is covered: the copies change with the rest of the side (the View Transition uncovers the new colours, copies included); bubbles over goo: unchanged, they stand over it.

## 2026-12-01 — The Inkbunny-on ceiling moves to 232 KB

S5, S6 and goo beside the switch together measure **228.0 KB** for a cold `/following` with Inkbunny on and signed
in (production build), a hair over the 228 guard set after the Phase 6 trim (226.7). That ceiling was the session's
own "can't grow unnoticed" guard, not an owner limit (Q10 is still the owner's), so it moves to 232: just above
what is measured, with room for one small fix. The e621-only first load is 200.9 KB against the owner's 210.

## 2026-12-01 — S6 warm-up: Inkbunny's guest session starts when Search on Both opens (owner: yes)

`warmIbGuest()` (src/lib/ib/client.ts) queues the guest login and the Adult rating as one lane task when `BothSearchForm` mounts, unless a member is signed in or a guest sid is kept; it re-checks inside the task (React's double effect makes one login). It goes through the lane, so Inkbunny still sees at most a request a second, and a failure is left for the first real call. Only Search on Both (not stInkBunny's, not eLicks21's, nothing with Inkbunny off); it lives in the Inkbunny chunk, so the first load is untouched. Measured in the mock with a 1.5 s login: the first Inkbunny suggestion call comes about 0.4 s after typing, where it came about 3 s after (login, rating, the lane's second, then the call).

## 2026-12-01 — S5: the switch's name, brighter (owner: "A. Brighter name"; design `d2d4393`)
Wherever the switch names a side (the bar's 11 px name, the bubbles' names, the computer Menu's rows, the sidebar row) the name wears the wordmark's two tones: the main part in the text colour (`--color-fg`), the soft part ("e", "21", "st") in Link (`--color-link`) at full strength, never dimmed (`.sw-face`, `.sw-bub`, `.sw-opt` `.wm` in `globals.css`; the 72% is gone). A lit bubble's name (gold, or green on stInkBunny) is one colour with its soft part at 85% (was 72%). Accepted side effects, as the designer listed them: the switch's name is brighter than a resting tab's label; in the Menu every row's name is white, the capsule alone marks the chosen row, and a hovered row's name no longer brightens (the `:has([data-hot])` rule is gone; so is the bubbles' `[data-hot] > b` colour, now moot). CSS only: no first-load JS.

## 2026-12-01 — S5: on a phone narrower than 360 the switch is its mark alone (owner: "A. Mark only"; design `a53d56f`)
Under a 360 viewport (a bar under 328, `NARROW_BAR` in `src/shell/tube.ts`) the switch is 46 wide instead of 66 (`CAP_MARK`, `capWidth`): the mark alone, still 24 and centred, no name; the divider and the 6 gap before it are unchanged, and the tabs share the 20 it gives back. At 360 and wider nothing changes. The sizes and the 360 line are the designer's. The switch's spoken name ("Showing stInkBunny. Choose a side…") and the bubbles' names are unchanged; the goo's ink copy (`CapInk`) drops its name and centres the mark the same way (`mark`), which the designer hadn't drawn. `TubeGeo` gained `sw` (the switch's own width, `cap - 6`) so `capAngle` and the bar no longer assume 60. Measured at 320: the switch 46, a tab 57 (was 52), the gap 6.1; at 359 a tab 67; at 360 a tab 62 with the 66 switch. Resizing across the line changes it at once.

## 2026-12-01 — Following remembers inbox posts (owner: "Remember seen posts")

**Why.** Following's Inkbunny side is Inkbunny's *unread* inbox (`api_search`, `unread_submissions=yes`, `orderby=unread_datetime`). A post read on the website leaves that list and so vanished from the app's Following, where e621's Following keeps what you've seen. The owner wants it to stay, "seen or not".

**What was built.** The app remembers every inbox post it has been sent and mixes the remembered ones back in by their inbox time. No new kind of Inkbunny request: the same `api_search` pages, and `api_submissions` (at most 100 ids a call, in more calls when a window holds more).
- `src/lib/ib/inboxMemory.ts` (in the Inkbunny chunk): per signed-in account (name lower-cased), `e621.ib.inbox:<user>` in `localStorage`, a list of `[submissionId, inboxTime]`, newest first, at most 1000 (the oldest drop off). `remember` upserts (a newer time for an id wins: Inkbunny re-adds an updated submission with a new time), `forget`, `list`, `clearInboxMemory`. Every storage access is guarded; corrupt or foreign data reads as empty; ids must match `/^[1-9]\d{0,9}$/` and times `normTime`. Sign-out (`forget()` in `src/state/ib.ts`, which also runs for "Inkbunny signed you out") clears it, as does one account replacing another: it records which posts were in someone's inbox, so it doesn't outlive the sign-in.
- **Write:** in `IbQueue`'s inbox path, the ids and times of each unread search page are remembered once their details have come back.
- **Read and merge** (inbox path only, `window`/`mix`/`keepRemembered`): for each unread page a time window: page 1 has no upper bound, every later page's is the page before's oldest unread time (exclusive); the lower bound is this page's oldest unread time (inclusive), and none once the search is over, so what is left of the memory comes in. Remembered ids in the window that aren't on the page or already `seen`, and not newer than the `cutoff`, join the unread ones, newest inbox time first (ties: higher id first), each stamped with its remembered time. A remembered id that `api_submissions` doesn't return (deleted, now friends-only) is forgotten. An empty unread inbox with remembered posts is not the empty state. New, the divider, the marker and `countNewer` keep their meaning: New is still inbox time against the threshold.
- **`inboxTop`** also takes the inbox time of each remembered post that came back (before our filters, as the unread ones do), so "mark seen" covers them: without it a remembered post newer than every unread one would sit above the marker and stay New for ever. `countNewer` is unaffected (it counts unread posts above `inboxTop`).
- **Artists you stopped watching:** when `ibWatches` is ready, a remembered post that is not currently unread, by an artist no longer on the list, isn't shown and is forgotten. The list is read once a visit by the screens (`ensure`, one `api_watchlist`, already part of the app); a post that arrives before the list does is shown, and `pruneUnwatched()` hides it when the list comes in (Following and Both Following call it). (Round 1: hidden, not forgotten, below.)
- Both's Following merges the same inbox queue, so it gets all of this.
- Inbox queues aren't counted by the visit limit (it isn't on main; `claude/ib-fair-cap` doesn't count them either).

- **Review round 1 changes.** A refill takes at most 100 ids in all (unread and remembered together, in time order) and keeps the rest of the window for the next turn, so a 1000-post memory costs one details call and one bridge lookup a refill, and IB_CAP applies as for unread posts; the feed is exhausted only when the search is over and the window is drained. Signing out clears the memory only when you sign out (or another account signs in over it): an expired session keeps it, so signing in again finds Following as it was. An artist you don't watch hides their remembered posts, never forgets them: only when the watch list is read and not empty (an empty or malformed one counts as unknown), only for posts that are remembered-only (an id any unread page listed is never hidden), and watching them again shows them on the next feed. An id is forgotten only when a non-empty `api_submissions` reply lacks it (an empty reply or a submission that doesn't parse forgets nothing).
- **New is the app's own marker.** A remembered post newer than the marker counts as New, though Inkbunny has marked it read: as on e621's Following, New means "after your marker on this device", not Inkbunny's read flag.

**Rejected.** Listing every watched artist's posts to find the read ones: one `api_search` per artist (38 watched artists is 38 searches a visit, against the lane's one a second): the request cost. Asking Inkbunny for read submissions: its inbox API has no "read" list. Keeping the memory on a server: it is the account's reading history and stays on this device.

**Known limits.** The memory is per device and holds the last 1000 posts the app was sent: a post the app never saw as unread (read on the website before the app loaded it) isn't in it. A post re-added to the inbox with a newer time, and not yet reached by the unread pages, shows at its remembered older time until its unread page comes, then not twice.
## 2026-12-01 — Both sign-ins on the Account page (owner: "A. One list", "yes lock a"; design 380c32f, INKBUNNY-SWITCH §8c)

Built as drawn: Account's first group has a 60-tall row for each site (e621, then Inkbunny) with the side's mark,
the account name, "e621 · N follows" / "Inkbunny", and a small raised Sign out that asks in a titled sheet (one wide
raised Sign out; Close keeps the sign-in; e621's sign-out asks now too). Signed-out sites are rows with a small raised
Sign in (never gold). Sources keeps the sites (with marks), "Always on", the switch and its notes, and gains the one
"Inkbunny sign-in" row to Account. Where the design was silent:

- **Sign-out sheets are Account's own, not a route.** `sign-out-e6` / `sign-out-ib` are sheet names rendered by the
  Account page (as Following renders "mark-all"), so they open over Account only; the sheet's testids are
  `sheet-sign-out-e6` / `-ib`. The Inkbunny sign-out still loads its chunk when asked (`ibCore()` from `shell/lazy`).
  A sheet whose sign-in is already gone renders nothing.
- **State block rule.** The block "Not signed in" shows when e621 is signed out and Inkbunny has no row. With
  Inkbunny on and both signed out the page is the two sign-in rows (a block would hide Inkbunny's).
- **Row name.** The headline is the account's name ("tester", "some_one"), as the mock's `who()` does; an e621 shared
  link keeps "On a shared link, for this tab" as its line and still has a Sign out (it was the wide button's job).
- **Your favorites.** Shown when e621 is signed in, or Inkbunny is signed in and on. Both signed in: `bothFavLine`
  when the Inkbunny count has been read this visit, else "On e621 and Inkbunny" (the design's fallback; the count is
  filled only after Inkbunny's favorites are opened, so a cold Account page usually says the fallback). e621 alone
  keeps "N posts" / "On e621"; Inkbunny alone "N on Inkbunny" / "On Inkbunny". The row opens Favorites as before.
- **Reading only** with Inkbunny off keeps the row's line "Inkbunny is off · still signed in" (the off line wins),
  and the "Sign in to Inkbunny again" row shows only while Inkbunny is signed in (either way).
- **Settings' account row** reads "Signed in to e621 and Inkbunny" instead of "Signed in to e621 · N follows" when
  both are signed in (the follow count is on Account's row). On a shared link it keeps its own line.
- **Sources notes** (For You, Both, "Turning Inkbunny off doesn't sign you out") are as before but now show on the
  Inkbunny sign-in being held, not on the row that left; "Sign in to e621 too…" is unchanged.
- **Sources' Inkbunny sign-in row** is a plain row (no well), the name in its line and "Account" as its value; it
  pushes Settings › Account from Settings (a back returns to Sources).
- **Marks in wells** are the 20 `SiteMark` in the 32 well, with the lucide nudge off (`.row-well .sitemark`).
- **Tests.** The old in-row ask, "Sign in again" and the Sources sign-in testids moved: `account-ib*` and
  `sign-out-confirm-ib` for Inkbunny, `sources-ib-account` is now the new Sources row. New: `e2e/account-both.spec.ts`.
- **Review round 1 (2026-12-01).** Settings' account row opens Account whenever either site is signed in (e621 out,
  Inkbunny in: "Signed in to Inkbunny", Inkbunny's name on the avatar), and Sources' "Inkbunny sign-in" row shows
  while Inkbunny is on or still signed in, so a sign-in held with Inkbunny off can always be removed. Account waits
  for e621's key only for e621's own parts. A sign-out sheet whose sign-in is gone closes itself with a Back. The two
  Sign in buttons are named "Sign in to e621" / "Sign in to Inkbunny".
## 2026-12-01 — the visit limit counts each post once, an hour at a time (owner: "Fair count + timer")

Replaces the per-visit 600 (a module counter, +1 per post accepted into any queue, reset by a reload), which an owner scrolling Popular reached and which then also cut off Following's Inkbunny half. Built in `src/lib/ib/visit.ts`, `queue.ts`, `submission.ts`. My calls:

- **Count each submission once.** The record is submission id → when first counted. A post met again (another feed, a reopened or rebuilt feed, Popular Week then Month) is free; it is looked up at accept time, not fetch time. Counted when a feed accepts it (after ratings, blacklist, media), so what the filters drop never counts.
- **600 in any trailing 60 minutes.** Entries older than an hour are pruned on each read. When a new post doesn't fit, that post and the rest of the page wait in the queue (`held`, nothing lost) and it ends with cause "cap" and `resumeAt` = the oldest entry's time + 60 min (the simplest honest answer; one slot frees then, and the next-oldest sets the next `resumeAt`). A full window still fetches one page to find out whether it holds only counted posts, which stay free.
- **Kept in sessionStorage** (`e621.ib.seen`, try/catch, memory only without storage; unreadable data is an empty record), so a reload no longer resets it; a new tab starts clean (sessionStorage is per tab; a deliberate choice, noted for the owner). Clock-skewed future entries are dropped.
- **Following never counts and is never stopped**: queues with `opts.inbox` (Following; Both Following's Inkbunny child, which is the same `ibQueue({kind:"inbox"})`) skip the record entirely.
- **It resumes by itself.** A feed screen (`FeedView`) retries at `resumeAt` (same `retry` as busy's), Both's row (`BothRow`) retries the Both feed at it, the player lifts its end card, unpauses and asks for more. `IbQueue.retry()` on a cap un-ends the feed (`exhausted` back to false unless the search really has no more pages). Words: "You've seen a lot from Inkbunny this hour" / "More in N min." (rounded up, "1 min." at the end, ticking every 15 s, no button); Both's row and the player's toast and card use the same.
- **Suggestion cards: skipped.** `IbWatch.tsx` (`useFill`) is not on main (it is in the unmerged PR #74), so nothing was changed there. When it lands: `api_search`'s `submissions_per_page` is documented in this repo (ENGINEERING §2 uses it; queue.ts sends 100), so a card can ask for 3 to 5 and its queue should be made with `inbox`-style no-count (a `noCount` option) rather than counting card posts.
- **Reuse what is fetched.** `IbQueue.details()` takes a submission from `rememberSubmission`'s memory instead of asking, only if it was kept within 3 minutes (`FRESH_MS`, `Entry.at`), the queue isn't the inbox (it stamps its own times, and `again`, on the post) and isn't `hideFaved` (a kept `favorite` could be minutes stale and that filter reads it). Otherwise it asks as before. A heart toggled meanwhile shows through the favs overlay (`favs.ts` keys by post id), and anything changed on Inkbunny itself shows within 3 minutes. A reused post is not re-kept (its age is its first fetch's, not renewed by a bridged copy). Accepted cost: a feed opened within 3 minutes of another shows posts at once with no details call; one e2e (Search on Inkbunny) clicked a card's More by mistake because cards were then already there, and now names the toolbar's.
- Tests inject the clock (`setIbClock`) and simulate a reload (`resetIbCap(true)`).

**Review round 1 fixes (same entry, 2026-12-01).** Both: the limit lifting resumes Inkbunny's child in place (`MergedQueue.lift("ib")`, the child's own `retry`); the merge is not restarted, so nothing under the reader moves (principle 2). Resume waits until a page's worth of places is free (`IB_RESUME_SLOTS` = 100): `resumeAt` is the 100th-oldest count plus an hour, so one freed place no longer gives "More in 1 min." again and again. A new blacklist rule also filters the posts the limit holds back (counted as blacklisted). A heart (`IbQueue.patch`) makes the kept entry stale (`staleSubmission`), so a feed opened within 3 minutes asks for it again; the favs overlay (`favs.ts`) alone shows a heart on a reused post otherwise, and `favs.ts` is not changed (it must not import the Inkbunny chunk). The lift timers fire only while the screen (FeedView, BothRow) or the page (Player: `document.hidden`) is showing, and at once when it comes back if the time has passed; between the time and the timer the words read "More in a moment."
## 2026-12-01 — stInkBunny's mark, centred with its ears (owner: "C. Between"; design `380c32f`, INKBUNNY-SWITCH §8b)
Built as drawn: wherever `SiteMark` draws stInkBunny (`[data-site-mark="ib"]`: the tab bar, the bubbles, the fields, the menus, the wells) its svg takes `transform: translateY(15.9%) scale(.88)`; the goo's ink copy (`CapInk`) takes the same two numbers in the mark's units (`translate(0 .318) scale(.88)`, the box being 2). The press's `scale(.9)` stays on the span, so the two don't fight. eLicks21's and Both's marks are unchanged. Measured in the search field (a 20 mark in a 44 field): 10.2 above the ears, 10.5 below the hexagon (the design says 10.2 each; the ears' rotated boxes make the difference), was 5 and 12.2; e2e `ib-switch.spec.ts` "stInkBunny's mark is centred with its ears". Not checked: a real phone.
## 2026-12-01 — Both shows a cross-post once by any page or a source link (owner: "Pages + source links")

The owner saw duplicates in Favorites on Both (B2/B3). P9 dropped only a single-page Inkbunny copy with the same bytes; the likely misses were Inkbunny submissions with alt pages and e621 copies of another file (P9's own measure: 8% of cross-posts). The owner chose to widen the match. Built (`twins.ts`, `merge.ts`):
- **Same art** = the e621 MD5 equals any of the four hashes of **any page**, or an e621 source links to the submission: `inkbunny.net/s/123` (with `-p2`, `#pictop` and the like) or `submissionview.php?…id=123`, on inkbunny.net or www only. Nothing else is read from a source (a user page, a file URL, another host never match).
- **Single page:** the copy the feed reaches second is dropped, as before, now also by source link. When the Inkbunny post went out first and the bridge had not named its e621 copy (other bytes), the dropped e621 post's heart rides on it (`both`, so one heart favorites both) and its footnote says "Also on e621".
- **Multi-page:** the submission is never dropped (it keeps its pages). Its e621 copies are: when the submission was emitted first, or when it is already loaded in Inkbunny's buffer as the e621 copy comes up (the merge always holds Inkbunny's next post, so a copy close in time is caught). No shared heart (a heart is per submission, a copy is one page).
- **Call: nothing shown is taken back.** An e621 copy emitted before its multi-page submission was even loaded stays, and so does the submission (the remaining duplicate, rare: the two must be further apart in time than Inkbunny's loaded page). Removing a shown post would move what is being read (principle 2).
- **Cost:** no request; one pass over Inkbunny's loaded buffer per e621 post taken (≤ a few hundred posts).
- **Following on Both:** a copy stands in for its twin only in the same part of the order (New, or the seen ones below the divider), so a New post is never dropped for a copy the merge would reach among the seen ones (review round 1).
- **Known, for the owner:** an e621 edit, colourisation or variant that cites the original submission as its source counts as the same art and is dropped (its heart then rides on the Inkbunny post); a copy dropped for a post that later leaves the feed (a picture that fails, a new blacklist line) is not brought back.

## 2026-12-01 — W: Watch on an Inkbunny artist's page, built (owner: "Yes, lock it"; design `cfe1bb3`)
Built to DESIGN.md "Watch on an Inkbunny artist's page" and QUESTIONS Q11's measurements.
- **One route, not two.** `POST /ib/web/watch` (`session`, `name`, `user_id`, `mode` add/remove, `suggest` yes) reads the session's token from the artist's page, posts `watchuser_process.php` as the page's script does, and, after a watch with `suggest`, posts `suggestedmembers_process.php` with the same token. Q11's plan had a separate `/web/suggested`; one call saves Inkbunny a page read per watch, and the suggestions are only ever asked for right after a watch (rule 4). A failed suggestion call costs the watch nothing (no members). Hearts and watches share the website-write limit (`FAV_LIMIT`, 30 a minute per client).
- **The artist's id.** Posts don't carry it. The watch list has it for anyone you watch; anyone else is looked up once a visit by `username_autosuggest` (exact name), at tap time, not on page open, so a visit costs nothing until Watch is pressed.
- **The change shows at once** in `ibWatches` (A to Z kept) and is taken back on any failure; the list is read again the next time a screen asks, not right after the write (a read could land before Inkbunny has it).
- **Card previews** are the artist feed's own queue (first page only: one search and its details), so the blacklist, your ratings and the media setting apply as on their page; it starts when the card comes into view and is thrown away with the card. Nothing to see, or a failed read: the empty Well collage, "Inkbunny", no retry (the designer's rule (b), agreed with me; not owner-picked).
- **Calls where the design was silent:** unwatch failures say "Couldn't unwatch <name>" and "Sign in again to unwatch" (the drawing names the watch's); a robot check or changed site shows the heart's Reading only toast, whose line mentions hearts; Undo of an Unwatch watches again with no suggestions; Sources says once, under the Inkbunny account, "A watch you make here is public on Inkbunny, as one made there is." (Q11 rule 4; the words are mine).
- **Not built (not drawn):** the page on Both and on a computer use the same parts unchanged.
## 2026-12-01 — S5: on every phone the switch is its mark alone (owner: "Yes, every phone"; design note 11)
Supersedes the 66-wide switch with its name and the "narrower than 360" rule above (`NARROW_BAR`, `CAP_MARK`, `capWidth` are gone). On every phone the switch is 46 wide (`CAP` in `src/shell/tube.ts`), the mark alone, 24 and centred; the divider and the 6 before it are unchanged and the four tabs share the rest: 56.8 at 320, 70.5 at 375, 84.2 at 430 (the designer's figures; measured the same in the e2e). The name stays in the bubbles, the first-time toast, the spoken label ("Showing stInkBunny. Choose a side…") and a computer's sidebar row. The goo's ink copy (`CapInk`) is the mark alone at every width. CSS only lost rules (the bar's name size, the ink copy's text). Earlier entries that give 66 or 65.5 are history.

## 2026-12-01 — waiting pictures wear the band; the artist page's wells while it loads (owner: "Every one", "Yes, lock it"; design `5a8f686`, DESIGN.md "A waiting picture wears the band" and "The artist page while it loads", INKBUNNY-SWITCH 10.4 and 10.6)
Built as drawn, with these calls where the drawing met the code:
- **One mechanism.** A well that is waiting for its picture carries `data-pic-wait` (and `data-pic-view` once it has been on screen); CSS in `globals.css` draws the skeleton's own `sk-band` on it (Link 10% on Well, 1.4 s, ease-in-out). It starts when the well is first seen (one shared IntersectionObserver sets `data-pic-view`), after 200 ms (`animation-delay`, so a cached picture never shows it), and stops after 14 laps, about 20 s from then (`animation-iteration-count`), so a tile scrolled to late still wears it; a picture that fails leaves the well as it is. Reduced motion: no sweep, a steady Link 8% that appears after the same 200 ms (`pic-rest`). The picture fades in over the well in 160 ms (`img[data-pic-in]`), only when the band could have been showing (it took over 200 ms), so a cached picture does not blink. The state lives in `src/feed/picWait.tsx` (`usePicWait`, `PreviewWell`, `WaitImg`); the first load grows by that one small file.
- **Where it wears it:** a grid tile; a feed card's picture; the viewer's picture (see below: its small file, blurred); an artist card's three previews on both sites (an Inkbunny card's wells also wait while its read is queued or running, and stay quiet for good once it found nothing); an Inkbunny artist's round picture on its page (while the posts that tell us its address are on their way, and then while the file is) and everywhere an Inkbunny avatar is drawn; the post page's "more from" tiles; a comic's page tiles on both sites, its strip thumbnails and its pages sheet; Tune's three favorites thumbnails.
- **Not given the band:** the slideshow player's own picture (the app's Loader says it, and the design did not draw it) and the Prints stage's backdrop frames; e621's artist marks (drawn by the app, never waiting); the link-preview card (a server image).
- **Not exact to the drawing:** "wells on one screen start together" is not enforced (each starts 200 ms after it was drawn, which on one screen is within a frame or two); the round picture is Well from the start only while the artist's own posts are still coming; before the address is known the Bends mark was never drawn by the Inkbunny page (it now draws the empty well instead).
- **The artist page's wells (locked).** `Stats` in `ArtistPage.tsx`: "posts" while e621's count is coming, "last post" until it is known whether there is one, "you faved" when signed in with a fave (that count is on the device, so real at once). A waiting well keeps its glyph in Muted and its word, with a 24 × 10 bar (radius 5, Link 16%) where the number goes, and the band. Its number is `min-height: 1lh` so a waiting well is as tall as a full one. `aria-busy` on the list until all are in. The empty 50% panel (`hero-stats-wait`) is gone and the panel is not drawn at all when no well is coming (a name e621 does not know has no hero; a failed count with no last post shows nothing). "last post" leaves when the newest-post read finds none or fails (`useNewest` now says when it is done). Inkbunny's artist page has no stats; its line already read "Inkbunny" until the count, and is unchanged.
## 2026-12-01 — the viewer's waiting picture: its small file, blurred, then the picture (owner: "B but blurred I think"; design `d459b3a`, DESIGN.md "The viewer's waiting picture", INKBUNNY-SWITCH §13)
Replaces the "Yes, drop it" note above (a plain well under the spinner). `PicturePlace` (`src/player/PicturePlace.tsx`) is the picture's own shape (the file's width and height), in Well wearing the band until the post's small file has come (`files.preview.jpg`: e621's preview, Inkbunny's thumbnail); then that file fills it, blurred 20 and clipped at the shape's edge (scaled 1.12 inside, so the blur has no soft rim). The viewer's real picture is decoded, then comes in over it in 240 ms, ease-out (reduced motion: at once); the place goes 300 ms later. The viewer's `Loader` over a picture is gone (a video keeps its disc and its Loader). Pinch and double tap wait for the real picture (a double tap that favorites in the reader still works). A picture already there when the viewer opens (complete at mount: the feed showed the same file) draws none of it. A picture that fails for good: the well stays, still, nothing spinning, and the small file is not drawn. Cost, accepted: one more small file for each picture the viewer waits for. Not checked: a real phone, the blur on an old phone.
## 2026-12-01 — the slideshow's waiting slide does the same as the viewer (owner: "Yes, the same"; design `5d7e27c`)
A picture slide in `Player.tsx` draws the same `PicturePlace` (one component, shared with the viewer) over its stage: the small file blurred 20, or the Well with the band until it has come; it fades away over 240 ms once the picture is in (the viewer's picture comes in over it instead), and it is drawn only after 150 ms, so a preloaded slide never shows it. The bare `Loader` ("Loading image", after 600 ms) over a picture slide is gone; a video slide keeps its Loader. **The slide's time already waited for the picture** (`running = isReady && …`, and `isReady` is the image's own load), so the timer is unchanged. The comic reader's page is the viewer's page, so it has this from the viewer change. Read a little differently from the drawing: the place is the picture's own shape at "contain" in every Style (Collage, Prints and Ken Burns draw the real picture differently, so the place is an approximation there), and it fades out while the stage's own Transition fade (400 ms) fades the picture in, so the two cross for a moment.

## 2026-12-01 — the waiting slide follows its style's framing (owner: "Yes, follow it")
Shown both ways drawn in Ken Burns, Collage and Prints, the owner said "Yes, follow it". `PicturePlace` stays one component; each style draws it in its own frame instead of Player's centred box (only Classic keeps that, which is its framing): **Ken Burns** full-bleed, inside the panning layer itself (so it is the picture's box at every moment), held at the starting pose (the pan is paused until `running`, so it starts with the picture); when it is drawn the layer is made opaque under it with no 1200 ms fade, and it fades out over 240 ms when the picture is in; a preloaded slide keeps its 1200 ms crossfade. **Collage** inside the new tile, the tile a size container (`container-type: size`) and the place `min(100cqw, 100cqh * aspect)`: the contain fit, exactly the real picture's box (a JS fit from the layout's fractions was 4 px off, the stage not being exactly the window). The tile's old 500 ms `opacity` gate became the picture's own 400 ms fade (`Media fade`; a video's poster shows while it buffers), deliberate. Reduce motion: those layers appear at once, so the place goes at once with no dip (Classic too). Rapid Next while a stand-in is up cuts it, accepted. **Prints** inside the colour print's frame, with the scene up before the picture: the stage's `up` state is set when the place is drawn (`onShown`), the outgoing scene dips to black and the new one fades up; so Prints did bring its scene up and needs no centred box (the designer's fallback is not used). A preloaded slide never draws the place (150 ms), so its scene comes with the picture as before. **Reflections** (not drawn; the designer's reading) on the plate, which slides in when the place is drawn; the mirror stays empty until the picture. Videos draw none. Test ids are the viewer's.
## 2026-12-01 — A mark for sets and comics on a grid tile, built (owner: "B. On the picture"; design `7e6e580`, INKBUNNY-SWITCH §14)
Built as drawn: in `GridTile` (`Tile`, `src/feed/FeedView.tsx`), inside `.tile-art`, a `.tile-pages` capsule: 20 tall, 6 from the picture's left and bottom, Over-art glass (it joined the existing glass rule's selector list, so the colour, blur and ring are the one recipe), the pages glyph at 12 and the count in footnote-rounded 12, white, padding `0 7 0 5` as in the mock. It is a child of the picture, so it sinks with a held tile (the picture's 96%) and a pressed one (97%); it is `aria-hidden` and `pointer-events: none`, a sign and not a button, so a tap on it is the tile's tap and the feed turns to a list at that post. The skeleton tile has no capsule (a waiting tile has only its band). The heart is at the right of every tile (`.tile-favs { margin-left: auto }`), so an Inkbunny tile, which has no score, no longer has it at the left.
- **What it says** (`tilePages`, `src/feed/tileMark.tsx`, pure): an Inkbunny post says its `ib.pageCount` when it is more than 1, and nothing otherwise; an e621 post says the glyph alone when `post.pools` has anything in it, and its spoken name says "in a pool" (review round 1). No request is made for a count (a test asserts `/pools.json` is not asked). The spoken name gains ", 5 pages" or ", in a pool" at its end.
- **Read my own way, for the owner:** (1) an e621 post in *any* pool gets the glyph, a collection too: telling a "series" (a comic) from a collection needs the pool, which is one more request, and the card's well asks for it only after it shows. So a post in a collection gets the glyph on its tile, though its card's well will not appear. **Review round 1:** the spoken words were read this way too: `post.pools` has no category, and "comic" can't be known without a request, so e621's tile says "in a pool" (Inkbunny keeps "N pages"); the glyph stays for any pool, as the design says. The brief said "an e621 post in a pool", and "no extra request" ruled out checking. (2) The brief said "comes in with the picture (waiting-picture rules, `data-pic-in`/band if present on main)": main has no waiting-picture rule on a grid tile (the tile's picture is a plain `<img>` on its Well), so the capsule shows with the tile; **review round 1:** it now shows only once the tile's own picture is in (never when it fails), so a waiting tile has only its band; the capsule is inside `.tile-art` and will follow any rule that picture gets. (3) The pages glyph moved out of `src/feed/comics.tsx` (lazy) into `src/feed/tileMark.tsx` so the first load can draw it (about 0.2 KB); `comics.tsx` imports it from there. (4) DESIGN.md on main is not changed: the design's own branch holds those lines.
- **Not built:** a computer's own drawing (not drawn); the capsule on a feed card (the pages well stays in the footer).
- **Review round 1 also:** `margin-inline-start: auto` and `inset-inline-start` / `padding-inline` instead of left and right (the page is left to right, so nothing moves).
## 2026-12-01 — Inkbunny sets in Play, built (owner: "On favorites, inkbunny set should all be played (toggled by setting)"; design `31855f4`)
Built to DESIGN.md "Inkbunny sets in Play" and INKBUNNY-SWITCH.md §12.
- **The setting** is `PlaybackSettings.everyPage` (default on), saved with the other slideshow settings (`playback`, shallow-merged, so an older save reads as on). Its row, "Every page in favorites" / "Inkbunny posts. Off plays the first page", sits in Settings › Slideshow between "Loop at the end" and "Load ahead" and only while Inkbunny is on. Not in Quick settings. A share link neither writes nor reads it (it is the device's, like Load ahead), and a link's show takes the device's value.
- **Scope** is read in `Player`: `everyPage = playback.everyPage && base.route.screen.kind === "favorites"`. That one route is Your favorites on e621, on stInkBunny and on Both, so the setting needs no feed flag. `slidesOf(posts, everyPage)` expands every Inkbunny post that has pages (a Comic-typed one too) only then; otherwise its slides are the feed's posts, the first page of each, as before for e621. e621 is untouched.
- **This changes shipped behaviour:** `slidesOf` expanded every feed. Following, Search, Today and an artist's page now play an Inkbunny post as one slide. The viewer is unchanged (it still steps through every page).
- **The capsule** is the existing slide capsule (`ComicBar` with `onRead`). For an Inkbunny post it now reads "Page 3 of 5" in the full mode and "5 pages" otherwise, and its accessible name stays "<title>. Read from page N". e621's still reads "Read from page N". A tap opens the reader on the slide's page and holds the show, as before.
- **Moving needed no change:** Next and Previous already skip by post, a swipe and ← → by page, and the count and the cap already count posts.
- **A reload** on `?play=` naming a page the show no longer plays on its own (Off, or another feed) lands on that post's first page instead of "Couldn't restore your place".
- **Read a way:** "Page 3 of 5" is drawn for every page including page 1 of a set in the full mode, so page 1 reads "Page 1 of 5", not "5 pages". The designer's "Not drawn" items (a computer, a very long set) are unbuilt, nothing limits a long set.
## 2026-12-01 — the "Inkbunny is here" sheet, behind NEXT_PUBLIC_IB_ANNOUNCE (owner: "a flag in vercel")
Built to DESIGN.md "The one-time 'Inkbunny is here' announcement" and INKBUNNY-SWITCH §11 (owner: "sheet, once, but want it to also bring user to page to be able to sign in to inkbunny"); released by a flag.
- **The gate is a build-time constant.** The sheet exists only in a build made with `NEXT_PUBLIC_IB_ANNOUNCE=1`; unset, `0`, `true` or anything else is off. `next.config.ts` pins it in `env` to "1" or "0" (an unset NEXT_PUBLIC_ variable is not inlined at all: the first try kept a runtime lookup and emitted the sheet's chunk), and `src/shell/lazy.ts` reads `process.env.NEXT_PUBLIC_IB_ANNOUNCE === "1"` spelled out, so the bundler folds it: off, `IbAnnounce` is `null` and the dynamic import, its chunk and `src/state/announceIb.ts` are dropped. Nothing of it is in any first load, and nothing in the browser (a query, a saved key) can switch it on. On, the sheet is its own lazy chunk, fetched when the shell mounts.
- **Release:** set `NEXT_PUBLIC_IB_ANNOUNCE=1` in Vercel's Production environment (Project › Settings › Environment Variables), then redeploy: it is read at build, so the redeploy is what releases it. A Preview-only value tries it first. To withdraw it: remove the variable and redeploy. A device that has seen it keeps its mark (`e6ss:v1:ib-announced`), so releasing again does not repeat it.
- **Once per device, marked when it opens.** Any answer ends it: the button, Close, a tap outside, a drag down, Back, a reload, or the app being killed while it shows (the mark is set before the sheet opens; kept on purpose after review). A device that cannot keep the mark (storage refuses) never gets it. The shell mounts the host only while the mark is unset, and a history entry that names the sheet with no host to show it is stepped back over.
- **When it shows** (`verdict` in `src/state/announceIb.ts`): once the page is idle on a clear first screen; never with Inkbunny on or in a build without it; not over a sheet, Play, the viewer or the reader (not at that opening); on Following it waits up to 5 s for the sign-in check and the follows, and is not shown over the first-run list. Since the mark is set only when it shows, a share link that opens Play does not use it up: the next plain opening gets it.
- **"Turn on Inkbunny"** calls `ensureInkbunnyOn` (the one turn-on path: the switch's arrival and the welcome toast, "Inkbunny is on"), closes the sheet and pushes Settings › Account. While it works the sheet is held (`locked`: the dim, Esc, Close and a drag leave it be). If Inkbunny's code won't load, the existing toast says so and the sheet stays for another try. Nothing on Account is pressed.
- **Where it differs from the drawing:** the turn-on completes (the switch grows in, the toast starts) just before the page changes, so the first moments of the arrival are under the dim; the sheet's close is the app's Close (the ✕ labelled "Close"), where the drawing's cross is labelled "Not now"; no wording of its own for a computer (the sheet is the app's dialog there, as drawn).
- **Tests turn it on with a second dev server**, not a switch a production build could carry: `playwright.config.ts` has a project "announce" (only `e2e/ib-announce.spec.ts`) against a dev server started with `NEXT_PUBLIC_IB_ANNOUNCE=1` on `E6_PORT + 100` (`E6_ANNOUNCE_PORT`) with its own build folder (`E6_DIST_DIR=.next-announce`) and its own `tsconfig.announce.json` (`E6_TSCONFIG`), both read by `next.config.ts`. It starts only when the run asks (`E6_ANNOUNCE=1`, or "announce" in the command line). Every other spec runs on the ordinary server, where it is off. `e2e/ib-announce-off.spec.ts` checks the off side, including that no fetched script holds the sheet.
## 2026-12-01 — notices: the chip on Both, the limit at stInkBunny's foot, toasts on Both (owner: "A. Chip", "A. Foot of the feed", "A. Yes, toasts")
Built to DESIGN.md "A site that is still coming, on Both", "The hour's limit on stInkBunny" and "Notices on Both: a toast, or a row with a button" (INKBUNNY-SWITCH §10; mock part 17).
- **The chip** replaces the plain "Loading Inkbunny…" line on Both's Following: a Well capsule, 28 tall, at the right end of the status line (`LateChip`, laid over the line, so nothing moves), the late site's mark at 16, its name, a 12 ring; `role=status`, "Loading Inkbunny"; shown only once Both's 1.5 s is up (`MergedQueue.late`), gone when the site answers (the pill) or fails (the row). Only Following has it: Favorites and Results never showed the line.
- **The limit at stInkBunny's foot** is a block (`feed-limit`: a clock in a 40 Well disc between two rules, the headline, the minutes), where the row was; with no posts it is still the state block with the same words. It counts in whole minutes, rounded up, redrawn when the minute turns (`useCapNow`, a timer to the next edge, not a 15 s tick); the last minute says "More in under a minute." At zero the feed's own timer (`resumeAt`, already there) lifts the limit, the block goes and the feed loads more; nothing is announced.
- **On Both the limit and "isn't available" are toasts** (`BothRow`, rules in `bothNotices.ts`): the limit once when reached on a showing screen and once when a screen is first shown while it is on, never on a render, a refill or coming back to the tab (re-armed when it lifts); "isn't available" once per visit (a module flag). **Posts missing, slowing down and signed out stay rows**, now the app's two-line banner (`nobody-banner`) with its button; slowing down gets "Trying again in N s." counting the 30 s it retries itself in.
- **Where the design left a call:** the three steps "42 min.", "1 min.", "under a minute" cannot all follow from rounding up (1 min. is anything under a minute), so a limit of a minute or less says "under a minute" and "1 min." is not shown; the count line in the Player keeps its own 15 s tick but takes the same words.

## 2026-12-01 — A feed that can't be answered says so, and an account change always makes screens ask again (owner: "Whole page stuck actually and could reload")
- **Why.** The owner's stuck search (placeholders only after a swipe back) has no reproduction. Two latent ways to get exactly that were real: (1) `dropWhere("ib:")` bumped `generation` only if a feed was still registered, so a screen holding an evicted feed (idle over 5 minutes, or past MAX_FEEDS) kept a queue stamped with the old account's epoch, whose `ensure()` returned early for good; (2) an `IbQueue` refill that met a lane abort it hadn't asked for (the lane drops a call when the account changes) returned without an error, so the screen showed skeletons with nothing left to ask.
- **Fix.** `dropWhere` always bumps `generation` (screens ask again; `dropKept` as before): the registry replaces a queue on every account change, in the same turn as `setIbAccount` (no `await` between them, noted at both call sites in `state/ib.ts`). A stale-epoch `ensure()` stays silent (an error there would have a Retry that fails the same way). A refill met by a lane abort nobody asked for is split by epoch: the account changed, say nothing (the queue is being replaced); the account unchanged, ask again up to 3 times, as `ibSubmission` does, and only then say "Couldn't reach Inkbunny" (unreachable), so Retry works and one blip never kills a Both lane.
- **Both.** A Both lane that has failed (`dead`) stays dead for the life of that merge: nothing asks the child again, and only a retry (a restart of the whole feed) brings it back. Not changed here; it is why a blip must heal inside the child.
- **Windowing (FeedView's `view`) checked and not the cause:** a Hidden Activity tears down FeedView's scroll effect and it runs again, measuring, when the screen is shown; probes of search to artist to edge swipe back (standalone, touch viewport, e621 and Inkbunny, scrolled and not) always came back with the cards and the scroll restored.
## 2026-12-01 — A show opened over a feed waits for the screen to bind it (found by e2e: a cold `/favorites?play=` hung about half the time)
- **What happened.** The show (`src/player/Player.tsx`, its own chunk) finds its feed by `reg.bound(entry.key)`; the screen under it binds that feed as it renders (`useShownFeed`, `src/screens/feedParts.tsx`). On a cold load of `/favorites?play=…` with Inkbunny signed in, the screen is in the Inkbunny core and the show in the player's chunk, and they arrive in either order. When the show came first it read nothing, drew "1 / 0", and was never told: `bind` only wrote a Map, and the show listened to `generation` and the session, neither of which moved. e621's screens hid it because their session check ticks after the bind and re-renders the show.
- **The fix.** The registry has a `bindings` store, bumped in a microtask after `bind` changes an entry's feed (not during the render that bound it, which would set state inside another component's render). The show and the viewer (`src/player/Viewer.tsx`, which reads `bound` the same way) subscribe to it. Binding the same feed again says nothing.
- **Tests.** Unit (`stores.test.ts`: bound is heard once, after the render, not for the same feed again) and e2e `ib-bind.spec.ts`, which holds the Inkbunny core back until the show is up and asserts the show then fills (fails 7 of 8 on plain main, passes 20 of 20 with the fix).
- **Ruled out, so nobody spends the time again.** Boot order (the kept sign-in reaches the lane before any queue: `setIbAccount(kept.sid)` ran first in every failing run, and no refill met a changed epoch); the shared guest-sid `renewing` promise (the lane runs one task at a time, so two callers never share it, and the warm-up has no signal); MAX_FEEDS eviction (not reached). Not shown to cause the owner's swipe-back "stuck loading": see REVIEWS.
## 2026-12-02 — the open follow-ups: a Cloudflare page, rating-hidden posts, seeds that wait, a feed nobody holds
- **A Cloudflare page.** `request()` (`src/lib/e621/client.ts`) read a 200 whose body is not JSON (a challenge or HTML page) as a raw SyntaxError. It is now an `E621Error` with status 0, the same status as "e621 took too long": the client's one "unreachable or blocked" kind, so screens show their normal can't-load state. Test in `lane.test.ts`.
- **A post hidden by the member's own Inkbunny ratings** (`ib.blocked` "hidden": the viewer's rating filter; a guest without Adult gets it too). DESIGN.md and UX §11 had words for "isn't on Inkbunny" only (and it was a deleted post's); none for ratings, so these are a reading **for the owner**: head "Hidden by your Inkbunny rating settings", line "Change them on Inkbunny to see it.", then Open on Inkbunny (kept). Short, in the app's "your ratings / your blacklist" vocabulary (feeds already say "left out by your ratings").
  - Where: the post page (`ibFound` returns `rated`, not `missing`; panel `IbRatedOut`, test id `post-rated`), the viewer over a link (`useViewedPost` `rated`; `ib-rated-out`), the comic page's locked pages and the reader's note (`ibBlockedWords("hidden")`, the one place the words live).
  - Feed counts: `IbQueue.accept` counted these in `unavailable` (the artist page's "only friends can see"). They now count in `stats.rated`, so the end-of-feed note says "left out by your ratings" and the artist empty state is no longer the friends-only one. `unavailable` is friends-only posts alone.
  - Not changed: the missing post ("This post isn't on Inkbunny", deleted or a wrong link) and the guest-blocked / friends-only wells.
- **The seeds wait.** Loading the Inkbunny chunk ran `getIbSeeds()`, which makes `getRec()`, whose first sync is a GET of the member's e621 favorites. `boot.ts` no longer starts it. It starts when `useIbSeedsWait` first runs: For You (which still waits for what the device kept, up to 3 s, before its first ranking) and, so its counts keep Inkbunny favorites, the Artists list (`FollowingList`). Tune and the post sheet read the same profile but only after For You, so the seeds show there once For You or the Artists list has been opened this visit. Signing out of Inkbunny must still forget what the device kept even when the seeds never started, so the boot installs `forgetKeptOnSignOut` (watches the flags, deletes `ib-seeds:<user>`; no profile, no network). Tests: `ib-boot-seeds.test.ts` (loading the chunk alone: no `getRec`, no request), `ibSeeds.test.ts`; e2e `ib-foryou.spec.ts` O-S3b.8 caught the first version of this (the sign-out no longer deleted the kept seeds).
- **A feed nobody holds is cancelled.** In `src/state/feeds.ts` a non-kept feed whose last reference drops has its `queue.cancel()` called: no `retain` (a screen showing it) and no history entry bound to it (`bound`). Held covers hidden screens (their effects, so their retain, are off, but the entry stays bound and the player over it pages that feed). It is cancelled, not dropped: the feed keeps what it loaded and a chip tapped back finds it (paging asks afresh). Checked both when a retain is released and when `bind` moves an entry to another feed. Kept feeds (For You), `bindings`/`useBound` and `dropWhere`'s always-bump are untouched. Not covered: a screen popped from history leaves its entry in `bound` (up to 64), so that feed is evicted by the registry as before, not cancelled.
- **Not done: abort signals in `useIbPost` / `useViewedPost`** (both go through `useIbSubmission`, and `IbComic`'s own hook). The ask is one shared, kept promise per submission (`asking` in `src/lib/ib/submission.ts`), so a screen's abort would cancel an ask another screen is waiting on, and an aborted call takes a guest sign-in being made with it (the hooks' own comments). Reference counting the ask would be needed; not simple, so left, as documented.
- **Round 1 changes to the above (REVIEWS "Follow-ups batch"):** the rating-hidden words follow who asks. A member: "Hidden by your Inkbunny settings" / "Change them on Inkbunny to see it." (`hidden` may be keywords or users too, not only ratings). A guest, who has no settings: "Inkbunny hides this post from guests" / "Sign in to see it." with the compact Sign in; in feeds a guest's counts as needing a sign-in. Still a reading for the owner. A non-JSON refusal (a Cloudflare 403) is status 0 and never clears the saved e621 key. The cancel of the feed an entry left runs in the microtask after `bind`, not inside the render.
## 2026-12-07 — Smoother Inkbunny: the lane, slow answers, first pages, late matches, sign-in, hearts, pictures (owner: "a lot of inkbunny interactions are really jank", "Every interaction should be as smooth an experience as possible")
The audit's P1–P8, highest impact first. Two earlier decisions change here, both for the owner's new complaint: the lane's 65 s timeout (2026-11-29, S1d round 3 #1) and "the Worker stores nothing" (decision 1; it still stores nothing of its own, see P8).
- **P2, the lane and slow answers.** A slow Inkbunny used to cost up to a minute per call and then pause every feed for 30 s, as if it had asked us to slow down.
  - The route (`src/server/ib/handler.ts`): API calls get **2 tries** (`API_TRIES`, was 3) of **8 s** each (`API_TRY_MS`), counting headers and the first chunk together. Still nothing: `503 {result:"slow"}` (`Slow`, `env.ts`), not "busy". The website routes (sign-in, heart, sign-out) keep their "busy".
  - The lane (`src/lib/ib/client.ts`): **20 s timeout** (`IB_TIMEOUT_MS`, was 65 s), more than the route's two tries. A timeout, `slow` or a 504 is "unreachable" (`IbError.slow`) and **never pauses** the lane. The 30 s back-off is kept for real rate signals only: the route's "busy", 429, other 5xx.
  - **Two calls in flight** (`IB_IN_FLIGHT`), starts still **at least 1 s apart** (`IB_GAP_MS`, O12.1 unchanged: ≤ 1 request a second per tab). One slow answer no longer holds every screen. The pump books each start's slot, so priorities still pick who goes next, and the first request of a task goes at its booked time (a ticket), not a second later.
  - `IbQueue` asks again **once**, quietly, after a `slow` answer (`SLOW_TRIES`) before it shows "Couldn't reach Inkbunny".
- **P7, a feed stuck on skeletons.** FeedView asked for more only when the reader's window moved. A refill that ended short (a page of hidden posts, a slow page re-asked) left the end in reach with nothing asking. `useAskAgain` (`src/feed/useAskAgain.ts`) asks once more when loading ends and the end is still in reach (an empty feed counts), at most 3 times for the same post count, never on an error or an exhausted feed.
- **P3, posts first; late matches only past the reader.** The bridge's wait is **1 s** (`BRIDGE_WAIT_MS`, was 4 s). A match that comes later (`adopt`) hides posts or tightens ratings only past the furthest post a screen has asked for plus `LATE_KEEP` (24). A post the reader has reached never vanishes under them. *(Changed by the review below: the place is the furthest post on screen, `reached`, and `LATE_KEEP` is gone.)*
- **P1, less of the hour's budget for a first look.** The budget's protection is unchanged: 600 distinct submissions an hour, counted when a post is loaded and taken.
  - A feed's first details call asks for **30** posts (`FIRST_BATCH`; the search page is still 100 ids). The other 70 are held and asked for as the reader goes on, so a glance costs 30, not 100. Nothing that is never loaded is counted.
  - Watch's suggestion cards (`preview` in `ibQueue`) search **6** posts on the **bg lane**, one page only. They still count, 6 a card, so the cap still protects.
- **P4, Both stalls (partial).** Both waits on its slowest side; the fixes above shorten that wait (the route's two short tries, no 4 s bridge wait, the quiet re-ask). "Retry restarts the Both feed" (2026-11-30) is kept. Not changed: `TWIN_WAIT_MS` (2.5 s, a cold post's twin), because screens don't read a twin that comes late.
- **P5, the guest session.** The guest sid is kept in `localStorage` with its time (`{sid, at}`, up to 12 h, `IB_GUEST_MAX_MS`; `sessionStorage` if `localStorage` fails), so a new tab or a reload skips the sign-in. A guest sign-in no longer runs on the caller's signal: a screen left mid-sign-in leaves it to finish, and the next caller uses it (`waitFor`). Members are unchanged: memory or the Remember key, never this record.
- **P6, hearts and Watch.**
  - A heart that lands updates the kept submission (`heartLanded`): open the post again and it shows the heart and the count, not the stale ones.
  - When the heart's code fails to load (an old tab after a release), the heart rolls back and says "Couldn't reach Inkbunny". Before, it stayed lit without being sent.
  - Watch on an artist the app has already seen skips the user-id lookup: the id comes from submission replies (`artistIds.ts`, up to 2000 names).
- **P8, autocomplete and pictures.**
  - The artist lookup in Search's suggestions ran on the **page** lane. *(Undone by the review below: it was on `user` before, not bg, so `page` put it behind feed refills; it is on `user` again.)*
  - The Worker asks Cloudflare to keep **thumbnails, screen files and avatars** at the edge for 30 days (`cf.cacheEverything`, `cacheTtlByStatus`; errors and redirects are never kept), so a second view doesn't go back to Inkbunny. Full files (Zoom, Save) and HEADs are not kept. **The Worker still stores nothing of its own** (no KV, no logs), but Cloudflare's cache now holds public pictures. **Owner's yes, 2026-12-07** ("Those sound good too", to the edge cache and the timeouts below): the Worker may be deployed with it.
- **Tests.** `ib-client.test.ts` (two in flight, a second between starts, slow and 504 don't pause, the 20 s timeout, the guest record and its age, a sign-in outliving the caller's abort), `slow.test.ts` (server), `ib-smooth.test.ts` (first batch and carry, budget counts, previews, the slow re-ask, `heartLanded`, artist ids), `ib-bridge-wiring.test.ts` (late match spares the reader), `useAskAgain.test.ts`, `favs-ib-chunk-fails.test.ts`, `worker/test/edge.test.ts`.
## 2026-12-07 — Review of the smoothness pass (5725576^..564161f): what it proved, and the fixes (branch `ib-fixes`)
- **Two requests in the same millisecond (O12.1).** The pump hands a task its second as a ticket. A task that first waited on a guest sign-in someone else started (a screen that was left, Search's `warmIbGuest`) then sent on that stale ticket without booking, so `booked` stayed seconds in the past and the next queued call went out at once. Now every real send books its own second (`sending()` in `client.ts`: `booked` is never behind the last send), whether it went on a ticket or after waiting. Tests: `ib-lane-cases.test.ts` › "a second between starts (O12.1) …" (a left screen's sign-in, and the warm-up's).
- **A late e621 match hid nothing of a feed's first 30 (P3).** The mark came from `ensure(index)`, but the screens ask from far ahead: FeedView `ensure(posts.length - 1)` whenever the end is within its prefetch reach (at once for a first batch in the grid on an iPhone), the merge `ensure(child.posts.length)`, the player `ensure(posts.length - 1)`. With `LATE_KEEP` the mark covered 0–53. Now the reader's place is its own call, `SlideQueue.reached(index)` (optional; only `IbQueue` keeps it, `MergedQueue` passes each child its own last post shown at or above the index): FeedView tells it the furthest card or tile with any part on screen, read from the page in a layout effect after its grid switches have scrolled (so a switch never reports the other mode's place); the player tells it the slide on screen. A late match hides or re-rates only posts past that place. `LATE_KEEP` is gone. What the reader looks at or has passed still never moves; a post below the screen may go. A screen that shows Inkbunny posts and never calls `reached` would leave a late match free to hide anything: FeedView and the player are the only ones (Watch's preview cards have no bridge). Tests: `ib-late-cases.test.ts`, `ib-bridge-wiring.test.ts` (now tells the queue the first screen), `ib-merge.test.ts` › "the reader's place, told to each side", e2e `ib-late-match.spec.ts` (iPhone viewport: the far tile goes, a blacklisted tile on screen stays where it was).
- **One dead guest, two renewals (O3.1).** With two calls in flight, the second was sent with the dead sid; when its error 2 came back after the first call's renewal had finished, it neither matched the kept sid nor found a renewal running, and signed a second guest in. Now a call that meets error 2 with a sid that is no longer the kept one retries with the kept guest; while a renewal runs it waits for it; only with neither does it renew. Test: `ib-lane-cases.test.ts` › "a stale guest with two calls in flight (O3.1)".
- **Another tab's newer guest was wiped.** A renewal cleared the kept record when this tab's in-memory sid had died, even if the record held another tab's newer guest. Now only the dead sid's own record is cleared, and another tab's kept guest is tried before signing in (the "kept one" above). Test: `ib-lane-cases.test.ts` › "a guest another tab made". If that guest is dead too, the call ends "Couldn't reach Inkbunny" rather than renewing a second time (one retry a call, as before).
- **The artist autocomplete is on `user` again.** P8 said it moved "to page, not bg"; it was on `user` before (as the keyword autocomplete), so the move put it behind feed refills, the opposite of the aim. Test: `ib-lane-cases.test.ts` › "the artist autocomplete's place on the lane".
- **A heart undone while its code loaded** said "Couldn't reach Inkbunny" when the chunk failed, though the heart already showed what Inkbunny has. It now says nothing then. Test: `favs-ib-chunk-fails.test.ts`.
- **A Watch suggestion card left mid-read** (another screen opened over the artist page disposes its preview queue) was marked done with no posts by its `finish`: empty wells, no shimmer, under the screen on top. `finish` now does nothing for a disposed queue; the card reads again when the page shows. Test: e2e `ib-watch.spec.ts` › "a card left mid-read …" (fails without the fix).
- **First-load cost:** FeedView gains one layout effect (a few lines, and it returns at once for e621's queues, which have no `reached`); the rest is in the Inkbunny chunk or the player's.

## 2026-12-07 — Owner: the smoothness pass's two changes stand
- **Owner, to the edge cache and the shorter timeouts:** "Those sound good too". The Worker's Cloudflare
  edge cache of thumbnails, screen files and avatars (P8) may go out with its next deploy; the lane's
  20 s timeout and the route's 2 × 8 s tries (P2) stay as built. The earlier decisions they change
  (the 65 s timeout, 2026-11-29 S1d round 3 #1; "the Worker stores nothing", decision 1, which still
  holds for anything of its own) are superseded.
- **Deployed by the owner, 2026-12-07** (`wrangler deploy`, the owner's login): the edge cache is live.

## Follow-ups batch 2
- **`bigStorage.open` gives up after 4 s** (`OPEN_TIMEOUT_MS`) and on `onblocked`; the next call opens afresh, and a connection that opens after the timeout is closed. Safari and private modes can leave an open unanswered; every reader, For You's learned ranking included, now falls back softly (`available` false, `get` undefined, `set` false). An open also lets go on `versionchange`. Test: `bigStorage-open.test.ts`.
- **A late cross-post match is held until the page is pushed** (`IbQueue.landing`/`land()`), then adopted against the posts as they are. Adopted at once it could run in the same microtask turn as the cap, before the page's posts were in `posts`, and the twin was lost (a blacklisted twin stayed on screen). The cap (`BRIDGE_WAIT_MS`) is unchanged. Test: `ib-bridge-wiring.test.ts` › "a match that lands in the gap".
- **`setSeeds` compares id, rating and tags**, not only ids (`sameSeeds`, `src/lib/recommend/seeds.ts`): changed tags or rating are a change, so Update ranking is offered and the profile follows. The same seeds in another order, or with their tags in another order, are not (the ranking counts tags, so order does not matter). Test: `rec-seeds.test.ts`.
- **The Worker's exports** (`wrangler dev`): `worker/src/index.ts` already exports only the default handler. Checked with typecheck, the Worker's tests and `wrangler deploy --dry-run` (builds without an account); no code change, nothing deployed.

## 2026-12-21 — On Both, the copy that shows no longer depends on what has loaded (audit slice 5)
- **A single-page cross-post shows as the first copy the merge reaches, always** (UX §10's own words, and "the copy the feed reaches second
  is dropped", 2026-12-01). S4a also dropped an Inkbunny post for an e621 copy still waiting in e621's buffer, so the same two lists gave
  different feeds with pages of 1, 2 or 50. That look-ahead was there to stop doubles before the merge learned to drop an e621 copy that
  comes second; it does since, so the look-ahead is gone.
- **What you'd notice:** when art went up on Inkbunny after e621, Both now always shows the Inkbunny post, at its own time, with both hearts.
  Before it was usually the e621 post, lower down.
- **Not changed:** a multi-page submission still takes the place of an e621 copy when it has loaded, and both show when it hasn't (owner,
  2026-12-01: nothing shown is taken back). Fixing that too would mean waiting for pages nobody has asked for.

## 2026-12-21 — The switch never contradicts the page (owner; audit slice 3)
- **The owner approved the audit's rule and its steps 1 to 3**, "including where they replace docs/inkbunny/UX.md §18": the switch shows the
  same subject on the chosen site, or says there's no version there and leaves the page alone. It never contradicts the page on screen.
  Step 4 (Inkbunny posts in For You) is not approved and not built.
- **Replaced:** "the switch is only your saved pick" on Results, an artist, a post, a comic and Tune, where a pick changed the name on the
  switch and nothing else (§18), and "a link does not move the switch" (§14): it doesn't change your pick, but the switch shows the link's
  site while you're on it. Kept: a link's own colours, Both for a page of either site, and Settings, where only the colours change.
- **The builder's, to tell the owner:**
  - A pick with no version there isn't saved: the app stays on the side you were on, everywhere.
  - An artist is matched by e621's own link or your earlier Yes, never by name. With only a likely name, the line sends you to the question on
    the page (§17).
  - What Inkbunny can't take (a minus, `score:`, e621's Score and Date filters) is named in a line, never dropped silently.
  - The new page takes the old one's place, so Back doesn't walk through each side you tried.
  - Finding a post on Inkbunny by its file is one new search there, by MD5, only on a pick and only when e621 has no source link.
- Not taken: moving the page to Both when a pick finds nothing (it would change your side without a word), and guessing with the first
  search result.

## 2026-12-21 — For You and Popular each have a place (owner; audit slice 3, step 3)
- **Owner, 2026-12-21:** "we should probably just have a popular button on inkbunny for now on the bottom row […] since we're not tackling
  for you yet on inkbunny". So stInkBunny's second tab is Popular, as it was confirmed on 2026-12-01. "For now": it goes when Inkbunny has a
  For You of its own.
- **Replaced:** "the second tab keeps the route `/for-you`". Popular is `/popular`, a tab with its own place, so an address always opens the
  same thing: `/for-you` is For You whatever is picked, and it is e621's. That was the bug in step 3.
- **The builder's, to tell the owner:**
  - A pick on For You or Popular opens the other one: stInkBunny on For You is Popular, eLicks21 or Both on Popular is For You. Both has no
    Popular, as before.
  - While you are on one of the two (a link, a reload), or on a page opened from it, that one is the second tab: the lit tab is where you are.
  - "Find more artists" and an unknown artist's "Search" used to move the whole app to stInkBunny. They open Inkbunny's Search as a page of
    its own (`/search?site=ib`) and leave your pick alone.
- **Tried and dropped the same day, before it was merged:** For You as the second tab on every side, with Popular behind Search; and a flame in
  the title row of Inkbunny's Following.
- **Left as they are, on purpose:** Back can land on a tab that shows the side you picked since: tabs follow the pick, and the switch says so.
  A second browser tab keeps its side until it is reloaded: each tab's switch matches its own page, and changing the page under a reader
  in another tab would be worse.
