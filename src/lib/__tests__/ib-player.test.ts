import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "@/lib/e621/types";
import { makePost } from "./fixtures";
import { file, submission } from "./ib-fixtures";

/**
 * The player and comics for Inkbunny posts (S1g; docs/inkbunny/UX.md §6, §12, ENGINEERING §5): the slides a
 * multi-page submission makes, the two steps (a page, a post), the cap counting posts, the submission as
 * its own comic source, the card's well, and `read=ib<sub>.<page>`. Synthetic data only.
 */
const W = "https://ib-worker.test";
let ids: typeof import("@/lib/ib/ids");
let pages: typeof import("@/lib/slideshow/pages");
let routes: typeof import("@/nav/routes");
let comics: typeof import("@/feed/comics");
let ibm: typeof import("@/lib/ib");
let adapt: typeof import("@/lib/ib/adapt");

const sub = (id: number, n: number, over = {}) => adapt.adaptSubmission(submission(id, { files: Array.from({ length: n }, (_, i) => file(i)), ...over }))!;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", W);
  vi.resetModules();
  adapt = await import("@/lib/ib/adapt");
  ids = await import("@/lib/ib/ids");
  pages = await import("@/lib/slideshow/pages");
  routes = await import("@/nav/routes");
  comics = await import("@/feed/comics");
  ibm = await import("@/lib/ib");
});
afterAll(() => vi.unstubAllEnvs());

describe("slides and steps (UX §6)", () => {
  it("an Inkbunny submission is its pages, in order; e621's slides are its posts, as ever", () => {
    const a = sub(100, 3);
    const b = sub(200, 1);
    const e6 = makePost({ id: ids.e6Id(5) });
    const slides = pages.slidesOf([a, b, e6], true);
    expect(slides.map((p) => String(p.id))).toEqual([ids.ibKey(100, 0), ids.ibKey(100, 1), ids.ibKey(100, 2), ids.ibKey(200, 0), e6.id].map(String));
    const only = [e6, makePost({ id: ids.e6Id(6) })];
    expect(pages.slidesOf(only)).toBe(only);
  });

  it("a page step goes page by page; a post step skips to the next post's first page", () => {
    const slides = pages.slidesOf([sub(100, 3), sub(200, 2), sub(300, 1)], true);
    // [100.0 100.1 100.2 200.0 200.1 300.0]
    expect(pages.moveTarget(slides, 0, 1, "page")).toBe(1);
    expect(pages.moveTarget(slides, 2, 1, "page")).toBe(3);
    expect(pages.moveTarget(slides, 5, 1, "page")).toBeNull();
    expect(pages.moveTarget(slides, 0, 1, "post")).toBe(3);
    expect(pages.moveTarget(slides, 1, 1, "post")).toBe(3);
    expect(pages.moveTarget(slides, 4, 1, "post")).toBe(5);
    expect(pages.moveTarget(slides, 5, 1, "post")).toBeNull();
    expect(pages.moveTarget(slides, 3, -1, "page")).toBe(2);
    expect(pages.moveTarget(slides, 0, -1, "page")).toBeNull();
  });

  it("Previous restarts the post you are further into, then goes to the previous one, and is never dead mid-post", () => {
    const slides = pages.slidesOf([sub(100, 3), sub(200, 2)], true);
    expect(pages.moveTarget(slides, 2, -1, "post")).toBe(0);
    expect(pages.moveTarget(slides, 1, -1, "post")).toBe(0);
    expect(pages.moveTarget(slides, 0, -1, "post")).toBeNull();
    expect(pages.moveTarget(slides, 4, -1, "post")).toBe(3);
    expect(pages.moveTarget(slides, 3, -1, "post")).toBe(0);
  });

  it("for e621 both steps are one step, as before", () => {
    const posts = [5, 6, 7].map((n) => makePost({ id: ids.e6Id(n) }));
    for (const by of ["page", "post"] as const) {
      expect(pages.moveTarget(posts, 0, 1, by)).toBe(1);
      expect(pages.moveTarget(posts, 2, 1, by)).toBeNull();
      expect(pages.moveTarget(posts, 1, -1, by)).toBe(0);
      expect(pages.moveTarget(posts, 0, -1, by)).toBeNull();
    }
  });

  it("a page finds its card and its place among the feed's posts (the counter, the reveal on close)", () => {
    const a = sub(100, 3);
    const b = sub(200, 2);
    const feed = [a, b];
    const third = a.ib!.pages![2];
    expect(pages.cardId(third.id)).toBe(a.id);
    expect(pages.ownerIndex(feed, third)).toBe(0);
    expect(pages.ownerIndex(feed, b.ib!.pages![1])).toBe(1);
    expect(pages.pageInFeed(feed, third.id)).toBe(third);
    expect(pages.pageInFeed(feed, ids.ibKey(200, 1))?.id).toBe(ids.ibKey(200, 1));
    expect(pages.pageInFeed(feed, ids.ibKey(999, 0))).toBeNull();
    // a page the submission hasn't
    expect(pages.pageInFeed(feed, ids.ibKey(200, 5))).toBeNull();
    const e6 = makePost({ id: ids.e6Id(5) });
    expect(pages.cardId(e6.id)).toBe(e6.id);
    expect(pages.pageInFeed([e6], e6.id)).toBe(e6);
  });
});

describe("Inkbunny sets in Play (DESIGN.md \"Inkbunny sets in Play\")", () => {
  const feed = () => [sub(100, 3), makePost({ id: ids.e6Id(5) }), sub(200, 2, { type_name: "Comic" }), sub(300, 1)];
  const keys = (list: Post[]) => list.map((p) => String(p.id));

  it("Your favorites on: every page of a set plays in the post's order, a Comic too, e621's posts and one-page posts stay one slide", () => {
    const posts = feed();
    expect(keys(pages.slidesOf(posts, true))).toEqual([ids.ibKey(100, 0), ids.ibKey(100, 1), ids.ibKey(100, 2), ids.e6Id(5), ids.ibKey(200, 0), ids.ibKey(200, 1), ids.ibKey(300, 0)].map(String));
  });

  it("Off, and every other feed (the flag is false there): an Inkbunny post is one slide, its first page, still carrying its pages for the capsule", () => {
    const posts = feed();
    const slides = pages.slidesOf(posts, false);
    expect(slides).toBe(posts);
    expect(pages.slidesOf(posts)).toBe(posts);
    expect(slides[0].ib?.pages).toHaveLength(3);
    expect(slides[2].ib?.comic).toBe(true);
  });

  it("e621 is never expanded, on or off", () => {
    const only = [makePost({ id: ids.e6Id(5) }), makePost({ id: ids.e6Id(6) })];
    expect(pages.slidesOf(only, true)).toBe(only);
    expect(pages.slidesOf(only, false)).toBe(only);
  });

  it("the top count counts posts and holds still through a set", () => {
    const posts = feed();
    const slides = pages.slidesOf(posts, true);
    expect([0, 1, 2].map((i) => pages.ownerIndex(posts, slides[i]))).toEqual([0, 0, 0]);
    expect(pages.ownerIndex(posts, slides[3])).toBe(1);
    expect([4, 5].map((i) => pages.ownerIndex(posts, slides[i]))).toEqual([2, 2]);
    expect(pages.ownerIndex(posts, slides[6])).toBe(3);
  });

  it("Next and Previous skip the post; a page step turns one page", () => {
    const slides = pages.slidesOf(feed(), true);
    // [100.0 100.1 100.2 e6 200.0 200.1 300.0]
    expect(pages.moveTarget(slides, 1, 1, "post")).toBe(3);
    expect(pages.moveTarget(slides, 3, 1, "post")).toBe(4);
    expect(pages.moveTarget(slides, 5, -1, "post")).toBe(4);
    expect(pages.moveTarget(slides, 4, -1, "post")).toBe(3);
    expect(pages.moveTarget(slides, 1, 1, "page")).toBe(2);
    expect(pages.moveTarget(slides, 2, 1, "page")).toBe(3);
  });

  it("with the first page only, a page step and a post step are the same step", () => {
    const slides = pages.slidesOf(feed(), false);
    for (const by of ["page", "post"] as const) {
      expect(pages.moveTarget(slides, 0, 1, by)).toBe(1);
      expect(pages.moveTarget(slides, 3, 1, by)).toBeNull();
      expect(pages.moveTarget(slides, 2, -1, by)).toBe(1);
    }
  });
});

describe("a post that leaves the show re-seats on the next post's first slide (review 1)", () => {
  it("a set removed on its page 3 lands on page 1 of the next set, not page 3", () => {
    const before = [sub(100, 5), sub(200, 4), sub(300, 1)];
    // the show was on 100's page 3 (post index 0); 100 goes
    const posts = before.slice(1);
    const slides = pages.slidesOf(posts, true);
    const at = pages.reseat(posts, slides, 0);
    expect(String(slides[at].id)).toBe(String(ids.ibKey(200, 0)));
    // the middle post removed while on its page 2: the post that took its place, from its first page
    const posts2 = [before[0], before[2]];
    const slides2 = pages.slidesOf(posts2, true);
    expect(String(slides2[pages.reseat(posts2, slides2, 1)].id)).toBe(String(ids.ibKey(300, 0)));
    // the last post removed: the last slide
    const posts3 = [before[0]];
    const slides3 = pages.slidesOf(posts3, true);
    expect(pages.reseat(posts3, slides3, 1)).toBe(slides3.length - 1);
  });
});

describe("where a set plays in full (playsEveryPage)", () => {
  const on = { everyPage: true };
  const at = (kind: string) => ({ route: { screen: { kind } } });
  it("only Your favorites (stInkBunny, Both, e621, filtered or not), with the setting on", async () => {
    const { playsEveryPage } = await import("@/lib/slideshow/scope");
    // every site's Your favorites is the one `favorites` screen; a filter is only its params
    expect(playsEveryPage(at("favorites"), on)).toBe(true);
    for (const kind of ["results", "artist", "ibArtist", "tab", "root", "search", "post", "ibComic"]) expect(playsEveryPage(at(kind), on)).toBe(false);
    // the setting off: favorites plays the first page too
    expect(playsEveryPage(at("favorites"), { everyPage: false })).toBe(false);
  });
});

describe("the capsule's words in Play", () => {
  const capsule = (everyPage: boolean, at = 2) => {
    const owner = sub(100, 5, { title: "Moonlit, five ways" });
    const comic = comics.ibComicOf(owner, at)!;
    return renderToStaticMarkup(createElement(comics.ComicBar, { comic, onRead: () => {}, everyPage }));
  };
  it('reads "Page 3 of 5" while every page plays, and "5 pages" for the first page alone; either opens the reader on its page', () => {
    const on = capsule(true);
    expect(on).toContain("Page 3 of 5");
    expect(on).toContain("Moonlit, five ways. Page 3 of 5. Read from page 3");
    const off = capsule(false, 0);
    expect(off).toContain("5 pages");
    expect(off).toContain("Moonlit, five ways. 5 pages. Read from page 1");
  });
});

describe("the cap counts posts, not pages (O12.4)", () => {
  /** Inkbunny with `n` submissions of `pagesEach` pages */
  function fake(n: number, pagesEach: number) {
    return vi.fn(async (script: string, fields: Record<string, string>) => {
      if (script === "search") {
        const page = Number(fields.page);
        const all = Array.from({ length: n }, (_, i) => 1000 + i).slice((page - 1) * 100, page * 100);
        return { rid: "rid1", pages_count: String(Math.ceil(n / 100)), submissions: all.map((id) => ({ submission_id: String(id) })) };
      }
      return { submissions: fields.submission_ids.split(",").map((id) => submission(Number(id), { files: Array.from({ length: pagesEach }, (_, i) => file(i)) })) };
    });
  }
  beforeEach(() => ibm.resetIbCap());

  it("600 four-page submissions are 600 posts and 2,400 slides; the 601st is never asked for", async () => {
    const call = fake(650, 4);
    const q = new ibm.IbQueue("q", ibm.searchFields({ kind: "artist", name: "Some_Artist" }, call as never), {
      ratings: { s: true, q: true, e: true },
      media: { image: true, gif: true, video: true },
      rules: [],
      call: call as never,
    });
    for (let i = 0; i < 8 && !q.exhausted; i++) await q.ensure(q.posts.length - 1);
    expect(q.posts).toHaveLength(ibm.IB_CAP);
    expect(pages.slidesOf(q.posts, true)).toHaveLength(ibm.IB_CAP * 4);
    expect(q.cause).toBe("cap");
    expect(q.exhausted).toBe(true);
  });
});

describe("a submission is its own comic source (O6.10)", () => {
  it("its pages in order, its title for the name, and no pool asked of e621", () => {
    const a = sub(100, 3, { title: "Made-up comic" });
    const c = comics.ibComicOf(a, 1)!;
    expect(c.name).toBe("Made-up comic");
    expect([c.page, c.total]).toEqual([2, 3]);
    expect(c.pool.id).toBe(-100);
    expect(c.pool.category).toBe("series");
    expect(c.pool.post_ids.map((n) => ids.idFrom(n))).toEqual(a.ib!.pages!.map((p) => p.id));
    expect(c.posts).toBe(a.ib!.pages);
    // a page past the end is the last; one page is no comic
    expect(comics.ibComicOf(a, 9)!.page).toBe(3);
    expect(comics.ibComicOf(sub(200, 1), 0)).toBeNull();
    expect(comics.ibComicOf(null, 0)).toBeNull();
    // an Inkbunny pool is a negative number, e621's are positive
    expect(comics.isIbPool(c.pool.id)).toBe(true);
    expect(comics.isIbPool(12)).toBe(false);
  });

  it("a page past the first finds its submission among those the visit has seen", () => {
    const a = sub(300, 3);
    const third = a.ib!.pages![2];
    expect(comics.ibOwner(third)).toBeNull();
    ibm.rememberSubmission(a);
    expect(comics.ibOwner(third)).toBe(a);
    expect(comics.ibComicOf(comics.ibOwner(third), third.ib!.page)!.page).toBe(3);
    expect(comics.ibOwner(null, 300)).toBe(a);
  });
});

describe("the card's well (UX §6)", () => {
  const well = (p: Post) => renderToStaticMarkup(createElement(comics.ComicWell, { post: p, onOpen: () => {} }));
  it('reads "Comic · 12 pages" for a Comic and "12 pages" otherwise, and not at all for one page', () => {
    const asComic = well(sub(100, 12, { type_name: "Comic" }));
    expect(asComic).toContain("Comic · 12 pages");
    expect(asComic).toContain('data-testid="card-comic"');
    const other = well(sub(101, 12, { type_name: "Picture Series" }));
    expect(other).toContain("12 pages");
    expect(other).not.toContain("Comic");
    expect(well(sub(102, 1, { type_name: "Comic" }))).toBe("");
  });
});

describe("read=ib<sub>.<page> opens the reader at that page (O6.4)", () => {
  const ib = (search: string) => routes.parseRoute("/ib-comic/123", search, true);
  it("parses to the submission's comic and the page's key, and prints back the same", () => {
    const r = ib("?read=ib123.2");
    expect(r.screen).toEqual({ kind: "ibComic", sub: 123 });
    expect(r.read).toEqual({ pool: -123, page: ids.idNumber(ids.ibKey(123, 2)) });
    expect(ids.idFrom(r.read!.page)).toBe(ids.ibKey(123, 2));
    expect(routes.routeUrl(r)).toBe("/ib-comic/123?read=ib123.2");
    // over a player, or a feed
    const over = routes.parseRoute("/following", "?play=ib9.1&read=ib9.1", true);
    expect(over.play).toBe("ib9.1");
    expect(routes.routeUrl(over)).toBe("/following?play=ib9.1&read=ib9.1");
    expect(routes.idFromRead(over.read!)).toBe(ids.ibKey(9, 1));
  });
  it("e621's read= is untouched, and a build without Inkbunny or a stray value reads none", () => {
    const e = routes.parseRoute("/comic/7", "?read=7-5", true);
    expect(e.read).toEqual({ pool: 7, page: 5 });
    expect(routes.routeUrl(e)).toBe("/comic/7?read=7-5");
    expect(routes.idFromRead(e.read!)).toBeNull();
    expect(routes.parseRoute("/comic/7", "?read=ib123.2", false).read).toBeUndefined();
    for (const bad of ["ib123", "ib123.", "ib0.1", "ib123.01", "ib123.10000", "ib-5.1", "ib123.2x"]) expect(ib(`?read=${bad}`).read, bad).toBeUndefined();
    // a Read for another submission's page isn't an Inkbunny page
    expect(routes.idFromRead({ pool: -124, page: ids.idNumber(ids.ibKey(123, 2)) })).toBeNull();
  });
});
