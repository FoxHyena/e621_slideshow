# SEO: can eLicks21 rank for "e621 slideshow"?

Research for Path A, 2026-11-30. The question: how well can eLicks21 (https://e621.cumdump.dog) rank for
"e621", "e621 slideshow", "e621 viewer / client / app", "e621 following feed" and similar searches?
This is analysis only. No app code changed.

Evidence tags: **[V]** checked this session (the repo, the live site fetched as Googlebot, the bundled
Next 16.3.8 docs, or a cited page). **[M]** from general knowledge or a search summary, not checked
here. Treat [M] as a pointer and check it before acting on it.

**The short answer.** Today the site cannot rank for anything. Every page tells search engines
`noindex, nofollow` (`src/app/layout.tsx:14`, live on the site), and that tag has been there since the
first commit (`aecc405`). No decision in DECISIONS.md records why. Once that is lifted for the right
pages, "e621 slideshow" and "e621 client/viewer/app" are winnable: the pages that rank for them now are
a browser extension, an itch.io app and some GitHub repos. Ranking for plain "e621" next to e621.net
itself is not realistic and is not worth planning around.

## Do these, in order

| # | Change | Impact | Effort | Files |
|---|---|---|---|---|
| 1 | **Let `/` and `/features` be indexed; keep every app screen `noindex`.** Leave the root layout's `robots: { index: false, follow: false }` as the safe default (new routes stay hidden), and override it with `robots: { index: true, follow: true }` on the two landing pages. | **Blocker.** Nothing else on this list counts until it ships. | 15 min | `src/app/layout.tsx` (keep), `src/app/page.tsx`, `src/app/features/page.tsx` |
| 2 | **Put real words in the HTML of `/` and `/features`.** Both answer with an empty `<body>` today: the shell is `ssr: false`, so a crawler without JS sees no heading, no text and no links. For `/features`, render the same copy the shell draws (the head, the groups and rows, one `<h1>`) as server-only markup. (As built in FoxHyena/e621_slideshow#68, it shows only without scripts; with them the shell draws the page.) `/` has no screen of its own (the shell's boot, `src/nav/boot.ts`, moves it to Following), so its text has to be written for it. The signed-out Following card's words ("Follow the artists you love", "See their new posts first, all in one feed.") are a ready start. Any new words, and a share card for `/` (DESIGN.md says that card is "Not drawn"), are the designer's and the owner's call. Use plain `<a href>` links between `/` and `/features`. Move the features rows (`GROUPS` in `src/screens/Features.tsx`) into a shared data module so both renderings read one source. | **High.** Google can render JS, but that render is queued and less reliable, and Bing and the others render less. Without text, the page has nothing to rank on. | 2–3 h, plus checking that the shell covers the markup cleanly | `src/app/page.tsx`, `src/app/features/page.tsx`, `src/screens/Features.tsx` (export the data), `src/app/globals.css` (hide the markup once the shell is up) |
| 3 | **Titles, descriptions and canonicals with the words people search.** Every page's title is "eLicks21" now. Suggested: in the root layout, `title: { default: "eLicks21: an unofficial e621 slideshow and following feed", template: "%s · eLicks21" }` and `metadataBase: new URL("https://e621.cumdump.dog")`. `/` is the layout's own segment, so it gets the default and the template doesn't apply. In `/features`, `title: "What's inside"` gives "What's inside · eLicks21". Use `title.absolute: "What's inside eLicks21"` instead if the tab should match the owner-locked share title (DESIGN.md "The features page"). Descriptions name the features in plain words: following feed, For You, slideshow, comics, installable app. Put `alternates: { canonical: "/" }` in `src/app/page.tsx` and `"/features"` in its page, **not in the layout**: metadata merges shallowly, so a layout canonical would make every app route declare `/` as its canonical. The `/features` share card is designed and owner-locked (DESIGN.md "The features page", 2026-11-30) but not built; building it as `src/app/features/opengraph-image.tsx` makes shared links look right. | **High.** The title is the strongest on-page signal and the text people see in results. | 30 min (card: 1–2 h more) | `src/app/layout.tsx` (title, `metadataBase`), `src/app/page.tsx`, `src/app/features/page.tsx`, new `src/app/features/opengraph-image.tsx` |
| 4 | **Add `robots.ts` and `sitemap.ts`.** Both return 404 today. robots: allow everything, disallow `/media/` (the e621 file proxy in `next.config.ts`, so crawlers don't pull explicit files through Vercel), and name the sitemap. **Don't disallow the `noindex` routes:** a crawler has to fetch a page to see its `noindex`. Sitemap: `/` and `/features` only. | **Medium.** Speeds up discovery; the `/media/` rule saves bandwidth. | 20 min | new `src/app/robots.ts`, new `src/app/sitemap.ts` |
| 5 | **Verify the site in Google Search Console and Bing Webmaster Tools, then submit the sitemap.** A Domain property for `cumdump.dog` (a DNS TXT record) covers the subdomain; or set `verification: { google: "…" }` in the root metadata. Bing can import the Search Console property. After #1–#4 ship, run URL Inspection on `/` and `/features` and read "View crawled page" to confirm the text and the `index` tag. | **Medium.** Not a ranking factor, but it's the only way to see whether the pages are indexed and which searches show them. | 15 min, owner (needs DNS or the account) | `src/app/layout.tsx` only if you use the meta tag |

### Later, smaller wins

1. **GitHub repo description and topics** (2 min). Today the description is just "eLicks21" and there
   are no topics [V]. Description: "eLicks21: an unofficial e621 client: following feed, For You, and a
   slideshow player. PWA." Topics: `e621`, `e621-client`, `slideshow`, `pwa`, `furry`, `nextjs`.
2. **Publish the userscript where e621 users look for them.** `public/e621-slideshow.user.js` adds a
   button to e621 itself. Greasy Fork sends scripts for adult sites to its adult mirror, Sleazy Fork [M];
   a listing there with the site as its homepage is a relevant link and a place people find tools.
   Then add a listing on AlternativeTo under its `e621` tag [V: the tag page exists] and a post in
   r/e621. Check each place's rules on self-promotion first [M].
3. **e621's own forum.** No official e621 wiki page that lists third-party tools turned up in search
   [V: searched, none found]. e621.net is behind Cloudflare, so it wasn't read directly. A forum thread
   about the app is the most relevant link there is. Check e621's rules on advertising before posting [M].
4. **JSON-LD `WebApplication` on `/features`** (20 min). Name, url, description,
   `applicationCategory: "MultimediaApplication"`, `operatingSystem: "Web browser"`,
   `offers: { price: 0 }`, `isAccessibleForFree: true`. Render it as a `<script type="application/ld+json">`
   with `<` escaped, as the bundled Next guide shows (`02-guides/json-ld.md`) [V]. Google's software rich
   result needs ratings or reviews, which the app doesn't have, so expect no rich snippet [M]. It still
   tells engines plainly what the page is.
5. **The adult rating tag.** Don't put `rating: adult` on `/` or `/features`: they show no art.
   If an app screen is ever indexed, it should carry the tag (see "Adult content" below).

## Where it stands

| Check | Today | Evidence |
|---|---|---|
| Indexing allowed | **No.** `<meta name="robots" content="noindex, nofollow">` on every page, from `src/app/layout.tsx:14`. No `X-Robots-Tag` header. | [V] live HTML of `/features` and `/post/1` as Googlebot; `git log -S` |
| Status codes | `/`, `/following`, `/features`, `/for-you`, `/artists`, `/post/1`: 200. An unknown path: 404 (`not-found.tsx`). `/robots.txt` and `/sitemap.xml`: **404**. `/manifest.webmanifest`: 200. | [V] curl as Googlebot |
| What a crawler without JS sees | `<title>eLicks21</title>`, the shared description, and an **empty body**: no heading, no text, no links. The shell is `dynamic(..., { ssr: false })` (`src/shell/ClientShell.tsx`), and every `page.tsx` returns `null`. | [V] |
| Titles and descriptions | One title ("eLicks21") and one description ("Follow artists on e621 and play their new posts. An unofficial browser for e621.") for every route. The shell never sets `document.title` per screen. | [V] |
| Canonical / `metadataBase` | None in the root layout. `/post/[id]` sets `metadataBase` from the request's host. | [V] `src/lib/e621/preview.ts` |
| Open Graph / Twitter | Only `/post/[id]`, via `generateMetadata`: the artist's name, score and favourites, the post's sample picture or a drawn card. Works live (checked on post 5000000 as Twitterbot). No card for `/` or `/features`; no `opengraph-image` file anywhere. | [V] |
| Metadata in `<head>` for crawlers | Yes, where it matters. `/` and `/features` are prerendered, so their tags are always in the head (prerendered pages don't stream metadata). Only `/post/[id]` is dynamic. There, `htmlLimitedBots` in `next.config.ts` puts the tags in the head for Bing, DuckDuckGo, Yandex and the chat apps. Its `Google-[\w-]+` / `[\w-]+-Google` patterns don't match plain `Googlebot`, which gets them streamed. That's fine: Googlebot runs JS and reads streamed metadata. | [V] config; Next docs `14-metadata-and-og-images.md`, `generate-metadata.md` "Streaming metadata" |
| Internal links | Tabs, sidebar and the landing's "See what it does" are `<button>`s that push routes, not `<a href>`. A crawler can't follow them. | [V] `src/screens/Following.tsx` `Landing` |
| Headings | Screens have one `<h1>` each (`TitleRow`), but only after JS. The landing card's line is an `<h2>`. | [V] |
| Structured data | None. | [V] |
| PWA manifest | Good: name, description ("…An unofficial browser for e621."), icons, `start_url: /following`. Not a ranking factor [M]. | [V] `src/app/manifest.ts` |
| Caching | Pages are prerendered and served from Vercel's cache (`x-vercel-cache: HIT`), so they answer fast. | [V] response headers |

**`/` today.** It serves an empty page; the shell then moves the address to `/following` with
`history.replaceState` (`src/nav/routes.ts`, `src/nav/history.ts`), keeping any share or launch-link
params. Google treats `window.location` changes as redirects; whether it treats a `replaceState` the
same way isn't documented [M]. Change #2 gives `/` its own text and #3 its own canonical, so the
question stops mattering. Confirm with URL Inspection after shipping. Don't change what `/` does for
people: share and launch links must keep working (PRODUCT.md).

**Why only `/` and `/features`.** Those two pages are the app's own words with no art in them. App
screens (`/following`, `/for-you`, `/artists`, `/artist/*`, `/search`, `/favorites`, `/settings/*`,
`/comic/*`, `/post/*`) show e621's posts, mostly explicit. Indexing them would copy e621's content
(duplicate, thin pages that won't rank anyway). It would also put explicit pictures in image search
under this site's name, and send crawler traffic through the server's e621 lookups for post previews.
Keep them `noindex`. Keeping the root layout's `noindex` as the default and opting the two pages in
does that with the fewest edits. Next merges metadata shallowly, segment by segment: a `robots` set
in the page replaces the layout's whole `robots` (`03-api-reference/04-functions/generate-metadata.md`,
"Merging") [V].

## What to aim for

| Search | Realistic? | Who ranks now / why |
|---|---|---|
| e621 | **No.** | e621.net, e926.net, Wikipedia, Reddit [M]. A third-party client won't outrank the site it's named after, and shouldn't try to look like it. |
| e621 slideshow | **Yes.** Best target. | Booru Slideshow (a multi-site browser extension), E621 Post Viewer (an itch.io app), e621rooshow (a Windows app on GitHub) [V: search results]. None is a web app you can open on a phone. |
| e621 app / client / viewer | **Likely, in time.** | Material e621 (an open-source PWA), e6Hub, E6 Web Client (GitHub), Fluff (Microsoft Store), Android apps [V: search results; [M] for which rank first]. Mostly repos and store pages, few landing pages. |
| e621 following feed, e621 new posts from artists, e621 subscriptions app | **Yes**, low volume [M]. | Almost nothing targets these. These are the app's main feature, so put the words in the title and the copy. |
| e621 pwa, e621 iphone app | **Yes**, low volume [M]. | Same. "Installable on iPhone and Android" belongs in the features copy. |

"eLicks21" itself will rank first for its own name as soon as indexing is on. People who find it
through Reddit or the forum will search for it by that name.

## Adult content

- **Google asks explicit pages to say so.** Pages with sexually explicit content should carry
  `<meta name="rating" content="adult">` (or the RTA label, or the same as an HTTP header). SafeSearch
  filters every page that has it, whatever the page shows. If a site mixes explicit and non-explicit
  pages, Google may treat the whole site as explicit [V:
  [Google, guidelines for sites with explicit content](https://developers.google.com/search/docs/specialty/explicit/guidelines)].
  So: no rating tag on `/` and `/features` (no art), and the tag on any app screen that's ever indexed.
- **Expect the whole site to count as explicit anyway.** The domain name, the e621 subject and what
  the app shows after JS all point that way [M]. Next.js lets you add the tag with
  `other: { rating: "adult" }` [V: generate-metadata.md, `other`].
- **What that costs.** Google's "Filter" setting (forced for signed-in minors and on many school and
  work networks) hides explicit sites. Its default for adults blurs explicit images but still shows
  results [M]. Bing's default (Moderate) filters adult images and video but not text results; Strict
  filters everything, and users under 18 may be set to Strict [V:
  [Microsoft, blocking explicit content with SafeSearch](https://support.microsoft.com/bing/blocking-explicit-content-with-safesearch)].
  Everyone who could use the app (adults with an e621 account) can see it. Nothing to fix, but don't
  expect traffic from filtered searches.
- **Keep it plainly unofficial.** Titles lead with "eLicks21" and say "unofficial". Using "e621" to
  describe what the app works with is fine; naming the app "e621 Slideshow" or using e621's logo or
  colours as branding is not. The current copy already does this right ("An unofficial browser for
  e621", "Not made by or affiliated with e621" in the README) [V].

## Performance

- **Already guarded.** `e2e/budgets.spec.ts` holds a cold `/following` load to ≤ 200 KB of JS and CLS
  under 0.01 [V].
- **Field data won't exist for a while.** Core Web Vitals in ranking come from Chrome's real-user data
  (CrUX), which only covers pages with enough visits [M]. At today's traffic there's none, so this
  signal is neutral. Keep the budget anyway.
- **The landing change leaves LCP as it is.** As built (FoxHyena/e621_slideshow#68), the plain HTML
  (#2) shows only without scripts, so people opening `/` never see a sign-in card flash before the app.
  Showing it until the shell mounts would have painted text sooner, at the cost of that flash. The
  markup is server-only: on the production build a cold `/following` measured 192.1 KB of JS, CLS 0.

## Not in scope here

- No app code changed. #1–#4 touch shared layout and route files, and the owner decides whether to do
  them.
- Not checked: how Google actually renders `/` today (needs Search Console, #5), search volumes (needs
  a keyword tool), and e621's forum rules (e621.net isn't readable from here).

## Sources

- Bundled Next 16.3.8 docs: `01-app/01-getting-started/14-metadata-and-og-images.md`,
  `01-app/03-api-reference/04-functions/generate-metadata.md`,
  `01-app/03-api-reference/03-file-conventions/01-metadata/robots.md` and `sitemap.md`,
  `01-app/02-guides/json-ld.md` [V].
- [Google: guidelines for sites with explicit content](https://developers.google.com/search/docs/specialty/explicit/guidelines) [V: summary].
- [Microsoft: blocking explicit content with SafeSearch](https://support.microsoft.com/bing/blocking-explicit-content-with-safesearch) [V: summary].
- Competitors from search: [Booru Slideshow](https://addons.mozilla.org/firefox/addon/booru-slideshow-official/),
  [E621 Post Viewer](https://kc-astro.itch.io/e621pv), [e621rooshow](https://github.com/elpechos/e621rooshow/),
  [Material e621](https://sourceforge.net/projects/material-e621.mirror/), [E6 Web Client](https://github.com/Ivannivi/e6client),
  [AlternativeTo: e621 tag](https://alternativeto.net/browse/all/?tag=e621) [V: listed in results, pages not opened].
