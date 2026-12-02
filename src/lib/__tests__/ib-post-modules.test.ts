import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { makePost } from "./fixtures";
import { file, submission, unsent } from "./ib-fixtures";

/**
 * One Inkbunny post through every module that opens, shares, names, hides, hearts or shows a post
 * (docs/inkbunny/ENGINEERING.md "P6 call sites"; O6.7, O6.9, O6.12, O12.2). Synthetic data only.
 */
const W = "https://ib-worker.test";
type M = typeof import("@/nav/postLinks");
let links: M;
let siteLinks: typeof import("@/nav/siteLinks");
let routes: typeof import("@/nav/routes");
let ids: typeof import("@/lib/ib/ids");
let bl: typeof import("@/lib/query/blacklist");
let ib: Post;
let ib3: Post;
let e6: Post;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", W);
  vi.resetModules();
  const adapt = await import("@/lib/ib/adapt");
  links = await import("@/nav/postLinks");
  siteLinks = await import("@/nav/siteLinks");
  routes = await import("@/nav/routes");
  ids = await import("@/lib/ib/ids");
  bl = await import("@/lib/query/blacklist");
  const first = adapt.adaptSubmission(submission(3812345, { files: [file(0), file(1), file(2)] }))!;
  ib = first;
  ib3 = first.ib!.pages![2];
  e6 = makePost({ id: ids.e6Id(4512345), tags: { artist: ["some_artist"], general: ["wolf"] } });
});
afterAll(() => vi.unstubAllEnvs());

describe("links, shares and names by the post's site (O6.7)", () => {
  it("an Inkbunny post's page, share link and label, and e621's unchanged", () => {
    expect(links.postScreen(ib.id)).toEqual({ kind: "ibPost", sub: 3812345, page: 0 });
    expect(links.postScreen(ib3.id)).toEqual({ kind: "ibPost", sub: 3812345, page: 2 });
    expect(links.postScreen(e6.id)).toEqual({ kind: "post", id: 4512345 });
    expect(links.isPostScreen({ kind: "ibPost", sub: 3812345, page: 2 }, ib3.id)).toBe(true);
    expect(links.isPostScreen({ kind: "ibPost", sub: 3812345, page: 0 }, ib3.id)).toBe(false);
    expect(links.isPostScreen({ kind: "post", id: 4512345 }, e6.id)).toBe(true);
    expect(links.postShareUrl("https://app.test", ib.id)).toBe("https://app.test/ib-post/3812345");
    expect(links.postShareUrl("https://app.test", ib3.id)).toBe("https://app.test/ib-post/3812345/3");
    expect(links.postShareUrl("https://app.test", e6.id)).toBe("https://app.test/post/4512345");
    expect(siteLinks.sitePostUrl(ib3.id)).toBe("https://inkbunny.net/s/3812345");
    expect(siteLinks.sitePostUrl(e6.id)).toBe("https://e621.net/posts/4512345");
    expect(links.postLabel(ib)).toBe("#3812345 · page 1 of 3");
    expect(links.postLabel(ib3)).toBe("#3812345 · page 3 of 3");
    expect(links.postLabel(e6)).toBe("#4512345");
    // the number and the page words apart, so the footnote can set only the number in mono (DESIGN "The Two Voices Rule")
    expect(links.postLabelParts(ib3)).toEqual({ id: "#3812345", page: "page 3 of 3" });
    expect(links.postLabelParts(e6)).toEqual({ id: "#4512345", page: null });
    expect(siteLinks.siteArtistUrl("ib", "some_artist")).toBe("https://inkbunny.net/some_artist");
    expect(siteLinks.siteArtistUrl("ib", "a b")).toBeNull();
  });

  it("every link it writes parses back to the same screen (share, artist, search, play)", () => {
    const back = (url: string) => {
      const u = new URL(url, "https://app.test");
      return routes.parseRoute(u.pathname, u.search, true);
    };
    for (const p of [ib, ib3]) expect(back(links.postShareUrl("https://app.test", p.id)).screen).toEqual(links.postScreen(p.id));
    expect(back(links.postShareUrl("https://app.test", e6.id)).screen).toEqual(links.postScreen(e6.id));
    const artist = links.artistScreen("ib", "some_artist");
    expect(back(routes.screenPath(artist)).screen).toEqual(artist);
    const results = siteLinks.resultsScreen("ib", "red fox");
    expect(back(routes.screenPath(results)).screen).toEqual(results);
    expect(routes.isIbResults((results as { params: string }).params)).toBe(true);
    expect(back(routes.screenPath(siteLinks.resultsScreen("e6", "red_fox"))).screen).toEqual({ kind: "results", params: "tags=red_fox" });
    for (const p of [ib, ib3, e6]) expect(routes.paramId(routes.postParam(p.id))).toBe(p.id);
  });
});

describe("the blacklist on an Inkbunny post (O6.6, UX §15)", () => {
  const hides = (line: string, p: Post) => bl.blacklistedBy(bl.parseBlacklist(line), p) !== null;
  it("`ib:<artist>` hides the Inkbunny artist, never an e621 artist of that name", () => {
    expect(hides("ib:some_artist", ib)).toBe(true);
    expect(hides("ib:some_artist", e6)).toBe(false);
    expect(hides("ib:Some_Artist", ib)).toBe(true);
    expect(hides("ib:other", ib)).toBe(false);
  });
  it("keywords match as tags, lower-cased with underscores", () => {
    expect(hides("red_fox", ib)).toBe(true);
    expect(hides("digital_art", ib)).toBe(true);
  });
});

describe("hearts, pictures, sheets and seeds", () => {
  it("the heart on an Inkbunny post says it needs Inkbunny's sign-in and touches nothing (UX §9, until S2)", async () => {
    const { createFavs } = await import("@/state/favs");
    const add = vi.fn();
    const remove = vi.fn();
    const errors: string[] = [];
    const favs = createFavs(() => ({ username: "x", apiKey: "y" }) as never, (m) => errors.push(m), { add, remove });
    favs.toggle(ib);
    await Promise.resolve();
    expect(errors).toEqual(["Sign in to Inkbunny to favorite"]);
    expect(favs.store.get().overlay.size).toBe(0);
    expect(add).not.toHaveBeenCalled();
  });

  it("a heart's celebration plays only where it lands: e621, signed in (S1e round 2, #2)", async () => {
    browserish();
    const { heartLands } = await import("@/state/favs");
    const { getSession } = await import("@/state/session");
    expect(heartLands(e6)).toBe(false);
    const before = getSession().store.get();
    onTestFinished(() => getSession().store.set(() => before));
    getSession().store.set((s) => ({ ...s, creds: { username: "x", apiKey: "y" } as never }));
    expect(heartLands(e6)).toBe(true);
    expect(heartLands(ib)).toBe(false);
  });

  it("only Inkbunny pictures count toward the trouble probe (ENGINEERING §4)", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 });
    onTestFinished(() => void vi.unstubAllGlobals());
    const flags = await import("@/state/ibFlags");
    flags.resetIbFlags();
    const trouble = vi.fn();
    flags.getIbFlags().onPictureTrouble(trouble);
    for (let i = 0; i < 5; i++) flags.pictureLoaded(e6.id, false);
    expect(trouble).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) flags.pictureLoaded(ib.id, false);
    expect(trouble).toHaveBeenCalledTimes(1);
  });

  it("a ⋯ sheet's name carries an Inkbunny id and reads back", async () => {
    const { postSheet } = await import("@/screens/feedParts");
    expect(postSheet(`post:${ib3.id}`)).toBe(ib3.id);
    expect(postSheet(`tile:${ib.id}`)).toBe(ib.id);
    expect(postSheet(`post:${e6.id}`)).toBe(e6.id);
  });

  it("the stages' seeds take any post; e621's are its id as before", async () => {
    const { kenBurns } = await import("@/lib/slideshow/layout");
    expect(ids.idSeed(e6.id)).toBe(4512345);
    expect(ids.idSeed(ib3.id)).toBe(38123450002);
    const kb = kenBurns(ids.idSeed(ib3.id));
    expect(Number.isFinite(kb.from.scale) && Number.isFinite(kb.to.scale)).toBe(true);
  });
});

/** The stores a component reads (session, favs, follows) want a window and storage: empty ones. */
function browserish() {
  const store = { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 };
  const location = { origin: "https://app.test", hash: "", pathname: "/", search: "" };
  vi.stubGlobal("localStorage", store);
  vi.stubGlobal("sessionStorage", store);
  vi.stubGlobal("location", location);
  vi.stubGlobal("history", { state: null, replaceState: () => {} });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, location, localStorage: store, sessionStorage: store, innerWidth: 1280, innerHeight: 800 });
  onTestFinished(() => void vi.unstubAllGlobals());
}

describe("the card and the slide (UX §0.3, §15; O12.2)", () => {
  const hold = { held: null, close: () => {}, onPointerDown: () => {}, onClick: () => {}, targets: { current: { open: null, search: null, pin: null, blacklist: null } } };
  const card = async (p: Post) => {
    browserish();
    const { PostCard } = await import("@/feed/PostCard");
    return renderToStaticMarkup(
      createElement(PostCard, { post: p, index: 0, mediaHeight: 300, live: false, still: true, now: Date.parse("2026-11-30T00:00:00Z"), hold: hold as never, follow: true, onOpen: () => {}, onMenu: () => {} }),
    );
  };

  it("an Inkbunny card: its label, the artist's own avatar, no score, no Follow pill", async () => {
    // the artist's photo comes from the Inkbunny chunk (a lazy part, the Bends mark meanwhile): ask once so it loads, then render
    await card(ib);
    await import("@/lib/ib/inbox");
    await new Promise((r) => setTimeout(r, 50));
    const html = await card(ib);
    // which site, bold and first; the number alone in mono, the page words in the footnote's face (UX §0.3)
    expect(html).toContain('<b class="post-site" data-testid="post-site">Inkbunny</b> · <time');
    // the "3 pages" pill says the page in a feed: not in the footnote
    expect(html).toContain('<span class="post-id">#3812345</span></span>');
    expect(html).not.toContain("page 1 of 3</span>");
    // the artist in the username's own case
    expect(html).toContain('aria-label="Post 3812345 · page 1 of 3 by Some Artist"');
    expect(html).toContain(`src="${W}/img/usericons/large/1/someone.png"`);
    expect(html).not.toContain("post-score");
    expect(html).not.toContain("follow-pill");
    // the picture is the screen file, through the Worker
    expect(html).toContain(`${W}/img/files/screen/1/0_x_page0.jpg`);
  });

  it("an e621 card keeps its score, its Bends mark and its Follow pill", async () => {
    const html = await card(e6);
    expect(html).toContain('<span class="post-id">#4512345</span></span>');
    // Inkbunny off (the default here): e621's footnote is exactly as it was, no site word
    expect(html).not.toContain("post-site");
    // e621's names read as they always did: "Post 4512345", no "#"
    expect(html).toContain('aria-label="Post 4512345 by some artist"');
    expect(html).toContain('aria-label="Open post 4512345"');
    expect(html).toContain("post-score");
    expect(html).toContain("follow-pill");
    expect(html).not.toContain("mark-photo");
  });

  it("the player's slide shows the screen file, never the full one (O12.2)", async () => {
    const { Media } = await import("@/components/Media");
    const html = renderToStaticMarkup(createElement(Media, { post: ib3, playback: { fit: "contain", quality: "original" } as never, onReady: () => {} }));
    expect(html).toContain(`${W}/img/files/screen/1/2_x_page2.jpg`);
    expect(html).not.toContain("/files/full/");
  });
});

describe("the slideshow's stages take an Inkbunny post in every style", () => {
  it.each(["classic", "kenburns", "prints", "collage", "reflections"])("%s", async (style) => {
    browserish();
    const { default: Stage } = await import("@/components/Stage");
    const html = renderToStaticMarkup(
      createElement(Stage, {
        post: ib3,
        trail: [ib, e6],
        upcoming: [ib, e6],
        playback: { style, fit: "contain", quality: "original", videoMuted: true } as never,
        onReady: () => {},
        onError: () => {},
        currentReady: false,
        durationMs: 5000,
        running: true,
      }),
    );
    expect(html).toContain(`${W}/img/files/screen/1/2_x_page2.jpg`);
  });
});

describe("scroll restore's nearest older post, per site (O6.9)", () => {
  it("reads e621's ids and Inkbunny's keys newest-first, and never a mixed list", async () => {
    const { nearestOlder } = await import("@/lib/feed/order");
    const e = (n: number) => ({ id: ids.e6Id(n) });
    const k = (sub: number) => ({ id: ids.ibKey(sub, 0) });
    expect(nearestOlder([e(30), e(20), e(10)], ids.e6Id(25))).toBe(1);
    expect(nearestOlder([k(30), k(20), k(10)], ids.ibKey(25))).toBe(1);
    expect(nearestOlder([k(30), k(20), k(10)], ids.ibKey(5))).toBe(-1);
    // a mixed list, or one site's post sought in the other's list, says nothing
    expect(nearestOlder([e(30), k(20), e(10)], ids.e6Id(25))).toBe(-1);
    // (one whose numbers happen to fall, too: an Inkbunny key's size isn't an e621 id)
    expect(nearestOlder([k(30), e(20), e(10)], ids.e6Id(25))).toBe(-1);
    expect(nearestOlder([k(30), k(20)], ids.e6Id(25))).toBe(-1);
    // pages of one submission share its age (a multi-page post's pages, S1e round 2, #3)
    const kp = (sub: number, page: number) => ({ id: ids.ibKey(sub, page) });
    expect(nearestOlder([kp(30, 0), kp(30, 1), kp(20, 0), kp(20, 1)], ids.ibKey(25))).toBe(2);
    // a gone page's nearest is its own submission's next page (round 3, #2)
    expect(nearestOlder([kp(30, 0), kp(30, 2), kp(20, 0)], ids.ibKey(30, 1))).toBe(1);
    // e621's ids stay strictly ordered: a repeated id reads as unordered, as before
    expect(nearestOlder([e(30), e(30), e(10)], ids.e6Id(20))).toBe(-1);
    // and an unordered list says nothing either
    expect(nearestOlder([e(10), e(30)], ids.e6Id(25))).toBe(-1);
  });
});

describe("the post page, by site (S1h; UX §6, §11, §13; O6.7, O6.12)", () => {
  const withText = async (over: Parameters<typeof submission>[1]) => {
    const adapt = await import("@/lib/ib/adapt");
    return adapt.adaptSubmission(submission(3812345, over))!;
  };
  const page = async (p: Post) => {
    browserish();
    const { PostBody } = await import("@/screens/PostPage");
    return renderToStaticMarkup(createElement(PostBody, { post: p }));
  };

  it("plainDescription drops BBCode and keeps what it wrapped; nothing becomes a link", async () => {
    const { plainDescription } = await import("@/nav/description");
    expect(plainDescription("[b]Bold[/b] and [i]slanted[/i], see [url=https://example.test/x]my page[/url]\r\n\r\n\r\n\r\nBye")).toBe("Bold and slanted, see my page\n\nBye");
    expect(plainDescription("[name]some_artist[/name] [iconname]x[/iconname] <b>not html</b>")).toBe("some_artist x <b>not html</b>");
    expect(plainDescription("a [ not a tag ] and 3 < 4 [1]")).toBe("a [ not a tag ] and 3 < 4 [1]");
    expect(plainDescription(undefined)).toBe("");
    // the artist's own brackets are theirs (review round 1, #1)
    expect(plainDescription("[Part 1 of 3] [WIP]\n[Verse 1]\n[Commission closed] [sic]")).toBe("[Part 1 of 3] [WIP]\n[Verse 1]\n[Commission closed] [sic]");
    expect(plainDescription("[b]x[/b]")).toBe("x");
    // a value may hold spaces, for a known tag only (round 2, #3)
    expect(plainDescription("[color=rgb(1, 2, 3)]x[/color] [WIP=a b]")).toBe("x [WIP=a b]");
    expect(plainDescription("[B]x[/B] [color=red]y[/color] [size=20]z[/size]")).toBe("x y z");
    expect(plainDescription("[url=javascript:alert(1)]x[/url]")).toBe("x");
    // a space after the name isn't BBCode; an image is dropped whole, its address too
    expect(plainDescription("[b x] [img]https://example.test/a.png[/img]after [img=left]https://example.test/b.png[/img]")).toBe("[b x] after");
  });

  it("an Inkbunny post's page: Open on Inkbunny, the description as plain text, keywords as tags", async () => {
    const html = await page(await withText({ description: "[b]Hi[/b] [url=https://example.test/x]there[/url]", files: [file(0), file(1)] }));
    expect(html).toContain("Open on Inkbunny");
    expect(html).not.toContain("Open on e621");
    expect(html).toContain('href="https://inkbunny.net/s/3812345"');
    expect(html).toContain(">Hi there</p>");
    // no link made from the BBCode, no DText block
    expect(html).not.toContain("example.test");
    // keywords are one group, with spaces for the underscores
    expect(html).toContain('aria-label="Keywords"');
    expect(html).toContain('data-tag="red_fox"');
    expect(html).toContain("red fox");
    expect(html).not.toContain('aria-label="General"');
    // no e621 comic row, no "More from" (e621's search), and never the full file
    expect(html).not.toContain("post-comic");
    expect(html).not.toContain("post-more-from");
    expect(html).not.toContain("/files/full/");
    // the file line names the full size, not the screen file's
    expect(html).toContain("2400 × 1800 · PNG");
    // opened cold with Inkbunny off: the §13 row
    expect(html).toContain("Show Inkbunny in the app");
  });

  it("e621's page is as it was: Open on e621, no Inkbunny row", async () => {
    const html = await page(makePost({ id: ids.e6Id(4512345), tags: { artist: ["some_artist"], general: ["wolf"] } }));
    expect(html).toContain("Open on e621");
    expect(html).toContain('aria-label="General"');
    expect(html).not.toContain("Show Inkbunny in the app");
    expect(html).not.toContain("Keywords");
  });

  it("a guest-blocked post: the lock, the sign-in line and the way out (TODO(S2): the compact Sign in)", async () => {
    const html = await page(await withText({ guest_block: "t", files: unsent() }));
    expect(html).toContain("Sign in to Inkbunny to see this post");
    expect(html).toContain('data-testid="post-gate"');
    expect(html).toContain('href="https://inkbunny.net/s/3812345"');
    expect(html).not.toContain("post-gate-sign-in");
  });

  it("a friends-only post: its own words, and the way out", async () => {
    const html = await page(await withText({ friends_only: "t", files: unsent() }));
    expect(html).toContain("Only the artist&#x27;s friends can see this");
    expect(html).toContain("Open on Inkbunny");
    expect(html).not.toContain("Sign in to Inkbunny");
  });
});

describe("a hostile description stays fast (round 2, #2)", () => {
  it("50 KB of unclosed [img] tags, or of [img= with no end, finishes at once and keeps no markup", async () => {
    const { plainDescription } = await import("@/nav/description");
    for (const bad of ["[img]".repeat(10_000), "[img=".repeat(10_000), "[img]x".repeat(8_000) + "[/img]", "[b=".repeat(17_000), "[".repeat(50_000)]) {
      const t = performance.now();
      const out = plainDescription(bad);
      expect(performance.now() - t, bad.slice(0, 8)).toBeLessThan(500);
      expect(typeof out).toBe("string");
    }
    expect(plainDescription("[img]".repeat(10_000))).toBe("");
    // a letter that changes length lower-cased can't shift where a pair is cut (round 3, #1)
    expect(plainDescription("İ[img]u[/img]x")).toBe("İx");
    expect(plainDescription("İİİ[IMG]u[/Img]İ[Img=a b]v[/IMG]x")).toBe("İİİİx");
    // a closed pair goes whole, an unclosed one after it is just a tag
    expect(plainDescription("a[img]https://example.test/p.png[/img]b[img]c")).toBe("abc");
  });

  it("the post page's state from the one fetcher's answer: loading, missing (none), rated (hidden by the account's ratings), a page, an error (round 3 merge)", async () => {
    const { ibFound } = await import("@/screens/PostPage");
    const adapt = await import("@/lib/ib/adapt");
    const three = adapt.adaptSubmission(submission(3812345, { files: [file(0), file(1), file(2)] }))!;
    expect(ibFound(undefined, null, 0)).toEqual({ status: "loading" });
    expect(ibFound(null, null, 0)).toEqual({ status: "missing" });
    // the account's own rating settings hide it: there, but not shown, so "rated" and not "missing"
    expect(ibFound(adapt.adaptSubmission(submission(5, { hidden: "t" })), null, 0)).toEqual({ status: "rated" });
    const second = ibFound(three, null, 1);
    expect(second.status === "ready" && second.post.ib?.page).toBe(1);
    // a page it doesn't have is the first
    const past = ibFound(three, null, 9);
    expect(past.status === "ready" && past.post.ib?.page).toBe(0);
    // a guest-blocked one is a post, with its reason
    const guest = ibFound(adapt.adaptSubmission(submission(6, { guest_block: "t", files: unsent() })), null, 0);
    expect(guest.status === "ready" && guest.post.ib?.blocked).toBe("guest");
    expect(ibFound(three, { message: "Couldn't reach Inkbunny" }, 0)).toEqual({ status: "error", message: "Couldn't reach Inkbunny" });
  });

  it("a hidden post or page is worded as the member's own settings (or a guest's defaults) hiding it, not as one that isn't there", async () => {
    const { ibBlockedWords } = await import("@/components/IbAskPanel");
    // a member: their settings (it may be ratings, keywords or users); a guest: Inkbunny's defaults
    expect(ibBlockedWords("hidden")).toBe("Hidden by your Inkbunny settings");
    expect(ibBlockedWords("hidden", "page", true)).toBe("Hidden by your Inkbunny settings");
    expect(ibBlockedWords("hidden", "post", false)).toBe("Inkbunny hides this post from guests");
    expect(ibBlockedWords("hidden", "page", false)).toBe("Inkbunny hides this page from guests");
    expect(ibBlockedWords("guest")).toBe("Sign in to Inkbunny to see this post");
  });

  it("there is one fetcher: no screen asks `api_submissions` for a submission but through `ibSubmission` (feeds' details are the queue's, and the favorites reader's for For You's seeds)", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== "__tests__" && name !== "server" && name !== "dev") walk(path);
        } else if (/\.tsx?$/.test(name) && /submission_ids/.test(readFileSync(path, "utf8"))) hits.push(path.replace(/^src\//, ""));
      }
    };
    walk("src");
    expect(hits.sort()).toEqual(["lib/ib/queue.ts", "lib/ib/seeds.ts", "lib/ib/submission.ts"]);
  });
});

describe("Zoom and Save use the full file, through the Worker (S1h; ENGINEERING §8; O12.2)", () => {
  it("fullUrl is the full file for Inkbunny, the original for e621; the slide's own url is the screen file", async () => {
    const { fullUrl } = await import("@/player/save");
    expect(fullUrl(ib3)).toBe(`${W}/img/files/full/1/2_x_page2.png`);
    expect(fullUrl(e6)).toBe(e6.files.original.url);
    expect(ib3.files.original.url).toBe(`${W}/img/files/screen/1/2_x_page2.jpg`);
    expect(fullUrl(ib3)).not.toBe(ib3.files.original.url);
    expect(fullUrl({ ...ib3, ib: { ...ib3.ib!, full: { width: 1, height: 1, url: null } } })).toBeNull();
  });

  it("Save fetches an Inkbunny picture from the Worker's /img/ route, e621's from /media, nothing else", async () => {
    const { mediaPath } = await import("@/player/save");
    expect(mediaPath(ib3)).toBe(`${W}/img/files/full/1/2_x_page2.png`);
    const e621File = makePost({ id: ids.e6Id(1), original: { url: "https://static1.e621.net/data/ab/cd/abcdef0123456789abcdef0123456789.png" } });
    expect(mediaPath(e621File)).toBe("/media/ab/cd/abcdef0123456789abcdef0123456789.png");
    // an Inkbunny file not through the Worker, a video and a missing file give nothing
    const other = { ...ib3, ib: { ...ib3.ib!, full: { width: 1, height: 1, url: "https://sf.ib.metapix.net/files/full/1/x.png" } } };
    expect(mediaPath(other)).toBeNull();
    expect(mediaPath({ ...ib3, files: { ...ib3.files, meta: { ...ib3.files.meta, ext: "mp4" } } })).toBeNull();
    expect(mediaPath({ ...ib3, ib: { ...ib3.ib!, full: { width: 1, height: 1, url: null } } })).toBeNull();
  });

  it("the saved file is named for the submission and its page", async () => {
    const { fileName } = await import("@/player/save");
    expect(fileName(ib3, "some_artist")).toBe("some_artist_inkbunny_3812345_3.png");
    expect(fileName(ib, null)).toBe("inkbunny_3812345_1.png");
    expect(fileName(e6, "some_artist")).toBe(`some_artist_e621_${e6.id}.png`);
  });
});
