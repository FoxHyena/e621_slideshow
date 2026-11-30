# Inkbunny: UX

Draft v2, 2026-11-30 (Phase 3, after Gate 0). The new and changed screens, every state. Reuses the v6
parts in DESIGN.md (post panel, chips, sheets, list rows, the state block, toasts); **no new
components**. Inkbunny-only views wear Inkbunny's colours on those same parts (§14; owner, 2026-11-30).
Engineering references are to `ENGINEERING.md` §n. Wireframes are ASCII here; the owner sees them as a
published page before Phase 4.

## 0. Rules for the whole feature

1. **Off means invisible.** Until Inkbunny is turned on in Settings › Sources (or an Inkbunny link is
   opened), nothing in the app mentions it and no Inkbunny code loads.
2. **Inkbunny views look like Inkbunny.** A screen showing only Inkbunny wears the Inkbunny theme
   (§14): the same components, Inkbunny's greys and green in place of e621's navies and gold. Mixed
   screens (Both, the Settings root) stay e621-themed.
3. **Which site, quietly, always.** Once Inkbunny is on, every post says where it's from in the post
   panel's footnote line, first word, muted: "**Inkbunny** · 2h ago · #3812345" or "**e621** · 2h ago ·
   #4512345". Inkbunny artists also wear their real avatar (a 36 photo disc in the mark's place) where
   e621 artists wear their Bends mark. With only e621 on, the footnote is unchanged.
4. **One site per search.** Search has a site switch (segmented, "e621 · Inkbunny") only when both are
   on. The three-way chip (**e621 · Inkbunny · Both**) is only on Following and Favorites, only when both
   are on (PLAN §4).
5. **Honest about Inkbunny** (principle 3): when it's resting, blocks guests, or asks for a robot check,
   say so in plain words and offer "Open on Inkbunny".
6. **The password passes through, once.** The sign-in sheet says so in one line (decision 3). Since
   Q8 it passes through this app's own server (Vercel), not the Cloudflare Worker.

## 1. Settings › Sources (new row and page)

Settings root gains one row in the main group, after Content: icon well (layers glyph), "Sources",
value "e621" / "e621, Inkbunny". The page:

```
  ‹  Sources
  Sites
  ┌ e621                      [on] ┐   can't be turned off while it's the only one
  ┌ Inkbunny                  [off]┐
  └ Inkbunny is a separate art site. Its posts come through our pass-through. ┘ (footnote)
  Inkbunny account
  ┌ (ib) Sign in to Inkbunny        [Sign in] ┐    signed out
  ┌ (avatar) someone · Signed in   Sign out › ┐    signed in
```

- Turning Inkbunny on loads the Inkbunny chunk (a 200 ms busy dot on the switch), then shows the account
  group. Turning it off hides Inkbunny everywhere; a signed-in Inkbunny account stays signed in (off is
  not sign-out) and says so: "Still signed in to Inkbunny. Sign out to forget it."
- **Inkbunny sign-in is its own row here** (Q3), not under the e621 account row.
- Inkbunny not set up on this site (`NEXT_PUBLIC_IB_WORKER` unset, as in production before launch):
  the Inkbunny row isn't shown at all.

| State | Shows |
|---|---|
| Off | the two switches; no account group |
| On, guest | account group signed out; Inkbunny feeds browse as guest |
| On, signed in | avatar, name, "Signed in"; Sign out (asks: "Sign out of Inkbunny? Your e621 sign-in stays.") |
| Inkbunny resting (Worker 503/429) | footnote under the switch: "Inkbunny is resting. Try again later." Switch still works |

## 2. Inkbunny sign-in sheet

A titled sheet (DESIGN "Sheets with a title"): "Sign in to Inkbunny".

```
  Sign in to Inkbunny                         ✕
  ① Turn on "Enable API Access" in your Inkbunny account settings ↗
  Username  [               ]
  Password  [ ••••••••      ]   (type=password, show/hide eye)
  🛡 Your password goes to Inkbunny through this app's server, once, and isn't kept.
  [ Remember on this device ]  (follows the e621 Remember setting; a switch)
  [          Sign in          ]   gold
```

- Fetches, never a form post: API login, then the website login (ENGINEERING §2). The button shows
  the busy dots; the sheet can't be dismissed by a drag while it's busy. Inkbunny slows repeated
  sign-ins (up to ~18 s seen live), so after 5 s a muted line under the button says "Inkbunny can take
  a little while to sign in."
- **Errors** sit under the fields in the field-error style:
  - error 0: "Inkbunny didn't accept that. Check the password, that Enable API Access is on, and any
    Allowed IP Range in your settings."
  - website refused but API ok: signed in for reading; a toast "Signed in. Favoriting on Inkbunny isn't
    available right now." Hearts on Inkbunny posts become "Open on Inkbunny".
  - **robot check**: same as above, with "Inkbunny asked for a robot check. We don't get past those, so
    hearts open Inkbunny instead for this visit."
  - resting (429/503/busy): "Inkbunny asked us to slow down. Try again in a minute."
  - offline / unreachable: "Can't reach Inkbunny right now." + Try again.
- Success: sheet closes, toast "Signed in to Inkbunny as someone", Following gains the Inkbunny feed.

## 3. Inkbunny artist page `/ib-artist/<name>`

The e621 artist page's layout (DESIGN "Artist page"): back, the artist's **real avatar** (72) instead
of the Bends mark, name, a muted line "Inkbunny · 1.2k submissions", then a segmented control
**Gallery · Scraps · Favorites**, then the feed (cards or grid, the usual chips: Media ▾, order ▾ with
Newest / Popular). Play floats as usual.

- ⋯ (top right): "Open on Inkbunny ↗", "Copy link". No Follow pill in Tier 1 (watch/unwatch is Tier 3);
  signed in and already watched, the muted line adds "· You watch them".
- From a post's artist name or mark on an Inkbunny post → this page (never the e621 artist page).
- **States:** loading (skeleton cards); no submissions ("Nothing here yet" · "someone hasn't posted any
  Scraps."); guest-blocked artist ("This artist hides their work from guests" · "Sign in to Inkbunny to
  see it." · Sign in (gold) · Open on Inkbunny (quiet)); user not found ("No Inkbunny artist called
  'x'"); resting ("Inkbunny is resting" · "Trying again in 30 s." · Try now).

## 4. Favorites by name (anyone's)

Reached from an artist page's **Favorites** segment, and from Search › Inkbunny "Favorites of <name>"
suggestion. Ordered by when they were favorited. Same feed states as §3.

## 5. Popular and Search (Inkbunny)

- **Search tab, both sites on:** the segmented "e621 · Inkbunny" switch above the field. On Inkbunny
  the field takes **keywords** (spaces allowed; autocomplete from `api_search_autosuggest`, rows show the
  keyword and its count) and artist names (rows from `api_username_autosuggest` with avatars, "Artist").
  The e621 tag syntax help is replaced by one footnote: "Inkbunny matches keywords loosely."
- **Popular** (Search's empty state on Inkbunny, like e621's Popular today): "Popular this week" by
  favorites (`orderby=favs`, `dayslimit=7`), with a chip **Today · Week · Month**.
- Results: the usual Results screen, order chip **Newest · Popular** (no score order on Inkbunny).
- States: no results ("No submissions match" · "Inkbunny matched no keywords for 'x'."), guest gaps
  footnote at the end of feed ("12 need you signed in to Inkbunny").

## 6. The player, styles and comics

- Inkbunny posts play in every style unchanged; the picture is the screen file. Zoom and Save in the
  viewer use the full file (ENGINEERING §8).
- **Multi-page submissions are comics.** A post with 2+ pages shows the comic well on its card ("Comic
  · 12 pages ›") like an e621 series pool; opening it uses the reader at `/ib-comic/<sub>`. In feeds a
  multi-page submission shows its first page only.
- Videos: play and seek like e621 videos. A video that fails through the pass-through shows the
  "can't be shown" well with "Open on Inkbunny".
- The post page for an Inkbunny post: the same page, "Open on Inkbunny ↗" in place of "Open on e621",
  the description as plain text (no links rendered from BBCode), keywords as tags (muted category
  colour: Inkbunny keywords have no categories). **No link preview card** for `/ib-post` links: a shared
  link shows the app's generic preview (stated here as decided; GOAL §2).

## 7. Following: the Inkbunny inbox

With Inkbunny on and signed in, Following has the three-way chip when e621 is also signed in
(e621 · Inkbunny · Both), else just the one site's feed.

```
  Following                      🔍 ▦ ⋯
  12 new
  [e621 · Inkbunny · Both] [Media ▾]
  ┌ card • Inkbunny · 2h ago ┐
  ┌ card • Updated · Inkbunny · 5h ago ┐     "Updated" in gold where "New" sits
  ──── ✓ You're caught up ────
  ┌ card  Inkbunny · 9d ago ┐
```

- **Feed:** the Inkbunny "New Submissions" inbox, newest added first (PLAN P7).
- **New** = added to the inbox after the session's threshold T. One divider; dots and the divider stay
  put all session. **Updated** submissions (a new page or file) come back as New with "Updated" in the
  footnote's first gold word.
- **Marking seen** moves *our* marker only (Inkbunny's inbox has no API to mark read), so the toast
  says "Marked as seen here" (not "on Inkbunny"); the rules are e621 Following's three (UX path-a §5).
  The caught-up moment's footnote: "Inkbunny still shows them as unread".
- **First run with 1,911 unread** (decision 5): the last 7 days are New, the rest below the divider.
  A one-time footnote above the divider: "Older unread posts from Inkbunny are below."
- Signed out of Inkbunny: no Inkbunny Following; if Inkbunny is the only source on, the landing card
  says "Sign in to Inkbunny to see new posts from the artists you watch" with gold Sign in.
- **Watched artists** appear in Artists › Following with their real avatars, an "Inkbunny" footnote, and
  open the Inkbunny artist page.
- **Both**: one feed, New posts of both sites on top in time order, one divider; see §10.

| State | Content |
|---|---|
| Inbox empty | Snooze · "No new submissions" · "None of the 38 artists you watch posted since you looked." |
| Inkbunny signed you out (error 2, member) | panel error: "Inkbunny signed you out" · Sign in again (gold) |
| Resting | Snooze · "Inkbunny asked us to slow down" · "Trying again in 30 s." · Try now |
| Worker off (503 off) | "Inkbunny is resting" · "It's switched off for now." · no retry button, e621 tab works |

## 8. Your favorites (Inkbunny) and stars

Favorites tab with Inkbunny on: the three-way chip (both on) or the Inkbunny list alone. Ordered by
when you favorited, newest first. Inkbunny favorites carry stars (1–5) on Inkbunny; the app shows none
and the heart always sets 1 star (e6-sync's behaviour). In Both, the order chip offers only Newest
(upload date; PLAN P8).

## 9. The heart on an Inkbunny post

The same fav pill, same goo. It favorites **on Inkbunny** (favorites there are public, so the first
heart of a visit shows a one-time toast: "Favorited on Inkbunny. Inkbunny favorites are public.").

| State | Heart does |
|---|---|
| Signed in, website session ok | toggles; count updates; on failure rolls back with the reason |
| Friends-only submission | rolls back; toast "Only the artist's friends can favorite this" |
| Signed out of Inkbunny | toast "Sign in to Inkbunny to favorite" with Sign in action |
| Website session refused / expired | toast "Sign in to Inkbunny again to favorite" · Sign in |
| **Robot check** (at sign-in or a fav) | for the rest of the visit the pill becomes an outlined "Open on Inkbunny ↗" pill (same size), and the first time a toast explains: "Inkbunny asked for a robot check. We don't get past those." |
| Resting | rolls back; toast "Inkbunny is resting. Try again later." |
| Cross-post (S3: also on e621) | the heart does **e621**; a second, outlined pill "Inkbunny ♡" beside it does Inkbunny (decision 4) |

Faving any page of a multi-page submission lights the heart on every page (favorites are per
submission).

## 10. Both (S4)

- The chip **e621 · Inkbunny · Both** on Following and Favorites only, only when both sites are on and
  signed in. Default: Both.
- Cross-posted art shows once (the e621 post, with "Also on Inkbunny" in its footnote); multi-page and
  link-only cross-posts are linked, not dropped.
- **One site failing:** the other site's posts show, with one row at the top: "Inkbunny posts are
  missing · Retry" (Retry restarts the feed; nothing slots into what you're reading).
- No instant paint from a saved first page in Both (it loads fresh).

## 11. Guest-blocked and hidden posts

- In feeds: dropped, counted in the end-of-feed footnote ("4 need you signed in to Inkbunny").
- A direct link to one (`/ib-post/<sub>`): the post page with the "can't be shown" well, lock glyph,
  "Sign in to Inkbunny to see this post", compact Sign in. Friends-only: "Only the artist's friends can
  see this" + Open on Inkbunny.

## 12. The Worker off, or Inkbunny resting

One meaning for 503 / 429 / Cloudflare 1015 / 1027 / busy: **"Inkbunny is resting"**. Inkbunny feeds
show the Snooze block; Both shows e621 with the "missing" row; the heart rolls back with the toast;
Search on Inkbunny shows the block; e621 is never affected. The per-visit picture cap (600) shows the
same block with "You've seen a lot from Inkbunny this visit. More next time."

## 13. Links and the userscript

- `/ib-post/<sub>[/<page>]`, `/ib-comic/<sub>`, `/ib-artist/<name>` open even with Inkbunny off (they
  load the chunk); a footnote under the post offers "Turn on Inkbunny in Sources".
- The userscript and every e621 link keep working unchanged.

## 14. The Inkbunny theme (owner, 2026-11-30)

"If we have an Inkbunny-specific mode, styled like our existing components but themed like Inkbunny."

**Where it applies:** any screen that shows only Inkbunny: the Inkbunny artist page and its
favorites; Search, Popular and Results with the site switch on Inkbunny; Following and Favorites with
the chip on Inkbunny (or Inkbunny as the only source on); an Inkbunny post page and comic; the player
and viewer playing those feeds; the Inkbunny sign-in sheet and the Inkbunny account group in Sources.
The tab bar and the status bar colour follow the screen. **Both** and every e621 screen keep the e621
theme; there an Inkbunny post shows only the quiet "Inkbunny" footnote (rule 3).

**What changes:** colour tokens only. Every component, size, radius, lip, motion and icon stays. The
palette is Inkbunny's own (Tango, read from `inkbunny.net/css82/global.rev35.min.css`): its nav green
`#73d216` and title green `#4e9a06`, its dark panels `#2e3436` / `#555753`, its light greys.

| Token (globals.css) | e621 | Inkbunny | Contrast note |
|---|---|---|---|
| ground | `#020f23` | `#1b1f20` | fg 16.6 |
| well | `#0a1d3b` | `#232829` | |
| panel | `#152f56` | `#2e3436` (Aluminium 6) | fg 12.6, muted 6.6 |
| bar / raised | `#1a3660` / `#1f3c67` | `#353c3e` / `#3b4245` | muted 5.4 on raised |
| raised-hi | `#2b4d80` | `#555753` (Aluminium 5) | a fill only, no small text (muted 3.8) |
| link | `#b4c7d9` | `#d3d7cf` (Aluminium 2) | 8.7 on panel |
| muted | `#a0adc1` | `#babdb6` (Aluminium 3) | 6.6 on panel |
| gold (the one accent) | `#e8c446` | `#73d216` (Chameleon 1) | ink on it 8.7 |
| on-gold | `#020f23` | `#1b1f20` | |
| lip-gold | `#a8871f` | `#4e9a06` (Chameleon 2) | |
| lip-navy | `#0a1b38` | `#161a1b` | |
| meaning colours (heart, danger, fav) | as e621 | unchanged | one meaning, one colour across sites |
| tag colours | e621 categories | keywords use `link`; the artist row keeps `tag-artist` | Inkbunny keywords have no categories |

Still one accent per screen (DESIGN's rule): green plays gold's part. Inkbunny's orange (`#f57900`,
its watch links) and link blue (`#3465a4`, 2.6:1 on dark) are not used.

**Moving between themes:** the theme is the screen's, so it changes with the screen's own transition
(no extra animation). Switching the Following chip e621 ⇄ Inkbunny cross-fades the tokens over 200 ms
(`duration-200`, reduced motion: instant).

