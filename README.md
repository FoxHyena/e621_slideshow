# eLicks21

A browser for e621 (unofficial). Say it like "e621": Licks rhymes with six.

A scroll-first e621 client: a feed of the artists you follow, a **For You** feed that learns your taste
from your favorites, artist pages, and a full-screen slideshow with five styles. It works on a phone
(installable as an app) and on a computer. Not made by or affiliated with e621.

Live at **<https://e621.cumdump.dog>**. Everything runs in your browser and talks to `e621.net` directly
(the API allows CORS), so your API key never touches a server.

| Following on a phone | An artist | The slideshow |
|---|---|---|
| ![Following](docs/screenshots/phone-following.png) | ![Artist page](docs/screenshots/phone-artist.png) | ![Player](docs/screenshots/phone-player.png) |

![On a computer: the sidebar and the 600 column](docs/screenshots/desktop-following.png)

> Screenshots use generated, blurred placeholder characters against a mocked e621, never real posts.
> See [Regenerating the screenshots](#regenerating-the-screenshots).

## Quick start

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

1. Open **Settings › Account** and sign in with your e621 username and
   [API key](https://e621.net/users/home) (tick **Remember** to keep it on this device).
2. **Following** shows new posts from the artists you follow on e621. Follow more from any card,
   artist page, or **Artists › Suggested**.
3. Press **Play** (the round gold button) to watch any feed as a slideshow.

Signed out, **For You** shows what's popular and Search works as usual.

## Contents

- [Features](#features) (including [Inkbunny](#inkbunny))
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Share links and launch links](#share-links-and-launch-links)
- [Userscript](#userscript)
- [How it works](#how-it-works)
- [Recommendation research](#recommendation-research)
- [Development](#development)

## Features

### The tabs

- **Following**: posts from the tags you follow on e621 (its `search:subscriptions`), newest first.
  New posts since your last visit are marked, with a "caught up" divider where the new ones end.
  e621's own visit marker keeps this in step with the site. Pull down to refresh.
- **For You**: posts ranked by how well they match your favorites (see [Recommended](#recommended)).
  **Tune** pins or mutes tags.
- **Artists**: who you follow, with a dot for new posts, filter and sort; **Suggested** lists artists you
  favorite a lot but don't follow yet, and **Follow from favorites** follows several at once.
- **Settings**: Account, Content (ratings and blacklist), Slideshow, For You, and App (install, data,
  about). On a computer it is one page.

### Feeds

![The grid on a computer](docs/screenshots/desktop-grid.png)

- Every feed is a column of cards or a **grid** (the grid button). Each card shows the artist, the
  picture, its tags and score, a heart, and **Follow** for artists you don't follow.
- **Chips** filter a feed: media, hide favorited, sort, upload date, minimum score. They live in the URL,
  so Back and a copied link agree.
- **Hold a tag** for half a second and targets pop up over it: drag onto **Search** to add it to the
  search, onto **Blacklist** to hide it (with Undo), or onto **Open** for an artist's page.
- **Hold a grid tile** (or right-click it on a computer) for Favorite, Open artist, Play from here and
  Open on e621.
- **Search** with e621 autocomplete; any e621 syntax works. Searches can be saved with the star.
  Paste an e621 link instead: a post's link (or `#123`, `id:123`, a post number of 5+ digits) opens
  that post, a pool's link plays the pool, and a search's link runs its tags.
- Your place in each feed is kept across Back, tab switches and reloads.

### Artist pages

A big mark, the name, stats (posts, how many you faved, the last post), one wide **Follow** (with Undo),
then the artist's posts with the same chips. **Share** copies a link to the page.

### The slideshow

![Post info beside the picture on a computer](docs/screenshots/desktop-player-info.png)

**Play** on any feed, or **Play from here** on a card, starts the show at that post. Controls: previous,
pause, next, a progress bar with time left, favorite, Post info (stats and tags, each tag with the same
targets), Quick settings (style, seconds, fit, mute, quality) and Share. Closing it returns to the post
you were on.

### Slideshow styles

Pick one in **Settings › Slideshow**, or for this show only from the player's sliders button.

| Vintage Prints | Ken Burns |
|---|---|
| ![Vintage Prints](docs/screenshots/style-prints.png) | ![Ken Burns](docs/screenshots/style-kenburns.png) |
| The current post as a colour print on a heap of grey prints, drifting slowly. | Full-bleed slow pan and zoom. Videos stay still. |
| **Collage** | **Reflections** |
| ![Collage](docs/screenshots/style-collage.png) | ![Reflections](docs/screenshots/style-reflections.png) |
| The last three posts as tiles, re-flowing into whichever layout shows the most image. | The post on a black floor with its mirror image; slides enter from the right. |

**Classic** (the default) is a plain full-screen slide with **Fit** (fit / fill / 1:1) and **Transition**
(fade / none) options.

Other playback settings:

| Setting | Default | What it does |
|---|---|---|
| Seconds per slide | 6 | 1 to 300 |
| Preload next | 4 | How many upcoming posts to fetch ahead |
| Quality | Original | **Fast** uses e621's smaller samples |
| Max video length | 60 s | Cut long videos short; `0` plays them to the end |
| Mute videos | on | |
| Start over after the last post | on | Loop the search |

### Recommended

**For You** (needs sign-in) is the Recommended feed. The app reads your favorites, finds the tags you
favorite far more often than e621 does overall, and ranks recent posts by how well they match and how
well liked they are for their age. Posts you've already favorited are left out.

- The match comes from a small model fit in your browser: your favorites against a sample of e621
  (5 pages of random posts and 5 of popular ones from the last few months, minus your favorites). It
  learns which tags you seek out and which you pass on. Each favorite's tags are kept in this browser,
  and the sample is retaken once a month.
- Candidates come from two searches in the window: your top tags, plus its most popular posts (3 pages),
  so a well-liked post with only some of your tags still gets ranked. When your top tags run out of posts,
  the search goes on with the next ones by weight, up to 3 rounds, within the same 25 pages.
- **Tune** (the sliders on For You) holds the rest. **Breadth** sets how many of your top tags are searched together.
  At most a third of them are names (artists and characters together) while other tags are left, since names
  are rare on e621 and would otherwise take every slot for someone with many favorites. Characters also weigh
  half as much as other tags. **Filter artists** leaves artist tags out of
  your taste altogether. e621's do-not-post marks (`avoid_posting`, `conditional_dnp`, …) never count.
- **Pin** a profile tag to always search it. **Mute** a tag to hide posts carrying it.
- The window defaults to the last 7 days; change it with the date chip.
- Only new favorites are read on each visit. Nothing re-ranks on its own: **Update ranking** appears when
  there is something new to rank, and **⋯ › Refresh** ranks again.
- Nothing shows until every candidate page is ranked, so the best post comes first.

Every part of this was tested against real favorites first: see
[Recommendation research](#recommendation-research).

### Pred mode

An opt-in for For You (**Tune**, or **Settings › For You**; off until you turn it on). It also learns from what you look at:

- **How long you look.** A long look counts for a post's tags, a quick scroll past counts a little against them. Leaving the page open,
  a sheet over the post, or a slideshow turning by itself doesn't count. Looks count only once they've shown that they foretell something.
- **People with your taste.** It asks e621 who favorited some of your older, lesser-known favorites, and what those people favorited lately. Posts
  that several of them share get a lift, even without any of your tags, but only as far as they have been right about you before.
- **Less of what's popular.** What everyone favorites counts a quarter as much beside your taste, half for older posts.
- **Older posts too.** Unless you set a Date, about three in ten are from before the last week, of any age: the best with your tags, and good ones by the
  artists you favorite most. Ones you've seen or favorited stay out.
- **A better mix.** No artist gets more than 2 posts in any 20 (unless you pinned them), and one post in 20 further down is
  something new to try.
- **Tonight's mood** nudges posts well below where you are. Nothing near you moves.
- **Not interested** (a post's ⋯) hides it and shows less like it. **Post info** says why a post is there. When the list runs
  out, more older posts follow.
- **Compare with For You** (in Tune) weaves both rankings together and counts which one's posts you favorite more.
- **Every visit starts new:** after 30 minutes away it begins at the top with posts you haven't seen, and the next ranking comes in below what's on screen. There is no **Update ranking**. A page left open isn't counted as looking.
- **Does looking time help?** (in Tune) does the same for Pred mode with and without what it learned from how long you look.
- **How Pred mode picks** (in Tune) is a picture of all this.
- **Dev mode**, for working on the ranking: tap the app's mark in Settings seven times, and For You shows how it scored each post ([DEV.md](docs/pred-mode/DEV.md)).

In earlier backtests, Pred mode's first 20 posts of a week held 5.1 later favorites on average, against 3.8 for plain For You (23 people); of a month, 5.8 against 4.5 (30 people). The gain is
uneven: about six in ten people gain, three in ten lose. It comes from popularity counting less, people with your taste, and the mix; what looks add isn't known yet.
Older posts came later: on 33 other people, the first 200 posts of a week's list held 27 to 34 favorites with them, 20 without. The first 20 stayed about the same.
See the lab notes for the methodology and limits of these results.

Looks are kept on this device only, never sent anywhere, and deleted on sign-out or with **Clear what it learned**. Pred mode follows your blacklist, ratings and mutes. See the backtest method and its limits in
[`docs/pred-mode/LAB.md`](docs/pred-mode/LAB.md).

### e621 account

- Sign in with your username and API key. **Remember** keeps the key on this device; without it,
  nothing about your account stays after the tab closes.
- Signing out removes everything kept for the account: follows, the Following marker's copy, the
  favorites profile, feed places and the goo.
- Your e621 blacklist syncs on sign-in; edit the local list in **Settings › Content**.
- **Sign-in links** (off by default) put your key in a share link's `#` fragment so a friend's tab is
  signed in as you for that tab only. Only share those with people you trust with your key.

### Inkbunny

| Following on Both | An artist | A comic |
|---|---|---|
| ![Following on Both](docs/screenshots/phone-ib-following.png) | ![Inkbunny artist on a computer](docs/screenshots/desktop-ib-artist.png) | ![A comic](docs/screenshots/phone-ib-comic.png) |

Inkbunny can sit next to e621. It is off until you turn it on, and e621 stays on either way (For You
needs it). Turn it on in **Settings › Sources**. Where the app was built without the Inkbunny picture
Worker, that row isn't there.

**Guest or signed in.** Without signing in you can browse as a guest: artist pages, anyone's favorites,
Search and Popular. Artists can hide their work from guests, and those posts show as "Sign in to
Inkbunny to see it". Signing in (**Settings › Sources › Sign in**) uses your Inkbunny username and
password. They go only to Inkbunny, through this app's own server, and are never kept: the app keeps a
session id and a sealed website session, and **Remember** keeps those on this device. They are never put
in a URL. Signing out also ends the session on Inkbunny. Turning Inkbunny off doesn't sign you out.

**What each tab does with it**

- **Following**: signed in, it is your Inkbunny "New Submissions" inbox, newest added first. The last
  7 days count as new; older unread posts sit below the "caught up" divider. **Updated** marks a post
  whose file changed. Inkbunny has no way to mark its inbox read from outside, so seen posts are marked
  on this device only and Inkbunny still shows them as unread.
- **Favorites**: your Inkbunny favorites, newest favorited first.
- **Artists › Following**: the artists you watch on Inkbunny, with their own avatars.
- **Artist page** (`/ib-artist/<name>`): avatar, submission count, then **Gallery · Scraps · Favorites**
  with the usual chips. **Watch on Inkbunny** opens their page there.
- **Search**: with both sites on, a switch picks **e621 · Inkbunny**. On Inkbunny the field takes
  keywords (with autocomplete and counts) and artist names. Empty, it shows **Popular** (by favorites;
  today, week or month). Inkbunny keywords are free text, so they match loosely.
- **Comics**: a post with several pages shows once, by its first page, with "Comic · 6 pages" (or
  "6 pages"). It opens a reader, and Play and the viewer step through every page before the next post.
- **For You** stays e621-only. Your Inkbunny favorites that are also on e621 count as favorites for the
  ranking (see below), and the posts shown are always e621's.

**The source chip.** Following and Favorites get an **e621 · Inkbunny** chip when it makes sense, with
**Both** added when you are signed in to both (and chosen by default). Both merges the two feeds by time:
new posts of both on top, one divider, one mark-all-as-seen for both. A post on both sites shows once,
as the e621 post. If one site can't answer, the other's posts show with a row saying so (with Retry). On
Favorites, Both is ordered by upload date, since the sites don't say when you favorited across them.

**The heart.** One heart per post. On an Inkbunny post it favorites on Inkbunny, which makes your
favorite public there. In Both, one heart favorites on both sites. Inkbunny's favorites carry stars; the
heart always gives 1. Hearts need the website sign-in. When that is missing or refused (a robot check, say) the
account shows "Reading only", and the heart becomes **Open on Inkbunny** until you sign in again.
Some artists only allow friends to favorite.

**Matched posts.** A post that is the same file on both sites (found by its MD5) says **Also on e621** or
**Also on Inkbunny** in its footnote. An Inkbunny artist who is also an e621 artist links to their e621
page; a guess by name asks first.

**Ratings and blacklist.** General, Mature and Adult show as s, q and e, and your Content settings
apply. The blacklist matches Inkbunny keywords and `ib:<artist>`; e621-only metatags such as `score:` never
match an Inkbunny post.

**Rate limit.** At most 1 request a second to Inkbunny from one tab, queued like e621's. When Inkbunny
says slow down, the app waits and says so.

**Not there yet**
- Watching or unwatching an artist from the app (the Watch pill opens Inkbunny; see
  [`QUESTIONS.md`](docs/inkbunny/QUESTIONS.md)).
- Marking the inbox read on Inkbunny, stars on favorites, comments, uploading.
- A link preview for shared Inkbunny posts (they get the app's generic one).
- On the live site Inkbunny stays off until the owner turns it on (see [How it works](#how-it-works)).

The plan, UX, engineering notes and decisions are in [`docs/inkbunny/`](docs/inkbunny).

### Install

On a phone, **Settings › App › Install** walks through adding it to the home screen. It works offline
for what it has already loaded, and offers **Reload** when a new version is out.

### On a computer

From 900 px wide: a sidebar with the tabs, Search (**/**) and your account; feeds in a 600 px column;
grids at full width; sheets as dialogs; Post info as a panel beside the picture.

## Keyboard shortcuts

| Key | Where | Action |
|---|---|---|
| / | Anywhere on a computer | Search |
| Esc | Anywhere | Back (closes a sheet, the player, or a pushed screen) |
| J / K | A feed on a computer | Next / previous post |
| L | A feed on a computer | Favorite the post |
| Enter | A feed on a computer | Play from this post |
| G | A feed on a computer | Grid or feed |
| ← → | Player | Previous / next |
| Space | Player | Pause / play |
| F | Player | Fullscreen |
| I | Player | Post info |
| L | Player | Favorite (signed in) |
| C | Player | Copy share link |
| O | Player | Open the post on e621 |
| S | Player | Quick settings |
| G / T | Player | Close the player (back to the feed) |

## Share links and launch links

There are two kinds of link.

**Share links** (**C** or the link button) carry the search *and* how it plays. They start the show
straight away and save nothing until the visitor changes a setting. Only values that differ from the
defaults are included:

| Param | Meaning | Example |
|---|---|---|
| `v` | Link format version | `1` |
| `tags` | Search tags | `fox+solo` |
| `r` | Ratings | `sq` (safe + questionable) |
| `m` | Media: **i**mage, **g**if, **v**ideo | `ig` |
| `order`, `seed` | Order, and the shuffle seed for `random` | `random`, `48213` |
| `min` | Min score | `50` |
| `d`, `dp`, `d1`, `d2`, `dn`, `du` | Upload-date filter | `d=preset&dp=week` |
| `style`, `int`, `fit`, `tr`, `q` | Style, seconds, fit, transition, quality | `style=kenburns&int=10` |
| `mute`, `vmax`, `loop` | Video mute, max length, loop | `mute=0` |

The blacklist and everything Recommended-specific are never shared.

**Include my sign-in in share links** (e621 account section) adds your username and API key to the
link's `#` fragment. Browsers never send the fragment to a server; the visitor is signed in for that tab
only and nothing is saved. Only share these with people you trust with your key.

**Launch links** (`/?tags=wolf+solo`) play an e621 search straight away, exactly as e621 runs it:
default filters (all ratings and media, newest first), so you see the same posts. Your own blacklist
and playback settings (style, speed…) still apply, and nothing is saved. The [userscript](#userscript)
uses these.

**e621's own paths** work here too: swap `e621.net` for this site in a link. `/posts/123` opens the post,
`/pools/77` the comic, and `/posts?tags=wolf` plays the search as a launch link.

## Userscript

Adds an **▶ eLicks21** button under the search box on e621.net and e926.net. It plays what's in
the search box (or the pool you're on): the same posts e621 shows, in your saved slideshow style
and speed. On a post's page, **▶ Open in eLicks21** opens that post here; the search button stays
(as **▶ Play search in eLicks21**) when the page came from a search.

### Install

1. Add a userscript manager to your browser:
   - Chrome, Edge, Brave, Firefox: [Violentmonkey](https://violentmonkey.github.io/) or
     [Tampermonkey](https://www.tampermonkey.net/)
   - Safari (Mac, iPhone, iPad): the free **Userscripts** app from the App Store, then turn it on in
     Safari → Settings → Extensions
2. **Chrome, Edge, Brave only:** let the manager run scripts. Open `chrome://extensions`, click
   **Details** on Violentmonkey/Tampermonkey, and turn on **Allow User Scripts**. (Older versions
   have no such toggle: turn on **Developer mode** at the top right of the Extensions page instead.)
   Without this the script installs but never runs.
3. Open <https://e621.cumdump.dog/e621-slideshow.user.js>. The manager shows an install page.
4. Click **Install**, then reload any e621 page.

The manager checks that same URL for updates. The same steps, with an **Install userscript** button,
are in the slideshow's own settings under **e621 button**.

**No button?** Click the manager's toolbar icon on an e621 page. The script should be listed and
switched on. If the list is empty, recheck step 2 and that the manager is allowed on e621.net.

### Developing it

Source: [`public/e621-slideshow.user.js`](public/e621-slideshow.user.js), served from the site root.
Bump `@version` whenever you change it, or installed copies won't update. The button opens
[launch links](#share-links-and-launch-links) (`/?tags=…`).

## How it works

- **Stack**: Next.js 16 (App Router), React 19, Tailwind CSS 4, deployed on Vercel. There is no backend:
  every route renders the same client shell.
- **Navigation** ([`src/nav/`](src/nav)): the app keeps its own stack of screens in the browser's
  history (tabs, pushed screens, sheets, the player as `?play=`), so Back, the edge swipe and reloads
  all agree, and switching tabs never asks the server for anything.
- **Stores** ([`src/state/`](src/state)): small subscribable stores for the session, follows, Following,
  favorites, For You, preferences and feeds. Requests go through one lane with priorities, a shared
  back-off when e621 says slow down, and timeouts.
- **Installed app** ([`public/sw.js`](public/sw.js)): a service worker caches the app's own files only,
  never e621's API or your key.
- **Query** ([`src/lib/query/build.ts`](src/lib/query/build.ts)): your tags, then rating / type / date /
  score / order metatags, up to e621's 40-tag limit. The blacklist never goes into the query.
- **Blacklist** ([`src/lib/query/blacklist.ts`](src/lib/query/blacklist.ts)): e621's rule semantics,
  run on each post client-side.
- **Queue** ([`src/lib/slideshow/queue.ts`](src/lib/slideshow/queue.ts)): pages through results with
  e621's cursor paging and preloads the next posts.
- **Inkbunny** ([`src/lib/ib/`](src/lib/ib), [`src/server/ib/`](src/server/ib), [`worker/`](worker)): it
  loads as its own lazy chunk, only for people who turned Inkbunny on. Inkbunny has no CORS and ends
  any session used from a Cloudflare Worker, so there are two small pass-throughs, and neither stores
  or logs anything:
  - **The app's own server** (Vercel): `POST /ib/api/<script>.php` for Inkbunny's API and
    `/ib/web/login|fav|logout` for the website sign-in and the heart. Same-origin, with a script allowlist
    and rate limits. Your website session is sealed (AES-GCM) under `IB_JAR_KEY` and travels back in
    the POST body, never a URL or cookie.
  - **The Cloudflare Worker** in [`worker/`](worker): pictures only. `GET /img/<path>` fetches the file
    from Inkbunny's file host with the `Referer` it wants, for `<img>`, `<video>`, Save and zoom. No
    session, password or cookie reaches it.
- **Deploying Inkbunny**:
  1. The Worker: `pnpm -C worker install --ignore-workspace`, then `pnpm -C worker run deploy` (needs
     `wrangler login`). Put the app's origins in `ALLOWED_ORIGINS` in
     [`worker/wrangler.jsonc`](worker/wrangler.jsonc). `IB_OFF=1` there is a kill switch.
     `pnpm -C worker test` and `pnpm -C worker typecheck` check it.
  2. The app, in Vercel's environment: `NEXT_PUBLIC_IB_WORKER` (the Worker's origin; read at build
     time, and unset means no Inkbunny UI at all), `IB_JAR_KEY` (32 random bytes, base64; without it the
     heart is "Reading only"), and `IB_ON=1`. In production the routes stay closed until `IB_ON=1`;
     `IB_OFF=1` closes them anywhere.
  3. Details and the plan: [`docs/inkbunny/PLAN.md`](docs/inkbunny/PLAN.md) and
     [`ENGINEERING.md`](docs/inkbunny/ENGINEERING.md).
- **Recommended** ([`src/lib/recommend/`](src/lib/recommend)):
  - `sync.ts` reads favorites incrementally and looks up each tag's site-wide count.
  - `weights.ts` scores each tag by how much more common it is in your favorites than on e621
    (capped, damped for small counts, for a small share of your favorites and for tags common
    across e621, meta tags ignored).
  - `rank.ts` scores a post by its 5 strongest matching tags, so common tags can't swamp a rare favorite,
    then orders posts by taste percentile + quality percentile (favorites compared with posts uploaded
    around the same time).
  - `learn.ts` and `model.ts` fit logistic-regression tag weights (favorites against random and popular
    posts) at sync; when present they replace the match score in the ranking. The lift weights still pick the
    search tags, decide which posts match, and explain them.
  - `stream.ts` fetches the tag search and 3 pages of the window's popular posts, drops your favorites,
    then plays the rest best first.
  - [`scripts/rec-backtest.ts`](scripts/rec-backtest.ts) tests search and ranking changes on live data: it
    hides accounts' recent favorites and counts how many the recommendations would show.
- **Storage** ([`src/lib/storage.ts`](src/lib/storage.ts)): settings, saved searches and history live in
  `localStorage`. Account data (the key, follows, the favorites profile, feed places) is kept on the
  device only with **Remember**, and only for the tab otherwise; sign-out removes it. Each favorite's
  tags, the sample and the learned weights are bigger, so they go to IndexedDB
  ([`src/lib/bigStorage.ts`](src/lib/bigStorage.ts)).

### Project layout

| Path | What's there |
|---|---|
| `src/shell/` | The app shell: tabs, the sidebar on a computer, sheets, lazy screens, the service worker hookup |
| `src/nav/` | Routes and the history-driven screen stack |
| `src/screens/` | Following, For You, Artists, the artist page, Search and Results, Settings, sign-in |
| `src/feed/` | Feed and grid, post cards, chips and their menus, pull to refresh |
| `src/player/` | The slideshow player and its sheets |
| `src/pred/`, `src/lib/recommend/pred/` | Pred mode: a chunk of its own, loaded only while it's on; the pure logic is shared with its lab |
| `docs/pred-mode/`, `scripts/pred/` | Pred mode's goal, notes, decisions, reviews and lab |
| `src/state/` | Stores (session, follows, Following, favorites, For You, prefs, goo) |
| `src/components/` | Shared parts (v6 parts, Goo, states, tag targets) and the classic app (`App.tsx`, `stages/`) |
| `src/lib/e621/` | API client and response types |
| `src/lib/ib/`, `src/state/ib*.ts`, `src/screens/ib/` | Inkbunny: client and 1 request a second lane, adapter to posts, feeds, merge for Both, hearts, the matched-post bridge, its screens |
| `src/server/ib/`, `src/app/ib/` | The app's own Inkbunny routes (API and website sign-in), sealed sessions, rate limits |
| `worker/` | The Cloudflare Worker that passes Inkbunny's pictures through |
| `docs/inkbunny/` | Inkbunny's plan, UX, engineering notes, decisions, questions, reviews and testing log |
| `src/lib/query/`, `src/lib/recommend/`, `src/lib/slideshow/` | Query building, recommendations, queue and layouts |
| `src/lib/share.ts` | Share-link and launch-link encoding |
| `docs/path-a/` | The rebuild's goal, UX, design, engineering notes, decisions, reviews and testing log |
| `e2e/` | Playwright tests against a mocked e621 and Inkbunny (`ib-mock.ts`) |
| `scripts/` | Live smoke test, test-video generator, README screenshots, recommendation backtest |

## Recommendation research

Recommended was tuned on real favorites, not by feel. Most of the ideas came from e621-stats, a
separate e621 taste-analysis project. Each one was tested live before it went into the app, and the
ones that didn't help were left out.

### How it's measured

[`scripts/rec-backtest.ts`](scripts/rec-backtest.ts) replays the app on real accounts:

1. Take an account's public favorites, and hide the ones uploaded in the last 7 or 30 days.
2. Build the taste profile from the rest, exactly as the app does.
3. Run the app's search for that window and rank the results.
4. Count how many of the hidden favorites land in the top 20, 100 and 200. Each hidden favorite's
   own favorite is taken off its count, so it can't help itself.

It ran on 11 public accounts with large favorites lists (8 had enough favorites uploaded in the last
7 days to count). The charts show the top-200 share: of the favorites the account went on to make,
how many the recommendations would have shown in the first 200 slides.

```bash
node_modules/.bin/jiti scripts/rec-backtest.ts 30
```

Settings go in a gitignored `.env.backtest`; the header of the script lists the options.

### What helped

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/charts/progress-dark.svg">
  <img alt="Hidden favorites ranked in the top 200, step by step. Last 7 days: 14.7%, 14.7%, 48.2%, 59.2%, 65.4%. Last 30 days: 12.4%, 15.8%, 21.9%, 25.9%, 32.3%." src="docs/charts/progress-light.svg">
</picture>

1. **Quality for its age.** Posts are ranked by taste and by how many favorites they have compared
   with posts uploaded around the same time, at equal weight. On 30 days the top-200 share rose from
   12.4% to 15.8% (8 accounts better, 1 worse). On 7 days nothing changed, because the tag search
   only found 14.7% of the hidden favorites: ranking can't show what was never fetched.
2. **Popular posts in the search.** Adding 3 pages of the window's best-scored posts, whatever their
   tags, raised what the search finds from 14.7% to 82% of hidden favorites on 7 days, and from 20% to
   56% on 30 days. 5 or 10 pages found more but ranked no better.
3. **Learned tag weights.** Tag lift judges each tag alone. A logistic regression fit on your
   favorites against random posts shares credit between tags that come together and learns which tags
   you avoid: 48.2% to 59.2% on 7 days, 21.9% to 25.9% on 30.
4. **Popular posts in the sample.** Comparing favorites against random posts *and* popular posts the
   user passed on teaches the model what they skip, not just what's rare: 65.4% on 7 days and 32.3% on
   30, with 10 of 11 accounts better and none worse.
5. **Telling tags count more.** Tags nearly every post has used to weigh most, and a rare favorite of yours
   little. Now each tag weighs as freely as it tells your favorites from other posts, and one you favorite
   more than most never counts against a post. On 30 other public accounts: 24.8% to 26.3% on 30 days (24
   better, 4 worse), 33.3% to 34.0% on 7, which could be luck ([LAB.md](docs/pred-mode/LAB.md), U).

Already-favorited posts are left out of the results too: the user has seen them.

### Ranking variants

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/charts/models-dark.svg">
  <img alt="Ranking variants on the same candidates, top-200 share for 7 and 30 days: tag-lift weights + quality 48.2% and 21.9%; learned with 10 random pages 59.2% and 25.9%; 25 random pages 57.6% and 25.8%; 10 popular pages 63.9% and 30.2%; 5 random + 5 popular 65.4% and 32.3%; the same but searching by learned tags 51.3% and 27.8%." src="docs/charts/models-light.svg">
</picture>

More random posts didn't help. Popular posts alone did nearly as well on 7 days, but on 30 days they
ranked worse than tag lift for 3 of 11 accounts. The random half keeps it steady: the mix beat tag lift
for 10 accounts and lost for none. Searching by the top learned tags found more
hidden favorites, but they are broad tags, so the search took about 5× the requests and ranked worse.

### What didn't help

| Idea | Result |
|---|---|
| Profile from recent favorites only (last 250, 500 or 1,000, or the last 2 years) | Same or worse: 30-day top 200 was 21.9% for all favorites, 21.7% for 2 years, 18.0% for the last 250 |
| More than 3 pages of popular posts | No better: 5 and 10 pages gave 22.0% and 21.8% on 30 days |
| Picking search tags by sequential covering ([`cover.ts`](src/lib/recommend/cover.ts)) | A small gain, less than popular posts at the same number of requests |
| Quality weight 0.5 or 0.75 instead of 1 | Within noise on 30 days. On 7 days less looked better later (14 accounts it was tried on), and Pred mode does it |
| 25 pages of random posts instead of 10 | No gain |

### Caveats

- **Popularity bias.** People can only favorite what they saw, and popular posts get seen more. The
  backtest rewards popular posts somewhat more than real taste would.
- **Noise.** The random sample differs between runs, so the same setup can move about 3 points. Only
  differences bigger than that are treated as real.
- **Small sample.** 11 accounts, chosen for having many public favorites.
- **Upload date, not favorite date.** e621 doesn't say when a favorite was added, so "recent" means
  recently uploaded.

Not tried yet: capping posts per artist and showing one post per parent/child family (both are about
variety, which this backtest can't measure), and a learned re-ranker on top of the tag model.

## Development

```bash
pnpm dev                    # dev server on :3000
pnpm test                   # unit tests (vitest)
pnpm e2e                    # Playwright against a mocked e621, never the real API
pnpm lint && pnpm typecheck && pnpm build
```

Optional read-only smoke test against the real e621 (start `pnpm dev --port 3621` first):

```bash
node scripts/live-smoke.mjs <dir>
```

`e2e/fixtures/clip.webm` is regenerated by `node scripts/make-test-video.mjs`.
Headless Chromium can't decode e621's VP9 videos, so video playback in the live smoke only checks
metadata and timing. Check real video playback in a normal browser.

### Regenerating the screenshots

```bash
pnpm screenshots
```

Runs [`scripts/readme-screenshots/shots.ts`](scripts/readme-screenshots/shots.ts) against the e2e mock
with generated, blurred SVG characters and writes `docs/screenshots/*.png`. It reuses a dev server on port 3621
if one is running; `E6_PORT=3751 pnpm screenshots` picks another port. The Inkbunny shots use the same art behind
`e2e/ib-mock.ts`: a fake picture Worker, and a failure if anything asks inkbunny.net or `*.metapix.net`.
