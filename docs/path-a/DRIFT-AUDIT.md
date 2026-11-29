# Drift audit, 2026-11-28

Asked by the owner: "I worry a little bit we're starting to have some component drift, could you do a
wholistic analysis at this point to check for anything we need to fix? Both in our design and in code
vs design".

**What was compared:** the code on main (`6cf53c7`) against DESIGN.md and UX.md, and the mock
(`mocks/screens-v6.html`) against itself and DESIGN.md. Code was read, not run. The builder's open
work on comics part two is not included.

**How sure:** "read" means I read both the spec line and the code line myself. "reviewer" means one
of three review passes reported it with line numbers and I did not re-read it.

`css` below is `src/app/globals.css`.

## The short answer

- The mock is consistent. 193 component classes measured; none has two corner sizes, heights or type
  styles except where a written rule says so.
- The new screens in code are built from shared classes and tokens, and their colours and type sizes
  match the spec one by one. There is no Tailwind restyling in `src/screens`, `src/feed`, `src/shell`
  or `src/player`.
- Drift is real in three places: (1) the old app is still shipped and leaks its amber into new
  screens, (2) a handful of shared parts are copied by hand instead of shared, (3) the spec has stale
  sentences that now contradict newer rules.

## A. Code differs from the spec, and a user can see it

| # | What | Spec | Code | Sure |
|---|---|---|---|---|
| A1 | **The loading spinner on new screens is the old amber `#fcb328`, not gold.** Shows on For You, Tune, the post page, the player and the viewer. Breaks the One Gold Rule. | Gold `#E8C446` is the one accent | `components/Loader.tsx:136,148,176,180,267,308` (`stroke-accent`, `bg-accent`); `css:260,312` | read |
| A2 | **A disabled button is a button at 50%**, still with its lip and icon. | DESIGN.md:714 "Panel fill, Muted label, the panel's top light, no lip, and no icon" | `css:2341` `.btn-gold:disabled`, `css:5105` `.btn-tonal:disabled`. Only `.first-cta .btn-gold:disabled` (`css:5859`) is right. | read |
| A3 | **Tags in search suggestions and the blacklist box use e621's raw colours**, not the app's. | DESIGN.md:566 character `#00C900`, species `#F3946B`, copyright `#EE7BEE`, lore `#5FDB5F` | `lib/e621/types.ts:120-130` (`#0a0`, `#ed5d1f`, `#d0d`, `#228822`), used raw at `TagInput.tsx:236,278`, `TagActions.tsx:159` | read |
| A4 | **The toast's words are the system face at 400**, and a two-line toast has 27 corners. | DESIGN.md:939 "radius 22 either way"; 941 "Message: callout" (Fredoka 600) | `css:7033` `font-family: var(--font-sans)`; `css:7140` sets no weight; `css:7077` `border-radius: 27px` | read |
| A5 | **Artists rows and Saved-search rows have no pointer hover and press as a flat rectangle.** They are the app's busiest list. | DESIGN.md:1060, the "Inset" wash | `css:5907-5918` `.artist-row-open`, `css:3090-3105` `.saved-open`; the shared wash is wired only to `button.list-row` (`css:7407`) | read |
| A6 | **Results' ⋯ menu is a titled sheet called "Results"**, a third menu shape. | A screen's ⋯ is the chip's dropdown (DESIGN.md:755) | `screens/FeedScreens.tsx:266` `<Sheet title="Results" pop>` | read |
| A7 | **Four Fredoka rules ask for weight 700**, which is not loaded, so the browser fakes it. | DESIGN.md:585 "500 and 600 only… Never 700" | `css:2486`, `2502`, `6697`, `6763` | read |
| A8 | **Search suggestions' dividers run to the panel's edge.** | DESIGN.md:763 dividers stop 16 before the edge | `css:4588-4595` `right: 0` | read |
| A9 | **The sidebar's Search field has 12 corners.** The mock draws a capsule. | DESIGN.md:672 "Fields are capsules too" | `css:802` `border-radius: var(--radius-field)` (12) | read |
| A10 | The large title's letter-spacing is −0.01em. | DESIGN.md:594 −0.005em | `css:1309`; the right token exists and is unused | read |
| A11 | A ⋯ sheet row has 16 on its right; its divider stops at 14. | DESIGN.md:752 "14 side padding" | `css:2808` `padding: 0 16px 0 14px` | read |
| A12 | Two different ⋯ buttons: muted with hover on a post, Link Blue with no hover or press on rows and artist cards. | DESIGN.md:680 "⋯ (36, muted)" | `css:1703` `.post-menu`, `css:4392` `.row-more` | read (colour), reviewer (hover) |
| A13 | The Play count is weight 600. | DESIGN.md:724 footnote-rounded (500) | `css:4150` | reviewer |
| A14 | Keyboard shortcuts lists the player's keys, not the app's (J K, Enter, G, /). | DESIGN.md:976 | `screens/SettingsPages.tsx:560-570` | reviewer |
| A15 | Hidden artists rows read "Hidden from suggestions", not when ("Hidden 2 days ago"). The store keeps no date. | DESIGN.md:974 | `screens/SettingsPages.tsx:540` | reviewer |
| A16 | Search's "Your favorites" row has no count. | DESIGN.md:797 "1,284 posts" | `screens/SearchScreen.tsx:119` | reviewer |
| A17 | Settings › App has no note that links still open in Safari. | DESIGN.md:975 | `screens/SettingsPages.tsx:709-735` | reviewer |
| A18 | A field used as a button (the search in the Results header) is Fredoka 600, so it does not look like the field. | DESIGN.md:769 "looks the same" | `css:4528` `button.field6` | reviewer |

## B. Structure: the places drift will keep coming from

| # | What | Where | Sure |
|---|---|---|---|
| B1 | **The old one-page app is still shipped**, behind Settings › App › "Classic slideshow". About 2,400 lines with its own segmented control, selects, sliders, tag chips and the amber palette (about 80 legacy-token uses and 390 Tailwind-default classes). The row is not in DESIGN.md. DECISIONS.md:732 records it as kept "until its 66 e2e flows are ported". A1 is this leaking out. | `screens/SettingsPages.tsx:738`, `shell/Shell.tsx:270-278`, `components/App.tsx`, `SettingsPanel.tsx`, `Feed.tsx`, `Gallery.tsx` | read (the row), reviewer (counts) |
| B2 | **The glass-on-art recipe is written out eight times.** The values agree today. Only one copy has the pointer's brighter rim. | `css:3285`, `3323`, `1775`, `1757`, `5026`, `2124`, `7526`, `2542` | reviewer |
| B3 | **The switch row is hand-written six times**, with one helper nobody else uses. | `SettingsPages.tsx:90`, `FilterSheets.tsx:119`, `sheets.tsx:104`, `Tune.tsx:264`, `SignIn.tsx:178` | reviewer |
| B4 | The ⋯ sheet's context line and its "Open on e621" row are copied three times; there is no shared part for the 52 row. | `PostMenu.tsx:38`, `ArtistsScreen.tsx:299`, `ArtistPage.tsx:358` | reviewer |
| B5 | Compact tonal buttons are re-sized by hand in four places instead of `data-size="compact"`. | `css:5705`, `6879`, `7011`, `5568` | reviewer |
| B6 | Tokens the spec names but the code writes raw: Player Black (`#000`, 16 times), the floating shadow (5 times), the over-art ring (8 times), and the type roles footnote-rounded, tag and post id. Dead tokens: chrome glass, `--shadow-bar`, `--color-hairline`, five `--spacing-*`. | `css` `@theme` | reviewer |
| B7 | The link preview fetches Fredoka from Google Fonts at request time. | `lib/e621/previewCard.tsx:59` against DESIGN.md:585 | read |

## C. The design itself (mine to fix)

C1 to C7 were corrected in DESIGN.md and UX.md on 2026-11-28 (owner: "Yes, fix and send"). C2 and C7
changed a rule and are the designer's; the owner has not seen them. C6's "Classic slideshow" is
written down as the build's. The owner has since ruled on it: asked whether it should be retired once
its tests are moved over, "Yes" (2026-11-28). That settles B1; A1 does not wait for it.

| # | What | Where |
|---|---|---|
| C1 | **Stale: the Media menu is still described as a titled sheet.** Every chip has dropped a dropdown since 2026-11-26. | DESIGN.md:853 against 1069 |
| C2 | **Stale: Results' ⋯ "is the same sheet".** A screen's ⋯ has been a dropdown since 2026-11-27. This is why A6 was built as it was. | DESIGN.md:967 against 755 |
| C3 | **Stale: "Chrome glass… the compact header bar only."** The capsule replaced that band; the code has no chrome glass. | DESIGN.md:574 against 1042 |
| C4 | **Stale: the player "opens paused from a tap on an image".** A tap opens the viewer. | UX.md:428 |
| C5 | **Tune's section does not list what is built there:** the "Taste or popular" card, "Search further" and "Filter artists", and the Pinned / Searched / Not searched / Muted headings. They are in DECISIONS.md only. | DESIGN.md:806 |
| C6 | Not in DESIGN.md at all: the "Classic slideshow" row, and the signed-out account row on Settings' first page. | DESIGN.md:823, 975 |
| C7 | The spec says inputs use Body 15; the code uses 16, which stops iPhones zooming the page. The spec should say 16 for typed text. | DESIGN.md:599, `css:4489` |
| C8 | Menus have three shapes by rule: the action sheet (52 rows), the dropdown (56 rows with wells), the one-choice track (44 rows). Each was seen by the owner. It is still where drift landed first (A6). | DESIGN.md:752, 755, 840 |
| C9 | New from me this week, each a small variant of something that exists: a glass button with words (the comic's end slide), and the comic's page tiles at 16 corners where the Pages sheet's thumbs have 8. Both follow the corner rule; neither is drift yet. | mock, "Comics, part two" |

## Not checked

- The running app in a browser. Nothing here is a measurement of what renders.
- The feed screens (Following, For You, Favorites, Results) as whole screens, the sign-in sheet, and
  raw paddings, gaps and motion timings.
- The builder's open branch for comics part two.
