import type { Page } from "@playwright/test";
import { IB_TEST_PASSWORD, IB_TEST_USER, expect, ibOn, ibSignedIn, mockInkbunny, siteIs, test, type IbMock, type IbMockSub } from "./ib-mock";
import { defaultSpecs, mockE621, type MockPostSpec } from "./mock";

/**
 * Phase 5, the mocked half (docs/inkbunny/GOAL.md, TESTING.md "Phase 5 — manual pass (mocked)"): a walk of every
 * screen at 375x812 and 1280 with the page's console errors and page errors collected and asserted empty, and
 * the break-ui worst cases (long names, 0 / 1,911 unread, 51-page comics, huge counts, emoji and spaces in
 * keywords, missing fields) with a layout audit: nothing wider than the viewport, no text spilling out of its box.
 *
 * Screenshots go to `E6_SHOTS` when it is set (otherwise only the assertions run). Placeholder art only.
 */
const SHOTS = process.env.E6_SHOTS;
const SIZES = [
  { tag: "375", viewport: { width: 375, height: 812 } },
  { tag: "1280", viewport: { width: 1280, height: 800 } },
];

/** A failed request logs "Failed to load resource" by itself: a screen that is meant to fail says so with `expectFailures`. */
interface Watch {
  errors: string[];
  expectFailures: () => void;
}
function watch(page: Page): Watch {
  const errors: string[] = [];
  let failures = false;
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (failures && m.text().startsWith("Failed to load resource")) return;
    errors.push(`console: ${m.text()}`);
  });
  return { errors, expectFailures: () => void (failures = true) };
}

async function shot(page: Page, tag: string, name: string, settle = 900) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(settle);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag}-${name}.png`, animations: "disabled" });
}

/**
 * What breaks the layout: the page scrolling sideways, and any visible box reaching past the viewport's
 * right edge (outside a scroller meant to scroll sideways and outside fixed overlays that clip themselves).
 */
async function audit(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w + 1) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${w}`);
    const scrollsX = (el: Element | null): boolean => {
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if ((o === "auto" || o === "scroll" || o === "hidden" || o === "clip") && p.scrollWidth >= p.clientWidth) return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll("body *")) {
      // the tab bar's secret Goo tab waits off to the side on purpose; SVG parts are drawn, not laid out
      if (el instanceof SVGElement || el.closest('[class*="tube"], [data-testid^="tab-"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.position === "fixed") continue;
      if (r.right > w + 1 && !scrollsX(el.parentElement)) out.push(`past the right edge by ${Math.round(r.right - w)}px: <${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") ?? el.className}> "${(el.textContent ?? "").slice(0, 40)}"`);
      // a text box whose own text is wider than it is, and not clipped on purpose (ellipsis / clamp)
      // (a button's touch area is a pseudo-element past its box on purpose, and counts in its scroll width)
      if (el.tagName !== "BUTTON" && el.tagName !== "A" && el.children.length === 0 && (el.textContent ?? "").trim() && el.scrollWidth > el.clientWidth + 1 && cs.overflowX === "visible" && cs.display !== "inline")
        out.push(`text spills out of its box by ${el.scrollWidth - el.clientWidth}px: <${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") ?? el.className}> "${(el.textContent ?? "").slice(0, 40)}"`);
    }
    return out.slice(0, 8);
  });
}

test.setTimeout(120_000);
const A = "Fox_Painter";
const e621In = (page: Page) =>
  page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("e6ss:v1:creds", JSON.stringify({ username: "tester", apiKey: "goodkey" }));
    }
  });

for (const { tag, viewport } of SIZES) {
  test.describe(`${tag}: Inkbunny off`, () => {
    test.use({ viewport });

    test("every e621 screen: no Inkbunny words, no Inkbunny code, no /ib request, no console errors", async ({ page, hosts }) => {
      hosts.allowE621();
      const w = watch(page);
      const comic: MockPostSpec[] = [2003, 2001, 2005, 2002, 2004].map((id) => ({ id, pools: [77], artist: "mossy_otter" }));
      const e6 = await mockE621(page, [...comic, ...defaultSpecs()]);
      e6.pools = [{ id: 77, name: "Riverbank_Tales", post_ids: [2003, 2001, 2005, 2002, 2004] }];
      e6.subscriptions = ["mock_artist"];
      e6.lastSeen = 1140;
      e6.setFavorites(defaultSpecs(20));
      await e621In(page);
      const ibRequests: string[] = [];
      const withMarker: string[] = [];
      page.on("request", (r) => new URL(r.url()).pathname.startsWith("/ib/") && ibRequests.push(r.url()));
      page.on("response", async (r) => {
        if (r.request().resourceType() === "script" && (await r.text().catch(() => "")).includes("ib-chunk-v1")) withMarker.push(r.url());
      });
      const screens: [string, string, string][] = [
        ["following", "/following", "post-card"],
        ["for-you", "/for-you", ""],
        ["tune", "/for-you/tune", ""],
        ["artists", "/artists", ""],
        ["artist", "/artist/mock_artist", "post-card"],
        ["results", "/search?tags=wolf", "post-card"],
        ["favorites", "/favorites", "post-card"],
        ["post", "/post/1150", ""],
        ["comic", "/comic/77", ""],
        ["viewer", "/search?tags=wolf&view=1149", "viewer-stage"],
        ["features", "/features", ""],
        ["settings", "/settings", ""],
        ["settings-content", "/settings/content", ""],
      ];
      for (const [name, url, wait] of screens) {
        await page.goto(url);
        if (wait) await page.getByTestId(wait).first().waitFor({ timeout: 10_000 }).catch((e) => Promise.reject(new Error(`${url}: ${wait} never showed (${e})`)));
        await shot(page, tag, `off-${name}`, 700);
        // Settings says where Inkbunny is turned on (the Sources row): the one place it is named
        if (name !== "settings") expect((await page.locator("body").innerText()).match(/inkbunny/i), `${url} names Inkbunny`).toBeNull();
        expect(await audit(page), `${url} layout`).toEqual([]);
      }
      // the player in every style
      for (const style of ["classic", "prints", "kenburns", "collage", "reflections"]) {
        await page.addInitScript((s) => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ style: s, intervalSec: 60 })), style);
        await page.goto("/search?tags=wolf&play=1150");
        await page.getByTestId("player").waitFor();
        await page.keyboard.press("ArrowRight");
        await shot(page, tag, `off-player-${style}`, 900);
      }
      expect(withMarker, "an Inkbunny script was fetched").toEqual([]);
      expect(ibRequests, "something was asked of /ib").toEqual([]);
      expect(w.errors).toEqual([]);
    });

    test("Settings › Sources names Inkbunny only as a switch, off", async ({ page }) => {
      const w = watch(page);
      await mockE621(page);
      await page.goto("/settings/sources");
      await page.getByTestId("sources-ib-switch").waitFor();
      await shot(page, tag, "off-sources", 500);
      await expect(page.getByTestId("sources-ib-switch")).not.toBeChecked();
      expect(w.errors).toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------
// break-ui: worst cases, driven through the mocks (the skill's demo toggle is the mock here)
// ---------------------------------------------------------------------------------------------------------
const LONG_NAME = "Wolfgang_Amadeus_Maximilian_Unbreakable_Username_01";
const UNBREAKABLE = "Superlongunbreakablekeywordwithoutanyspacesthatkeepsgoingandgoingandgoingforever";
const TITLE_LONG = "A very long title that goes on and on and on, because some artists really do write whole sentences here, and then some more words to be sure it wraps to many lines";
const TITLE_NOSPACE = "Thistitlehasnospacesatallandkeepsgoingpastanythingacardcouldhold_and_more_and_more";
const URLISH = "https://example.test/a/really/long/path/that/never/breaks/because/it/has/no/spaces/at/all/and/keeps/going/and/going";
const BBCODE = `[b]Bold[/b] [i]italic[/i] [u]under[/u] ${UNBREAKABLE}\n\n[url=${URLISH}]${URLISH}[/url]\n\n[quote]quoted text[/quote]\n[center]centred[/center]\n[size=40]BIG[/size] [color=red]red[/color]\n${"Lorem ipsum dolor sit amet. ".repeat(40)}`;
const MANY_KEYWORDS = [
  "red fox",
  "🦊 fox 🐺 wolf 🐾",
  UNBREAKABLE,
  "a keyword with many many words in it that will need to wrap onto several lines inside its chip",
  "日本語のキーワード",
  "مرحبا بالعالم",
  ...Array.from({ length: 50 }, (_, i) => `tag ${i} with space`),
];

const worst = (): IbMockSub[] => [
  { id: 9000, artist: LONG_NAME, title: TITLE_LONG, favs: 2_000_000_000, pages: 51, comic: true, description: BBCODE, keywords: MANY_KEYWORDS },
  { id: 8999, artist: LONG_NAME, title: TITLE_NOSPACE, favs: 0, keywords: [] },
  { id: 8998, artist: LONG_NAME, title: "🦊🦊🦊 emoji title 🐺🐺🐺 日本語のタイトル مرحبا", favs: 1, pages: 2, keywords: ["🦊 fox 🐺"] },
  { id: 8997, artist: LONG_NAME, title: "", favs: 12_345_678, keywords: ["x"] },
  { id: 8996, artist: "x", title: "One-letter artist", favs: 1_911 },
  { id: 8995, artist: LONG_NAME, title: "No pictures anywhere", favs: 3, pages: 1 },
  { id: 8500, artist: LONG_NAME, scraps: true, title: TITLE_NOSPACE },
  ...Array.from({ length: 12 }, (_, i): IbMockSub => ({ id: 8400 - i, artist: LONG_NAME, title: i % 2 ? TITLE_LONG : `Plain ${i}`, favs: i * 1000 })),
];

async function setupWorst(page: Page, list: IbMockSub[] = worst()): Promise<IbMock> {
  await mockE621(page);
  const mock = await mockInkbunny(page, list);
  mock.users = [
    { id: "77", value: LONG_NAME },
    { id: "78", value: "x" },
    { id: "79", value: UNBREAKABLE },
  ];
  mock.favorites = { "77": [9000, 8999, 8998] };
  mock.keywords = [
    { value: "🦊 fox 🐺 with a long keyword that needs to wrap in the suggestion row", count: 2_345_678_901 },
    { value: UNBREAKABLE, count: 0 },
    { value: "red fox", count: 1 },
  ];
  // Inkbunny leaves fields out: a missing icon, thumbnails and sizes, an unreadable count (the adapter must cope)
  mock.mutate = (s) => {
    if (s.submission_id === "8995") {
      delete s.user_icon_url_large;
      delete s.favorites_count;
      delete s.keywords;
      delete s.pagecount;
      for (const f of s.files as Record<string, unknown>[]) {
        for (const k of Object.keys(f)) if (k.startsWith("thumb")) delete f[k];
        delete f.screen_size_x;
        delete f.screen_size_y;
        delete f.full_size_x;
        delete f.full_size_y;
      }
    }
  };
  await ibOn(page);
  return mock;
}

for (const { tag, viewport } of SIZES) {
  test.describe(`${tag}: break-ui worst cases`, () => {
    test.use({ viewport });

    test("guest screens: feed, comic, post, reader, viewer, player, search", async ({ page }) => {
      const w = watch(page);
      await setupWorst(page);
      const problems: string[] = [];
      const look = async (name: string, wait?: string, settle = 900) => {
        if (wait) await page.getByTestId(wait).first().waitFor({ timeout: 15_000 });
        await shot(page, tag, `w-${name}`, settle);
        for (const p of await audit(page)) problems.push(`${name}: ${p}`);
      };
      await page.goto(`/ib-artist/${LONG_NAME}`);
      await look("artist-gallery", "post-card");
      await page.goto(`/ib-artist/${LONG_NAME}?s=scraps`);
      await look("artist-scraps", "post-card");
      await page.goto(`/ib-artist/${LONG_NAME}?s=favs`);
      await look("artist-favorites", "post-card");
      await page.goto(`/ib-artist/${UNBREAKABLE}`);
      await look("artist-unbreakable-name");
      await page.goto("/ib-artist/x");
      await look("artist-one-letter");
      await page.goto("/ib-post/9000/2");
      await look("post-long");
      await page.getByTestId("post-more").click();
      await page.getByTestId("sheet-post").waitFor();
      await look("post-long-menu", undefined, 500);
      await page.goto("/ib-post/8999");
      await look("post-nospace-title");
      await page.goto("/ib-post/8998");
      await look("post-emoji-title");
      await page.goto("/ib-post/8997");
      await look("post-empty-title");
      await page.goto("/ib-post/8995");
      await look("post-missing-fields");
      await page.goto("/ib-comic/9000");
      await look("comic-51-pages-long-title");
      await page.goto("/ib-comic/9000?read=ib9000.25");
      await look("reader-page-26");
      await page.goto("/ib-post/9000?view=ib9000.1");
      await look("viewer");
      await page.keyboard.press("i");
      await look("viewer-info", undefined, 600);
      await page.goto(`/ib-artist/${LONG_NAME}?play=ib9000.0`);
      await look("player", "player");
      await page.goto(`/ib-artist/${LONG_NAME}?play=ib8995.0`);
      await look("player-missing-fields", "player");
      await page.addInitScript(() => localStorage.setItem("e6ss:v1:site", '"ib"'));
      await page.goto("/for-you");
      await look("popular", "post-card");
      await page.goto("/search");
      await page.getByTestId("ib-search-text").fill("🦊");
      await page.getByTestId("ib-suggest-favs").waitFor({ timeout: 10_000 }).catch(() => {});
      await look("autocomplete-emoji", undefined, 500);
      await page.getByTestId("ib-search-text").fill("red fox");
      await page.keyboard.press("Enter");
      await look("results-spaces", "post-card");
      expect(problems, problems.join("\n")).toEqual([]);
      expect(w.errors).toEqual([]);
    });

    test("signed in: Sources with a long name, the sheet, Artists, a huge unread count, the heart toast", async ({ page }) => {
      const w = watch(page);
      const unread: IbMockSub[] = [
        ...Array.from({ length: 1911 }, (_, i): IbMockSub => ({ id: 20_000 - i, artist: i % 3 ? LONG_NAME : "x", title: i % 2 ? TITLE_LONG : `Plain ${i}`, unread: i < 1900 ? 0.01 + i * 0.003 : 40, ageDays: i < 1900 ? 0 : 40, favs: i * 777 })),
      ];
      const mock = await setupWorst(page, [...worst(), ...unread]);
      await ibSignedIn(page, mock, LONG_NAME);
      mock.watches = [
        { id: "11", name: LONG_NAME },
        { id: "12", name: "x" },
        { id: "13", name: UNBREAKABLE },
      ];
      const problems: string[] = [];
      const look = async (name: string, wait?: string, settle = 900) => {
        if (wait) await page.getByTestId(wait).first().waitFor({ timeout: 15_000 });
        await shot(page, tag, `w-${name}`, settle);
        for (const p of await audit(page)) problems.push(`${name}: ${p}`);
      };
      await page.goto("/settings/account");
      await look("account-long-name", "account-ib");
      await page.getByTestId("account-ib-signout").click();
      await look("sources-long-name-signout-ask", "sign-out-confirm-ib", 600);
      await page.goto("/artists");
      await look("artists-following-long", "ib-watch-row");
      await page.goto("/following");
      await look("inbox-1911", "following-status", 1500);
      const status = await page.getByTestId("following-status").innerText();
      test.info().annotations.push({ type: "inbox count line", description: status.replace(/\s+/g, " ") });
      await page.getByTestId("following-more").click();
      await look("inbox-menu", undefined, 500);
      await page.keyboard.press("Escape");
      await page.getByTestId("post-card").first().getByTestId("card-fav").click();
      await page.waitForTimeout(500);
      await look("inbox-heart-pressed", undefined, 300);
      expect(problems, problems.join("\n")).toEqual([]);
      expect(w.errors).toEqual([]);
    });

    test("the empty inbox (0 unread) and the sign-in sheet with a long typed name", async ({ page }) => {
      const w = watch(page);
      const mock = await setupWorst(page);
      await ibSignedIn(page, mock);
      mock.watches = [{ id: "11", name: LONG_NAME }];
      await page.route("**/ib/api/search.php", async (route) => {
        if (!(route.request().postData() ?? "").includes("unread_submissions=yes")) return route.fallback();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sid: "x", rid: "rid1", page: "1", pages_count: "1", results_count_all: "0", submissions: [] }) });
      });
      const problems: string[] = [];
      await page.goto("/following");
      await page.getByTestId("following-empty").waitFor();
      await shot(page, tag, "w-inbox-0", 500);
      for (const p of await audit(page)) problems.push(`inbox-0: ${p}`);
      // the sheet, signed out, with a name that doesn't fit
      await page.evaluate(() => localStorage.removeItem("e6ss:v1:ib-creds"));
      await page.goto("/settings/account");
      await page.getByTestId("account-ib-signin").click();
      await page.getByTestId("sheet-ib-sign-in").waitFor();
      await page.getByTestId("ib-sign-in-username").fill(`${LONG_NAME}${LONG_NAME}`);
      await page.getByTestId("ib-sign-in-password").fill(IB_TEST_PASSWORD);
      await shot(page, tag, "w-signin-long-name", 700);
      for (const p of await audit(page)) problems.push(`sheet: ${p}`);
      void IB_TEST_USER;
      expect(problems, problems.join("\n")).toEqual([]);
      expect(w.errors).toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------
// Inkbunny: a video, and the player in every style
// ---------------------------------------------------------------------------------------------------------
for (const { tag, viewport } of SIZES) {
  test.describe(`${tag}: Inkbunny video and player styles`, () => {
    test.use({ viewport });

    const setupVideo = async (page: Page) => {
      await mockE621(page);
      const mock = await mockInkbunny(page, [
        { id: 9200, artist: A, mime: "video/webm", title: "Made-up clip" },
        { id: 9100, artist: A, pages: 2, title: "Made-up pair" },
        ...Array.from({ length: 6 }, (_, i): IbMockSub => ({ id: 9000 - i, artist: A })),
      ]);
      // the made-up Worker serves the clip for a path ending in .webm
      mock.mutate = (s) => {
        if (s.submission_id !== "9200") return;
        for (const f of s.files as Record<string, unknown>[]) {
          f.file_url_screen = f.file_url_full = "https://sf.ib.metapix.net/files/full/1/9200_0.webm";
        }
      };
      await ibOn(page);
      return mock;
    };

    test("a video: the card, the viewer (it loads), the player", async ({ page }) => {
      const w = watch(page);
      await setupVideo(page);
      await page.goto(`/ib-artist/${A}`);
      await page.getByTestId("post-card").first().waitFor();
      await shot(page, tag, "v-card");
      // a video plays in the viewer, with its bar (DESIGN.md "A video", main #70; Inkbunny's too since the merge of 2026-12-01)
      await page.goto("/ib-post/9200?view=ib9200.0");
      const video = page.getByTestId("viewer-video");
      await video.waitFor({ timeout: 15_000 });
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { message: "the clip loaded" }).toBeGreaterThanOrEqual(2);
      await expect(page.getByTestId("viewer-stage")).toHaveCount(1);
      await expect(page.getByTestId("video-bar")).toBeVisible();
      await shot(page, tag, "v-post-page", 1500);
      await page.goto(`/ib-artist/${A}?play=ib9200.0`);
      await page.getByTestId("player").waitFor();
      await shot(page, tag, "v-player", 1500);
      expect(w.errors).toEqual([]);
    });

    test("the player in every style, on a multi-page post", async ({ page }) => {
      const w = watch(page);
      const mock = await setupVideo(page);
      // every page of a set plays only from Your favorites (main #83, "Every page in favorites", on by default): the member
      // has favorited every made-up post, and the show opens over that feed
      mock.favorites["4242"] = [9200, 9100, ...Array.from({ length: 6 }, (_, i) => 9000 - i)];
      await ibSignedIn(page, mock);
      await siteIs(page, "ib");
      for (const style of ["classic", "prints", "kenburns", "collage", "reflections"]) {
        await page.addInitScript((s) => localStorage.setItem("e6ss:v1:playback", JSON.stringify({ style: s, intervalSec: 60 })), style);
        // the feed first, then the address (a bare cold `/favorites?play=` can hang: see ib-sets-play.spec.ts `openAt`)
        await page.goto("/favorites");
        await expect(page.getByTestId("post-card").first()).toBeVisible();
        await page.evaluate(() => {
          history.pushState(null, "", "/favorites?play=ib9100.0");
          dispatchEvent(new PopStateEvent("popstate"));
        });
        await page.getByTestId("player").waitFor();
        if (style !== "classic") await page.getByTestId(`${style}-stage`).waitFor();
        await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(-(9100 * 10_000)));
        await page.keyboard.press("ArrowRight");
        await expect(page.getByTestId("player")).toHaveAttribute("data-post-id", String(-(9100 * 10_000 + 1)));
        await shot(page, tag, `p-${style}`, 900);
      }
      expect(w.errors).toEqual([]);
    });
  });
}
