# Inkbunny: UX

Draft v7, 2026-11-30 (Phase 3, after review rounds 1–4 and the owner's OK). The new and changed screens, every state. Reuses the v6
parts in DESIGN.md (post panel, chips, sheets, list rows, the state block, toasts); **no new
components**. Inkbunny-only views wear Inkbunny's colours on those same parts (§14; owner, 2026-11-30).
Engineering references are to `ENGINEERING.md` §n. Wireframes are ASCII here; the owner sees them as a
published page before Phase 4.

## 0. Rules for the whole feature

1. **Off means no Inkbunny content.** Until Inkbunny is turned on in Settings › Sources, the only
   trace is the Sources row (value "e621") and its off switch; no Inkbunny code loads. An Inkbunny link
   someone shares still opens (§13). Where Inkbunny isn't set up at all (production before launch),
   there is no Sources row either.
2. **Inkbunny views look like Inkbunny.** A screen showing only Inkbunny wears the Inkbunny theme
   (§14): the same components, Inkbunny's greys and green in place of e621's navies and gold, across
   the whole screen, tab bar included. The theme comes from the site switch (§18) or a link's own site,
   never from how you got there. Both is navy and gold.
3. **Which site, quietly, always.** Once Inkbunny is on, every post says where it's from in the post
   panel's footnote line, muted, right after any New or Updated badge: "**Inkbunny** · 2h ago · #3812345" or "**e621** · 2h ago ·
   #4512345", and a cross-post adds "· Also on Inkbunny" (or "· Also on e621") after the id. Inkbunny artists also wear their real avatar (a 36 photo disc in the mark's place) where
   e621 artists wear their Bends mark. With only e621 on, the footnote is unchanged.
4. **One site per search.** Search has a site switch (segmented, "e621 · Inkbunny") only when both are
   on. Following and Favorites get a site chip; when it shows, and with which choices, is §16's table
   alone (PLAN §4).
5. **Honest about Inkbunny** (principle 3): when it's busy or off, blocks guests, or asks for a robot check,
   say so in plain words and offer "Open on Inkbunny".
6. **The password passes through, once.** The sign-in sheet says so in one line (decision 3). Since
   Q8 it passes through this app's own server (Vercel). User-facing copy never says "Worker".

## 1. Settings › Sources (new row and page)

Settings root gains one row in the main group, after Content: icon well (layers glyph), "Sources",
value "e621" / "e621, Inkbunny", line "Inkbunny is on" / "Inkbunny is off". The page:

```
  ‹  Sources
  Sites
  ┌ e621                Always on ┐   a plain row, no switch (For You and the bridge need it)
  ┌ Inkbunny                  [off]┐
  └ Inkbunny is a separate art site. Its posts come through this app. e621 stays on: For You needs it. ┘
  Inkbunny sign-in            (only while Inkbunny is on)
  ┌ Inkbunny sign-in   someone / Not signed in   Account › ┐   opens Settings › Account
```

The sign-in itself is on **Settings › Account** (owner, 2026-12-01: "A. One list"; DESIGN.md "Account holds
both sign-ins"): one 60-tall row for each site, e621 then Inkbunny, each with its side's mark in the 32 well,
the name, a muted line ("e621 · 42 follows", "Inkbunny") and a small raised Sign out, which asks in the titled
sheet "Sign out of Inkbunny?" / "Your e621 sign-in stays." (or "You can sign in again at any time.") with one wide
Sign out. A signed-out site is a row "Sign in to Inkbunny" / "Inbox, favorites and hearts" with a small raised
(never gold) Sign in. Sources shows the two sites with the sides' marks, "Always on", the switch and its notes.

- Turning Inkbunny on loads the Inkbunny chunk (a 200 ms busy dot on the switch), then shows the account
  group. Turning it off hides Inkbunny everywhere; a signed-in Inkbunny account stays signed in (off is
  not sign-out): its row on Account stays, "Inkbunny is off · still signed in", and Sources keeps the footnote
  "Turning Inkbunny off doesn't sign you out."
- **Inkbunny's sign-in is on the Account page, with e621's** (owner, 2026-12-01; it was its own row on Sources,
  Q3, 2026-11-29). Sources keeps one row, "Inkbunny sign-in", while Inkbunny is on.
- **Turning Inkbunny on fails** (offline, or its code doesn't load): the switch slides back off and a
  footnote under it says "Couldn't load Inkbunny. Check your connection and try again."
- **Turning Inkbunny off** while a chip or Search was on Inkbunny: those fall back to e621 the next
  time they show, with no toast (the switch you just turned explains it).
- **Signed in but hearts can't work** (Reading only: the website refused the sign-in, asked for a robot
  check, or changed shape; or this site's server can't keep a website session, `off` on hearts): the account row reads
  "Inkbunny · Reading only" on Account and a row under the group, "Sign in to Inkbunny again" / "Until then, hearts open Inkbunny", opens the
  sign-in sheet (the website sign-in needs the password, which is never kept). Reading only lasts while
  there's no website session, so it survives a reload and a new visit until a sign-in gets one.
- Inkbunny not set up on this site (`NEXT_PUBLIC_IB_WORKER` unset, as in production before launch):
  there's no Sources row in Settings at all.

| State | Shows |
|---|---|
| Off | the e621 row and the Inkbunny switch; no "Inkbunny sign-in" row. On Account: no Inkbunny row, except when still signed in ("Inkbunny is off · still signed in") |
| On, guest | "Inkbunny sign-in" / "Not signed in" / Account; on Account a "Sign in to Inkbunny" row; Inkbunny feeds browse as guest |
| On, signed in | "Inkbunny sign-in" / the name; on Account the Inkbunny row with Sign out (asks in a sheet: "Sign out of Inkbunny? Your e621 sign-in stays.") |
| Inkbunny slow or off (429, busy, off) | after a turn-on, sign-in or feed got that answer this visit (the page itself asks nothing): footnote under the switch, "Inkbunny asked us to slow down" or "Inkbunny isn't available right now". Switch still works |

## 2. Inkbunny sign-in sheet

A titled sheet (DESIGN "Sheets with a title"): "Sign in to Inkbunny".

```
  Sign in to Inkbunny                         ✕
  First turn on "Enable API Access" in your Inkbunny account settings ↗
  Username  [               ]
  Password  [ ••••••••      ]   (type=password, show/hide eye)
  🛡 Your password goes to Inkbunny through this app's server, once, and isn't kept.
  [ Remember on this device ]  (a switch; starts as the e621 sign-in's Remember)
  [          Sign in          ]   gold
```

- Fetches, never a form post: API login, then the website login (ENGINEERING §2). The button shows
  the busy dots; the sheet can't be dismissed by a drag while it's busy. Inkbunny slows repeated
  sign-ins (up to ~18 s seen live), so after 5 s a muted line under the button says "Inkbunny can take
  a little while to sign in."
- **Errors** sit under the fields in the field-error style:
  - error 0: "Inkbunny didn't accept that. Check the password, that Enable API Access is on, and that
    Allowed IP Range is off (this app's server can't use one)."
  - website refused but API ok: signed in for reading, **Reading only** (§1, §9); the sheet closes with
    one toast, "Signed in. Inkbunny's website didn't accept the sign-in, so hearts open Inkbunny until
    you sign in again."
  - **robot check**: the same, with "Signed in. Inkbunny asked for a robot check, which this app doesn't
    get past, so hearts open Inkbunny until you sign in again."
  - The two other Reading only causes, met at sign-in or at a heart: Inkbunny's site changed shape →
    "Inkbunny's website changed, so hearts open Inkbunny for now." This server can't keep a website
    session (`off` on hearts) → "Favoriting from this app is off for now, so hearts open Inkbunny."
  - A sign-in started from a heart's toast that ends in Reading only: the Reading only toast shows and the
    heart isn't done.
  - busy (429, busy): "Inkbunny asked us to slow down. Try again in a minute." (the one busy string
    everywhere; feeds say "Inkbunny asked us to slow down" with their own retry)
  - offline / unreachable: "Can't reach Inkbunny right now." + Try again.
- Success: sheet closes, toast "Signed in to Inkbunny as someone", Following gains the Inkbunny feed.
- **Sign-in sheets always wear their own site's theme**, with the site named in the title, wherever they
  open (credentials are where site identity matters most, PRODUCT principle 4). The e621 sign-in sheet is
  e621-themed even over an Inkbunny screen. Every other sheet takes the theme of the screen under it.
- One toast after sign-in: "Signed in to Inkbunny as someone", or one of the two Reading only toasts
  above. A sign-in started from a heart's toast also does that heart, with no second toast (§9).
- **Remember off**: the Inkbunny sign-in lives in this tab's memory only, as e621's does; a reload
  signs you out of Inkbunny (Account shows "Sign in to Inkbunny", no Reading only).

## 3. Inkbunny artist page `/ib-artist/<name>`

The e621 artist page's layout (DESIGN "Artist page"): back, the artist's **real avatar** (72) instead
of the Bends mark, name, a muted line "Inkbunny · 1.2k submissions", then a segmented control
**Gallery · Scraps · Favorites**, then the feed (cards or grid, the usual chips: Media ▾, order ▾ with
Newest / Popular). Play floats as usual.

- ⋯ (top right): "Open on Inkbunny ↗", "Copy link".
- Signed in with a website session (owner-locked 2026-12-01, DESIGN.md "Watch on an Inkbunny artist's
  page"): the wide 44 button as e621's Follow, "Watch" / "✓ Watching". A watch shows at once, with the toast
  "Watching <name>" and Undo; after it, "Inkbunny suggests" opens under the button as artist cards with
  previews (Hide closes it). Watching asks first ("Unwatch <name>?"). Failures put it back and say why.
- Signed in for reading only (no website session): a quiet pill under the name where e621's Follow pill
  sits, "Watch on Inkbunny ↗" (opens their Inkbunny page). Already watched: no pill, and the muted line
  adds "· You watch them".
- Avatars: Inkbunny's own; a missing one, or one of an artist the blacklist hides, falls back to the
  Bends mark.
- From a post's artist name or mark on an Inkbunny post → this page (never the e621 artist page).
- **States:** loading (skeleton cards); no submissions ("Nothing here yet" · "someone hasn't posted any
  Scraps."); guest-blocked artist ("This artist hides their work from guests" · "Sign in to Inkbunny to
  see it." · Sign in (gold) · Open on Inkbunny (quiet)); user not found ("No Inkbunny artist called
  'x'"); busy, unreachable or off: the §12 states.

## 4. Favorites by name (anyone's)

Reached from an artist page's **Favorites** segment, and from Search › Inkbunny "Favorites of <name>"
suggestion. Ordered by when they were favorited. Same feed states as §3.

## 5. Popular and Search (Inkbunny)

- **Search follows the site switch (§18, S5, S6):** eLicks21 is e621's Search, stInkBunny is Inkbunny's, and **Both is one box for both
  sites** (S6, owner-locked 2026-12-01; the next bullet). Search no longer asks which site on Both; the old `search-site` question is
  gone. With Inkbunny on, the field wears the side's mark (20 wide) where the magnifier was, on Search itself (not in Results'
  edit sheet), and its empty words are "Search tags" · "Search keywords" · "Search both"; with Inkbunny off it has its magnifier.
  On Inkbunny
  the field takes **keywords** (spaces allowed; autocomplete from `api_search_autosuggest`, rows show the
  keyword and its count) and artist names (rows from `api_username_autosuggest` with avatars, "Artist").
  The e621 tag syntax help is replaced by one footnote: "Inkbunny matches keywords loosely."
- **Search on Both (S6).** One field; results at `/search?site=both&text=…` (the Media chip `m=`, the order `o=pop`).
  - **Plain words go to both sites** (e621 reads them as tags, Inkbunny as keywords). **A minus hides on both:** e621 in its
    query; for Inkbunny the app hides, by keyword, the posts that carry it (DECISIONS: Inkbunny's own search is not known to take a
    minus, so the app never relies on it). **Words only e621 has** (`score:`, `rating:`, `fav:`, any word with a colon, `~`, a `*`)
    narrow the e621 half only, and one line under the chips names them: "score:>200 narrows e621 only. Inkbunny has no score."
    (two or more: "rating:s and fav:me narrow e621 only. Inkbunny doesn't read them."; past three the rest are counted). A typed
    `order:` is not used: "order:score isn't used on Both: the Order chip sorts both sites." With no plain word Inkbunny has
    nothing to search, and the line adds "Inkbunny needs a plain word to search."
  - **Order chip:** Newest (upload time across both) or Most favorited (the sites take turns, each in its own order: e621's
    `order:favcount`, Inkbunny's `orderby=favs`; e621 first). No score order.
  - **While typing:** one list for the word at the caret. A word both sites have is one row with both counts ("e621 182k",
    "Inkbunny 9.4k", the counts in the link colour); a word one site has shows its own. e621's tag colours stay. Artists come after, one
    of each site in turn, ending "artist on e621" / "artist on Inkbunny". A pick puts the word (with its `-` or `~`) in the field; an
    Inkbunny artist opens their page, an e621 artist is a tag like any other. Inkbunny's calls keep to its lane: after 250 ms of quiet,
    from 3 characters, once per word, cancelled the moment the word changes; names only while the field holds one word.
  - **Results:** one merged feed (S4's), each post naming its site; the pill with your words; chips Media and Order (the order chip
    says "Most favorited" where Inkbunny's says "Popular"); the line above; one site failing is S4's per-site row; both empty is "No
    posts match" with the words named; Play plays the mixed feed; "Copy share link" copies the page's own address.
  - **Recent on Both** is its own list (a Both query means plain words on both sites; replayed on one site it would mean something
    else), apart from e621's and Inkbunny's. Saved searches are e621's and stay as they are on Both (they open e621's Results).
  - **A Both link without Inkbunny** (a build that has none, or Inkbunny turned off) opens e621's half: the words e621 reads, Media,
    and Most favorited as e621's favorites order.
- **Popular** is **stInkBunny's second tab** (§18), at `/popular`: "Popular", a line "Most favorited on Inkbunny this week.", by favorites
  (`orderby=favs`, `dayslimit=7`), with the chips **Media** and **Today · Week · Month**. Its span and Media are kept while the app is
  open, not in the address (a tab's address has no parameters).
- **Inkbunny's own Search, `/search?site=ib`**: "Find more artists" and "Search" on an Inkbunny page open it while the switch is on
  eLicks21, and Popular's own Search button does on Both too. It is Inkbunny's for as long as you are on it, and your pick stays; a pick
  of eLicks21 or Both there turns it into the plain Search. The sidebar's Search and "/" follow the pick, on every page.
- Results: the usual Results screen, order chip **Newest · Popular** (no score order on Inkbunny).
- Recent and Saved searches are per site; the Inkbunny side's
  section headers read "Recent on Inkbunny". Tapping a keyword on an Inkbunny post opens Search on
  Inkbunny (with Inkbunny off, see §13).
- States: loading and the feed states are the e621 ones (skeleton cards; "Couldn't load" + Try again);
  no results ("No submissions match" · "Inkbunny matched no keywords for 'x'."); Popular empty for the
  chosen span ("Nothing popular today yet" · Week); guest gaps footnote at the end of feed ("12 need you
  signed in to Inkbunny").

## 6. The player, styles and comics

- Inkbunny posts play in every style unchanged; the picture is the screen file. Zoom and Save in the
  viewer use the full file (ENGINEERING §8).
- **Multi-page submissions.** A feed shows a multi-page submission once, by its first page. Its card
  well reads "Comic · 12 pages ›" when Inkbunny types it a Comic, else "12 pages ›"; both open the
  reader at `/ib-comic/<sub>`. **The viewer steps through every page** of a submission. **Play plays every
  page only from Your favorites** (stInkBunny or Both) while Settings › Slideshow › "Every page in favorites"
  is on (the default); every other feed, and Off, play one slide per post, its first page, and the capsule
  reads "5 pages" and opens the reader on page 1 (DESIGN.md "Inkbunny sets in Play"). In the full mode the
  capsule reads "Page 3 of 5", the top count counts posts, the player's "next" skip goes to the next post,
  swiping and the arrow keys go page by page. The hour's limit counts posts, not pages (600 distinct posts an hour, §12).
- Videos: play and seek like e621 videos. A video that fails through the pass-through shows the
  "can't be shown" well with "Open on Inkbunny".
- The post page for an Inkbunny post: the same page, "Open on Inkbunny ↗" in place of "Open on e621",
  the description as plain text (no links rendered from BBCode), keywords as tags (muted category
  colour: Inkbunny keywords have no categories). **No link preview card** for `/ib-post` links: a shared
  link shows the app's generic preview (stated here as decided; GOAL §2).

## 7. Following: the Inkbunny inbox

With Inkbunny on and signed in, Following shows the Inkbunny inbox; the site chip and the rows around
it follow §16.

```
  Following                      🔍 ▦ ⋯
  12 new
  [Media ▾]   (the site is the switch, §18)
  ┌ card • Inkbunny · 2h ago ┐
  ┌ card • Updated · Inkbunny · 5h ago ┐     "Updated" in the accent where "New" sits
  ──── ✓ You're caught up ────
  ┌ card  Inkbunny · 9d ago ┐
```

- **Feed:** the Inkbunny "New Submissions" inbox, newest added first (PLAN P7).
- **Remembered posts** (owner, 2026-12-01: "Remember seen posts"): a post you read on Inkbunny's website leaves Inkbunny's unread
  list, but Following keeps showing it, in its place by inbox time, like e621's "seen or not". The app remembers the last 1000
  inbox posts per account on this device (cleared at sign-out); posts by an artist you stopped watching go.
- **New** = added to the inbox after the session's threshold T. One divider; the divider and the folded
  runs stay put for the feed's life, while marked posts lose their dots (merge of main, 2026-12-01: e621
  Following's rule). **Updated** submissions (a new page or file) come back as New with "Updated" as the
  footnote's badge, in the accent, before the site name.
- **Marking seen** moves *our* marker only (Inkbunny's inbox has no API to mark read), so the toast
  says "Marked as seen on this device" (the marker is per device, unlike e621's); the rules are e621
  Following's three (UX path-a §5), and its mark sticks: newer posts waiting only bring the pill and
  "Newer posts are waiting" in the toast (once a session, or when asked). In Both, ⋯ › Mark all as seen does both in one toast: "Marked as seen
  on e621 and on this device".
  The caught-up moment's footnote: "Inkbunny still shows them as unread".
- **First run with 1,911 unread** (decision 5): the last 7 days are New, the rest below the divider.
  A one-time footnote above the divider: "Older unread posts from Inkbunny are below."
- Signed out of Inkbunny, or of e621: §16 says what Following shows.
- e621 signed in but following no one: in Both, e621's first-run card ("Follow from favorites") sits at
  the top as a row, and the Inkbunny inbox fills the feed.
- **Watched artists** appear in Artists › Following with their real avatars, an "Inkbunny" footnote, and
  open the Inkbunny artist page.
- **Both**: one feed, New posts of both sites on top in time order, one divider; see §10.

| State | Content |
|---|---|
| Inbox empty | Snooze · "No new submissions" · "None of the 38 artists you watch posted since you looked." |
| Watching no one | "You don't watch anyone on Inkbunny yet" · "Watch artists on Inkbunny ↗" |
| Inkbunny signed you out (error 2, member) | panel error: "Inkbunny signed you out" · Sign in again (gold) |
| Resting | Snooze · "Inkbunny asked us to slow down" · "Trying again in 30 s." · Try now |
| Switched off (`off`) | "Inkbunny isn't available right now" · no button; the e621 side works |

## 8. Your favorites (Inkbunny) and stars

Favorites tab with Inkbunny on: the site chip of §16. Signed out of Inkbunny: the Inkbunny side shows DESIGN's needs-sign-in block, "Sign in to Inkbunny to see your
favorites" with a gold Sign in. Empty: "No Inkbunny favorites yet" · "Tap ♡ on a post to add one." Ordered by
when you favorited, newest first. Inkbunny favorites carry stars (1–5) on Inkbunny; the app shows none
and the heart always sets 1 star (e6-sync's behaviour). Each site alone is ordered "Recently favorited"; Both
can't know when you favorited across sites, so its order chip reads "Newest uploads" (PLAN P8), and the
label changes with the chip so the switch is never silent.

## 9. The heart on an Inkbunny post

The same fav pill, same goo. It favorites **on Inkbunny**. Like e621's heart, a successful heart shows
no toast: Inkbunny users already know their favorites are public there (owner, 2026-11-30).

| State | Heart does |
|---|---|
| Signed in, website session ok | toggles; count updates; on failure rolls back with the reason |
| Friends-only submission | rolls back; toast "Only the artist's friends can favorite this" |
| Signed out of Inkbunny | toast "Sign in to Inkbunny to favorite" with Sign in action |
| Inkbunny refused that one favorite (`refused` at a heart; the session is fine) | rolls back; toast "Inkbunny didn't accept that favorite"; no state change |
| Website session expired (`signed-out` at a heart) | rolls back; toast "Sign in to Inkbunny again to favorite" · Sign in |
| **Reading only** (entered only by: the website refusing the sign-in, a robot check, `changed`, or `off` on hearts; §2 has a line for each) | until a sign-in gets a website session (§1; it survives reloads), the pill becomes an outlined "Open on Inkbunny ↗" pill (same size), keeping the favorite count and, if already favorited, a filled heart glyph. Every tap opens the post on Inkbunny; the first tap of a visit also shows §2's line for the cause, with a "Sign in again" action. A cross-post's "Inkbunny ♡" pill becomes the same outlined pill. |
| Busy or unreachable | rolls back with the §12 toast |
| Cross-post (S3: also on e621) | **one heart, Inkbunny's**, on an Inkbunny feed or page (owner, 2026-11-30: "in Inkbunny mode it should be just in Inkbunny and there should only be one heart"; replaces S3a's e621 heart and S2c's second pill). In S4's mixed feed the heart favorites **both** sites (owner: "I'd expect heart to fav both") |

Faving any page of a multi-page submission lights the heart on every page (favorites are per
submission). The player's heart and the `F` key behave the same; in Reading only they open the post on
Inkbunny in a new tab (and the first of a visit shows the cause line), as the pill does. A "Sign in" toast action does the tapped heart after a successful sign-in, under the one sign-in
toast.

## 10. Both (S4)

- Both is offered only when both sites are signed in (§16). Default: Both.
- Cross-posted art shows once. The same art is the same bytes (any page, any of Inkbunny's four hashes) or an
  e621 source linking to the Inkbunny submission (owner 2026-12-01, "Pages + source links"). A single-page cross-post
  shows as the first copy the feed reaches (usually the e621 post, with "Also on Inkbunny"; an Inkbunny survivor says
  "Also on e621" and its heart favorites both). A multi-page submission keeps its pages: its e621 copies go, unless one
  was already shown before the submission was loaded (nothing shown is taken back).
- **Notices on Both (owner 2026-12-01, "A. Yes, toasts"): a toast when there is nothing to press, a row when there is a button.**
  When one site can't give posts, the other's show. A notice that stays true and has a button is a row under the chips, the
  app's two-line banner (the sunk capsule, a 36 button at its right end): **"Inkbunny posts are missing" / "e621 posts are
  missing" · Retry**; **"Inkbunny asked us to slow down" / "Trying again in 30 s." · Retry** (it counts the 30 s it retries
  itself in, at the top of the list); **"Inkbunny signed you out" · Sign in**. The row goes the moment its cause does.
  **Reading only** has no row (hearts only). Nothing slots into what you're reading, and nothing is plain text under the chips.
- **Two toasts** (the app's own: a round mark, the message, no button, 4 s, one at a time): the hour's limit, a clock mark,
  "You've seen a lot from Inkbunny this hour" / "More in N min.", once when it is reached and once when a screen is first
  shown while it is on (not on coming back to the tab; the minutes are a snapshot); and "Inkbunny isn't available right now",
  an info mark, once per visit to the app, not per screen. e621's posts go on; Inkbunny's return in place when the limit lifts.
- **First paint**: the e621 side keeps its saved first page (instant, as today). Both waits at most
  1.5 s for Inkbunny; after that it shows e621 and a **chip** at the right end of Following's status line (owner 2026-12-01,
  "A. Chip"): the late site's mark at 16, its name ("Inkbunny") and a 12 ring, in a 28 Well capsule that takes no room of its
  own. A status (`role=status`, "Loading Inkbunny"), not a button; with reduced motion the ring holds still. It goes when the
  site answers (its posts arrive behind the new-posts pill, never into the list you're reading) or fails (the missing row).
  An answer inside the 1.5 s never shows it.
- Both is a position of the one site switch (§18): one choice for the whole app, not a chip per screen.
- The "Sign in to Inkbunny" rows of §16 have a "Not now" that hides them for 30 days.

## 11. Guest-blocked, hidden and missing posts

- A deleted or never-existing `/ib-post`: "This post isn't on Inkbunny" · Open on Inkbunny. An
  `/ib-comic` of a single-page post opens its post page.
- A submission Inkbunny's own filter hides from the viewer (`hidden`; ratings, maybe keywords or users). A member: "Hidden by
  your Inkbunny settings" · "Change them on Inkbunny to see it." · Open on Inkbunny. A guest (no settings, Inkbunny's
  defaults): "Inkbunny hides this post from guests" · "Sign in to see it." · compact Sign in · Open on Inkbunny. On the post
  page, the viewer and the comic page. In feeds a member's is counted with the ratings ("left out by your ratings"), a
  guest's as needing a sign-in, never as friends-only.

- In feeds: dropped, counted in the end-of-feed footnote ("4 need you signed in to Inkbunny").
- A direct link to one (`/ib-post/<sub>`): the post page with the "can't be shown" well, lock glyph,
  "Sign in to Inkbunny to see this post", compact Sign in. Friends-only: "Only the artist's friends can
  see this" + Open on Inkbunny.

## 12. Inkbunny off, busy or unreachable

Each cause says what happened; e621 is never affected by any of them.

| Cause | Inkbunny feed | Both | Heart |
|---|---|---|---|
| Offline | the app's offline banner (as e621) | same | rolls back, "You're offline" |
| Our server or Inkbunny unreachable (502, network error, a timeout) | "Couldn't reach Inkbunny" · Try again | e621 + row "Inkbunny posts are missing · Retry" | rolls back, "Couldn't reach Inkbunny" |
| Inkbunny asked us to slow down (429, busy) | Snooze · "Inkbunny asked us to slow down" · "Trying again in 30 s." · Try now | e621 + the missing row, which retries itself after 30 s | rolls back, "Inkbunny asked us to slow down. Try again in a minute." |
| Switched off (`off`) | "Inkbunny isn't available right now" · no button | e621 + a toast with an info mark, once per visit (no row) | the API off: rolls back, same words; `off` on hearts alone is Reading only (§9) |
| The hour's limit (600 distinct posts in any 60 minutes; a 40-page post counts once, a post seen again counts nothing; Following never counts or stops) | "You've seen a lot from Inkbunny this hour" · the feed's foot (owner 2026-12-01, "A. Foot of the feed"): a clock in a 40 Well disc between two rules, the headline, "More in N min." (rounded up, redrawn once a minute, then "More in under a minute."); no button; it goes by itself at zero and the feed loads more | e621 + a toast with a clock, once (no row; the limit lifts by itself at the time) | unaffected |

**The player at the cap**: it finishes the current slide, then plays on with e621 posts if the feed is
Both, else stops on the cap block, with a toast either way.

## 13. Links and the userscript

- `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>`, `/ib-artist/<name>` open even with Inkbunny off (they
  load the chunk, Inkbunny-themed). Under the post, a row with a switch: "Show Inkbunny in the app"; on
  turns Inkbunny on in place (toast "Inkbunny turned on · Undo"), without leaving the post.
- With Inkbunny off, tapping a keyword turns it on first, with the same toast. Signing in turns it on
  too, folded into the one sign-in toast ("Inkbunny turned on. Signed in as someone"). If turning on
  fails (the code won't load), the switch slides back with §1's footnote. Back from a link opened cold
  goes to Following.
- Where Inkbunny isn't set up (production before launch): those links show the state block "Inkbunny
  isn't available on this site yet" · Open on Inkbunny.
- The userscript and every e621 link keep working unchanged.
- A link shows its own site on the switch too, while you are on it (§18, 2026-12-21). Your pick is kept for the screens that follow it.

## 14. The Inkbunny theme (owner, 2026-11-30)

"If we have an Inkbunny-specific mode, styled like our existing components but themed like Inkbunny."

**The rule (S5): the colours follow the site switch (§18), not the screen; a link keeps its own site's. Never how you got
there.** Every `/ib-*` route and every Inkbunny post page is Inkbunny-themed, whatever the switch says; every other screen of the app
wears the switch's colours (stInkBunny is Inkbunny's, eLicks21 and Both are navy and gold). A reload, a restored app or a pasted link shows the same colours.

| Screen | Theme |
|---|---|
| `/ib-artist`, `/ib-post`, `/ib-comic`; any Inkbunny post page, viewer or comic | Inkbunny |
| Inkbunny's Results (`site=ib&text=`) | Inkbunny, whatever the switch says |
| Popular (`/popular`, the second tab on stInkBunny), Inkbunny's own Search (`/search?site=ib`) | Inkbunny, whatever the switch says |
| Following, Artists, Search, Favorites, Settings (Sources included), the features page | the switch's: Inkbunny on stInkBunny, navy and gold on eLicks21 and Both. No pick yet: Both when both are signed in, Inkbunny when it is the only one signed in (§16), else e621 |
| The player | the feed's: an Inkbunny feed Inkbunny, a Both or e621 feed e621 (slides don't flip) |
| Both feeds | e621 (each Inkbunny post shows its "Inkbunny" footnote) |
| For You, Tune, an e621 post page, comic, artist page, e621 Results (a link to an e621 page) | e621, whatever the switch says |
| With Inkbunny off (no switch) | e621 everywhere but a link to an Inkbunny page |
| Sign-in sheets | their own site's (§2) |
| Other sheets and toasts | the screen they open over |

The viewer opened from the player keeps the player's theme (so a Both slideshow never flips).

Paths: Both → an Inkbunny post turns Inkbunny at the post (the cue that you're now on Inkbunny), and
back is the switch's again. Artists › Following → an Inkbunny artist: Inkbunny. Hold a tag on an Inkbunny post →
Results on Inkbunny: Inkbunny (a link keeps its own site's colours; the switch shows that site while you are there, and your pick is kept).

**The whole screen follows**, tab bar, header, Play, scrims, dividers and focus rings included, so each
screen has one accent. The app mark keeps its gold and pale blue where it's the app's logo (the sidebar,
Settings); where it ends a feed or marks "You're caught up" (`FeedView`), or stands in as an artist's
fallback avatar, it takes the screen's accent and link colours. **A switch pick recolours the whole app, tab bar included**: the new colours are uncovered by a circle from the switch (a pick) or rise
from the bar (a flick), never faded (§18); the tab bar's own colours change at once under it. The browser's status bar
colour (`theme-color`) follows where the platform allows. A change into a screen of the other theme (a link to an Inkbunny page over
eLicks21, say) recolours with the screen change; colours themselves never fade.

**What changes:** colour tokens only. Components, sizes, radii, lips, motion and icons stay. The palette
is Inkbunny's own (Tango, read from `inkbunny.net/css82/global.rev35.min.css`): its nav green `#73d216`
and title green `#4e9a06`, its dark panels `#2e3436` / `#555753`, its light greys. Green is the one
accent; the meaning colours that were green move to a sky blue so green means only "act here".

| Token (globals.css) | e621 | Inkbunny | Note (contrast on its surface) |
|---|---|---|---|
| ground | `#020f23` | `#1b1f20` | fg 16.6 |
| well | `#0a1d3b` | `#232829` | |
| panel-2 (comic page placeholder) | `#16243a` | `#262c2d` | |
| panel | `#152f56` | `#2e3436` (Aluminium 6) | fg 12.6, muted 6.6 |
| bar / raised | `#1a3660` / `#1f3c67` | `#353c3e` / `#3b4245` | muted 5.4 on raised |
| raised-hi (selected, current-tab capsule) | `#2b4d80` | `#464b4c` | green on it 4.6, white 8.9; no muted, sky or heart text on it (sky 4.1, heart 3.9) |
| outline | `rgba(180,199,217,.22)` | `rgba(211,215,207,.22)` | |
| fg | `#ffffff` | unchanged | |
| link | `#b4c7d9` | `#d3d7cf` (Aluminium 2) | 8.7 on panel |
| muted | `#a0adc1` | `#babdb6` (Aluminium 3) | 6.6 on panel |
| gold (the one accent) | `#e8c446` | `#73d216` (Chameleon 1) | ink on it 8.7 |
| on-gold | `#020f23` | `#1b1f20` | |
| lip-gold | `#a8871f` | `#4e9a06` (Chameleon 2) | |
| lip-navy | `#0a1b38` | `#161a1b` | |
| score (switch on, "Following" check, safe rating) | `#5ec06a` | `#8fb4e0` (sky) | 5.9 on panel, 4.8 on raised |
| fav-on / lip-fav (a favorited pill) | `#553659` / `#291a35` | `#432049` / `#26112b` | darker, so on/off reads against raised (1.33); heart 6.0, white 13.6 |
| danger | `#ed9393` | `#f3a5a5` | 5.2 on raised, 6.5 on panel |
| bar (the tab bar tube) | `#1a3660` | `#353c3e` | link 7.6 on it |
| scrims (ground fade, compact bar) | navy at .86 | the ground at .86 | token mixes (ENGINEERING §8b) |
| focus ring, divider | gold / outline | green / outline | |
| glass-art, glass-art-disc | navy at .55 / .5 | `rgba(27,31,32,.55)` / `.5` | |
| heart, rating-q, goo family | as e621 | unchanged | one meaning, one colour; Goo keeps its own colours (a character). rating-q's yellow beside the green is chosen: it's a rating, never an action |
| tag colours | e621 categories | keywords: `link`; artist name: `fg` | Inkbunny keywords have no categories; e621's orange artist colour would read as a second accent |

Not used: Inkbunny's orange (`#f57900`, its watch links) and link blue (`#3465a4`, 2.6:1 on dark).

## 15. An Inkbunny post's card, menu and rating

| Part | e621 post | Inkbunny post |
|---|---|---|
| Footer counts | ♥ favorites · ▲ score | ♥ favorites only (no score on Inkbunny) |
| Follow pill | e621 tag subscription | none on cards; Watch only on the artist page (DESIGN.md) |
| ⋯ menu | Open post · Share · Open on e621 · Play from here · Blacklist this artist | Open post · Share · Open on Inkbunny · Play from here · Blacklist this artist |
| Rating letter | s / q / e | General → s, Mature → q, Adult → e (PLAN P5); Settings › Content › Ratings applies |
| Blacklist | e621 tags | the same blacklist, matched against keywords (lower-cased, spaces → `_`) and `ib:<artist name>`; e621-only metatags (`id:`, `score:`…) never match (PLAN P6) |
| Hold a tag | Search · Blacklist | Search (on Inkbunny) · Blacklist (adds the normalised keyword) |
| "Blacklist this artist" | adds the e621 artist tag | adds `ib:<name>`, so it can't hide an e621 artist of the same name; Settings › Content shows such lines with an "Inkbunny" label |

## 16. Which feeds show, by sign-in

e621 is always on (§1). Inkbunny on or off is the Sources switch.

**The switch rule (S5, §18)**: there is no per-screen chip. One app-wide site (eLicks21 · stInkBunny · Both) is offered whenever
Inkbunny is on, **Both included, signed in or not** (owner, 2026-12-01; it used to appear only with both signed in). Default before
the first pick: Both when both are signed in, else the signed-in side, else eLicks21. eLicks21 and stInkBunny are what they say on
Following, Favorites and Artists (a side signed out shows its own needs-sign-in block). **Both with one site signed in** shows the
signed-in site's feed (navy and gold) with **one two-line banner** (the app's `nobody-banner`): "Only e621 is showing" / "Inkbunny isn't
signed in" / Sign in, or "Only Inkbunny is showing" / "e621 isn't signed in" / Sign in. It scrolls with the feed, stays until you sign
in (no "Not now"), and Sign in opens that site's sheet; it replaces the one-line rows ("Sign in to Inkbunny to see its new posts",
"Sign in with e621 to add e621 posts") on Both, which stay on eLicks21 and stInkBunny respectively. The count line names only the
site showing. No banner on Search or the second tab. Neither site signed in: e621's landing with "Or sign in to Inkbunny". With
Inkbunny off there is no switch and everything is e621's. This table is the only place a feed's site is decided.

| e621 | Inkbunny | Following (default pick) | Favorites | Artists › Following |
|---|---|---|---|---|
| signed out | off | e621's landing (as today) | e621's needs-sign-in (as today) | as today |
| signed out | on, signed out | e621's landing, plus a row "Or sign in to Inkbunny" under the landing's card, above Popular | chip e621 · Inkbunny; each side: needs-sign-in (§8) | as today |
| signed out | on, signed in | the Inkbunny inbox, Inkbunny-themed; a row "Sign in with e621 to add e621 posts" | chip e621 · Inkbunny, on Inkbunny; e621 side: needs-sign-in | Inkbunny watches |
| signed in | off | as today | as today | as today |
| signed in | on, signed out | e621 feed, plus a one-line row "Sign in to Inkbunny to see its new posts" | chip e621 · Inkbunny; Inkbunny side: needs-sign-in | e621 follows |
| signed in | on, signed in | Both by default; each site when picked | the same | Both: e621 follows then Inkbunny rows; stInkBunny: only the watched artists |

For You is e621-only in every row.

## 17. The bridge (S3), in one line each

*Built in S3a (2026-11-30): the artist row sits under the artist's name on the Inkbunny artist page, and under the links on the post page of a matched post; a guess by name asks only when e621 has the name as an artist with posts, and a yes or a no is kept on the device. Built in S3b (2026-11-30): the footnote below, shown with Inkbunny on and a member signed in, and the seeds themselves (DECISIONS "S3b").*

- A cross-post's Inkbunny artist links to their e621 artist ("Also on e621 as x") once matched; a guess by
  name asks first ("Same artist as x on e621?").
- Sources › Inkbunny gains one footnote once S3 ships: "Your Inkbunny favorites that are also on e621
  help For You." For You itself shows only e621 posts.
  Tune counts e621's favorites as read and adds "· N more from Inkbunny" to its sync line when there are seeds; a
  first ranking made before the favorites were read is offered Update ranking when they land.


## 18. The site switch (S5, owner 2026-11-30 and 2026-12-01)

One app-wide choice, **eLicks21 · stInkBunny · Both**, in place of Following's chip, Favorites' chip and Search's switch. Only while
Inkbunny is on (§1); with it off there is no switch and the app is as before. Saved as one key (`site`).

- **Where.** A phone: the tab bar's right end after a divider, 46 wide (owner 2026-12-01, "Yes, every phone"): the side's mark
  alone, 24 and centred, no name (the four tabs 70.5 at a 375 phone instead of 84; 56.8 at 320, 84.2 at 430). The name is in the
  bubbles, the first-time toast, the spoken label and a computer's sidebar. A computer (owner 2026-12-01, "Menu"; design `7692d22`): the sidebar's first row IS the switch, with no extra row:
  the side's mark (36) where the app's stood, its name in the wordmark's type, an up-down chevron (16, muted) 8 from the row's end
  (mark alone below 1100 px). Hover and open wear the 5% row wash, 4 past the row each side. With Inkbunny off the row is the app's,
  not a button.
- **Three hands.** A tap raises three bubbles (52 disc with the mark, the name in a pill) top to bottom eLicks21, stInkBunny, Both;
  the side you are on has the accent ring; a tap on one picks it, a tap elsewhere or Esc puts them away. A flick up or down on the
  switch (more than 14, more vertical than sideways, within 200 ms) goes to the next / previous, wrapping, with no bubbles. A press
  held 200 ms raises the bubbles under the thumb, the one under it grows (1.14), letting go on one picks it, elsewhere leaves them open.
  Keyboard: the switch is a button (`aria-haspopup=menu`); Enter opens three `menuitemradio`s, arrows walk them, Esc closes.
  **On a computer there are no bubbles:** a click, Enter or Space opens the app's own dropdown with the Menu (216 wide, 4 under the row, three
  44 rows with a 24 mark and the name, the sliding capsule on the current side; a radio group of three radios, the app's Menu); a pick, a
  click outside or Esc closes it. A press held 200 ms opens it and letting go on a row picks it (a mouse can). **S is the next side,
  Shift S the one before** (wrapping; not in a field, not under an open dialog; listed in Keyboard shortcuts while Inkbunny is on); the
  wheel does not change sides.
- **Marks.** eLicks21 the app's hexagon; stInkBunny the hexagon in Inkbunny's grey, a green Play and two ears; Both half and half
  (navy left, grey right, Play half gold half green, no ears). The name: "st" in the link colour (muted), "InkBunny" plain.
- **First arrival** (owner 2026-12-01): turning Inkbunny on in Settings moves the tabs to their narrower places (70.5 wide at 375, the last 6 short of the divider), grows the switch in at the bar's end and fades the divider in; the app stays on eLicks21. One toast once ever: "Inkbunny is on" / "Change sides at the end of the bar" ("at the top of the sidebar" on a computer; it replaces "Inkbunny turned on · Undo" that time). No tour. Turning it off: the divider and switch fade out (160 ms), then the tabs move back to 84; no toast. The same arrival and welcome play whatever turned Inkbunny on (a link, a post, a keyword), and the user stays on the screen they asked for.
- **Changing side.** The new colours are uncovered, never faded: a circle from the switch after a pick (560 ms), a rise from the bar
  after a flick (640 ms), by a View Transition (on a computer the circle comes from the mark and the key's or flick's sweep from the sidebar, 720 ms); the tab bar's own colours change at once. Reduced motion: at once.
- **The switch never contradicts the page** (owner 2026-12-21, in place of "the switch is only your pick"). A page that belongs to one site
  shows that site on the switch, whatever you picked: an artist, a post, a comic, For You, Tune, Popular, Results. A page of one site is part of Both, so on
  Both it stays Both (Popular aside: Both has For You there); Results are of exactly the side they were searched on. **A pick there takes you to the same thing on that side:**
  - **Results:** the same words, the Media chip and Most favorited. Inkbunny gets the plain words only (`red_fox` as "red fox"); what it can't
    take is said: "Left out: -gore, e621 filters" (past three, the first two "and 3 more").
  - **Search with something typed:** the text comes along the same way, and the note under the field names what was left out. Untouched, it is
    as you typed it when you come back.
  - **An artist:** by the link e621 keeps, or your own "Yes, same artist" (§17). A matching name alone is never enough.
  - **A post or comic:** by e621's source link or the same file, on the same page. An Inkbunny comic opens e621's pool of it, else its first page.
  - **Back again is the page you came from**, whole. The change replaces the page, so Back goes to where you were before it.
  - **None there:** one line says so ("No copy of this post found on e621") and nothing changes. A flick or S from there goes on to
    the side after. **Slow:** the page stays, "Looking on Inkbunny…" after half a second; another pick or leaving the page ends the look.
    **Failed**, or no answer in 15 s: "Couldn't look on Inkbunny", with Try again.
- **The second tab** (owner 2026-12-21) is **Popular**, with a flame, on stInkBunny, which has no For You yet, and **For You**, with the spark, on
  eLicks21 and Both. Each has its own address, `/popular` and `/for-you`, which opens that page whatever is picked. For You is made from
  e621's posts, so there the switch says eLicks21 (or Both, on Both); Popular is Inkbunny's, so there it says stInkBunny. A pick on one opens
  the other, at once. On either, and on a page opened from it, it is the one in the bar: the lit tab is where you are.
- **What follows the switch.** Colours (§14); Following, Favorites (§16); Search (§5; Both is one box for both sites, S6); Artists:
  eLicks21 lists who you follow on e621 with Suggested, stInkBunny only the artists you watch (no Suggested: Inkbunny has no
  recommendations), Both the two lists as before.
- **Popular on stInkBunny** (`/popular`, §5): "Popular" title, a note line, chips Media and Today · Week · Month. Shuffle (in the design's chips)
  is not built (needs the API's `random`; later).
- **Your favorites on Both** (owner, 2026-12-01): the row under Search opens one mixed feed of both sites' favorites, newest uploads
  first (§8); its second line, and the line under the screen's title, read "1,284 on e621 · 312 on Inkbunny" (Inkbunny's count once its
  first page has been read, else only e621's); no Score chip. Each site alone stays recently favorited.
- **Mixed search on Both** is S6 (§5). **Not built:** a stInkBunny For You; a tap on the field's mark opening the three sides (not drawn).
- **Migration.** An older build's saved chips become the first pick (Following's, else Favorites'), until one is made; the old keys
  are left untouched.

- **Waiting pictures and the artist page's wells (owner, 2026-12-01: "Every one", "Yes, lock it").** A picture on its way wears the light band on its empty Well (a tile, a card's picture, the viewer, an artist card's three previews, an Inkbunny artist's round picture, a comic's thumbnails); it starts after 200 ms, stops after 20 s, and with reduced motion is a steady lighter tone. The artist page shows "posts" and "last post" (and "you faved" when signed in with one) from the start, each with a bar where its number goes, as tall as it will be; no empty panel. Inkbunny's artist line reads "Inkbunny" until the count.
## 19. The one-time "Inkbunny is here" sheet (owner, 2026-12-01: "sheet, once"; released by `NEXT_PUBLIC_IB_ANNOUNCE=1`)
- Once per device, the app's sheet over a clear first screen, only while Inkbunny is off: stInkBunny's mark (24) in a 44 Well disc, "Inkbunny is here" / "New in this app", the Close, three sentences, one wide raised "Turn on Inkbunny" (not gold). The button turns Inkbunny on (the switch's first arrival and the "Inkbunny is on" toast) and opens Settings › Account, where Inkbunny's row has its Sign in; nothing is pressed for the person. Close, a tap outside, a drag down and Back mean "not now"; every answer ends it for good. Absent in any build without the gate (DECISIONS 2026-12-01).
