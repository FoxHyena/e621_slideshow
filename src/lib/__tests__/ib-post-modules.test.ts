import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { makePost } from "./fixtures";
import { file, submission } from "./ib-fixtures";

/**
 * One Inkbunny post through every module that opens, shares, names, hides, hearts or shows a post
 * (docs/inkbunny/ENGINEERING.md "P6 call sites"; O6.7, O6.9, O6.12, O12.2). Synthetic data only.
 */
const W = "https://ib-worker.test";
type M = typeof import("@/nav/postLinks");
let links: M;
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
    expect(links.sitePostUrl(ib3.id)).toBe("https://inkbunny.net/s/3812345");
    expect(links.sitePostUrl(e6.id)).toBe("https://e621.net/posts/4512345");
    expect(links.postLabel(ib)).toBe("#3812345 · page 1 of 3");
    expect(links.postLabel(ib3)).toBe("#3812345 · page 3 of 3");
    expect(links.postLabel(e6)).toBe("#4512345");
    expect(links.siteArtistUrl("ib", "some_artist")).toBe("https://inkbunny.net/some_artist");
    expect(links.siteArtistUrl("ib", "a b")).toBeNull();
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
    const results = links.resultsScreen("ib", "red fox");
    expect(back(routes.screenPath(results)).screen).toEqual(results);
    expect(routes.isIbResults((results as { params: string }).params)).toBe(true);
    expect(back(routes.screenPath(links.resultsScreen("e6", "red_fox"))).screen).toEqual({ kind: "results", params: "tags=red_fox" });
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
    const html = await card(ib);
    expect(html).toContain("#3812345 · page 1 of 3");
    expect(html).toContain('aria-label="Post 3812345 · page 1 of 3 by Some Artist"'.replace("Some Artist", "some artist"));
    expect(html).toContain(`src="${W}/img/usericons/large/1/someone.png"`);
    expect(html).not.toContain("post-score");
    expect(html).not.toContain("follow-pill");
    // the picture is the screen file, through the Worker
    expect(html).toContain(`${W}/img/files/screen/1/0_x_page0.jpg`);
  });

  it("an e621 card keeps its score, its Bends mark and its Follow pill", async () => {
    const html = await card(e6);
    expect(html).toContain("#4512345");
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
