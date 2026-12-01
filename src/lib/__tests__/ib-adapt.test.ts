import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { e6Id, ibKey, siteOf } from "@/lib/ib/ids";
import { file, M, submission, unsent } from "./ib-fixtures";

const W = "https://ib-worker.test";
let adapt: typeof import("@/lib/ib/adapt");
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", W);
  vi.resetModules();
  adapt = await import("@/lib/ib/adapt");
});
afterEach(() => vi.unstubAllEnvs());

const one = (over = {}) => adapt.adaptSubmission(submission(4512345, over))!;

describe("adaptSubmission: one field at a time (PLAN P5, O5.1)", () => {
  it("id: the submission's page 0, an Inkbunny key", () => {
    const p = one();
    expect(p.id).toBe(ibKey(4512345, 0));
    expect(siteOf(p)).toBe("ib");
    expect(p.ib).toMatchObject({ sub: 4512345, page: 0, pageCount: 1, title: "Made-up title 4512345" });
  });

  it("created_at is ISO; the raw microseconds are kept for P7", () => {
    const p = one();
    expect(p.created_at).toBe("2026-11-29T22:51:15.375Z");
    expect(p.ib!.created).toBe("2026-11-29 22:51:15.375861+00");
    expect(adapt.isoTime("2026-01-02 03:04:05+00")).toBe("2026-01-02T03:04:05.000Z");
    expect(adapt.isoTime("2026-01-02 03:04:05.1+02")).toBe("2026-01-02T01:04:05.100Z");
    expect(adapt.isoTime("yesterday")).toBeNull();
  });

  it("rating: 0/1/2 → s/q/e; anything else is treated as e", () => {
    expect(["0", "1", "2", "9"].map((r) => one({ rating_id: r }).rating)).toEqual(["s", "q", "e", "e"]);
  });

  it("the screen file is the picture (original and sample); the full file only in ib.full (P12)", () => {
    const p = one();
    const screen = `${W}/img/files/screen/1/0_x_page0.jpg`;
    expect(p.files.original).toEqual({ width: 920, height: 690, url: screen });
    expect(p.files.sample).toEqual({ width: 920, height: 690, jpg: screen, webp: null });
    expect(p.ib!.full).toEqual({ width: 2400, height: 1800, url: `${W}/img/files/full/1/0_x_page0.png` });
    expect(p.files.preview).toEqual({ width: 300, height: 225, jpg: `${W}/img/thumbnails/huge/1/0_x_noncustom.jpg`, webp: null });
    expect(p.files.meta).toEqual({ md5: "md5full0", ext: "png", size: 0, duration: null, has_sample: true });
  });

  it("a file with no separate screen version: the full one, no sample", () => {
    const p = one({ files: [file(0, { file_url_screen: null, screen_size_x: null, screen_size_y: null })] });
    expect(p.files.original.url).toBe(`${W}/img/files/full/1/0_x_page0.png`);
    expect(p.files.original.width).toBe(2400);
    expect(p.files.meta.has_sample).toBe(false);
  });

  it("ext from the mimetype; Flash, audio and writing are other (filtered as today)", () => {
    const ext = (m: string) => one({ files: [file(0, { mimetype: m })] }).files.meta.ext;
    expect(["image/jpeg", "image/png", "image/gif", "video/mp4", "video/webm"].map(ext)).toEqual(["jpg", "png", "gif", "mp4", "webm"]);
    expect(["application/x-shockwave-flash", "audio/mpeg", "text/plain", ""].map(ext)).toEqual(["other", "other", "other", "other"]);
  });

  it("a video plays its full file (Inkbunny names a screen file it never made); its sample is a still, so a card's poster is a picture", () => {
    // the shape Inkbunny sends for a video (3995381, live): a screen URL that answers 404
    const p = one({
      files: [file(0, { mimetype: "video/mp4", file_url_screen: `${M}/files/screen/1/0_clip.mp4`, file_url_full: `${M}/files/full/1/0_clip.mp4` })],
    });
    expect(p.files.original.url).toBe(`${W}/img/files/full/1/0_clip.mp4`);
    expect(p.ib?.full.url).toBe(`${W}/img/files/full/1/0_clip.mp4`);
    expect(p.files.sample.jpg).toBe(`${W}/img/thumbnails/huge/1/0_x_noncustom.jpg`);
  });

  it("stats: fav_count and is_favorited parsed from strings; score zero", () => {
    expect(one().stats).toEqual({ score: { up: 0, down: 0, total: 0 }, fav_count: 6, is_favorited: false });
    expect(one({ favorite: "t", favorites_count: "x" }).stats).toMatchObject({ fav_count: 0, is_favorited: true });
  });

  it("tags: the artist, and keywords with underscores", () => {
    expect(one().tags).toEqual({ artist: ["some_artist"], general: ["red_fox", "digital_art"] });
    expect(one().uploader_name).toBe("Some_Artist");
  });

  it("an odd keyword is skipped, not a crash", () => {
    expect(one({ keywords: [{ keyword_name: null }, { keyword_name: "fox" }, {} as never] }).tags.general).toEqual(["fox"]);
    expect(one({ keywords: "nope" as never }).tags.general).toEqual([]);
  });

  it("description: BBCode kept as text in ib, never in e621's DText field", () => {
    const p = one({ description: "[b]hi[/b] <i>there</i>" });
    expect(p.ib!.description).toBe("[b]hi[/b] <i>there</i>");
    expect(p.description).toBeUndefined();
  });

  it("hidden, friends-only and guest-blocked submissions Inkbunny sent no file for have no picture URLs, so the filter drops them", () => {
    for (const k of ["hidden", "friends_only", "guest_block"]) {
      const p = one({ [k]: "t", files: unsent() });
      expect([p.files.original.url, p.files.sample.jpg, p.files.preview.jpg, p.ib!.full.url], k).toEqual([null, null, null, null]);
      expect(p.ib!.blocked, k).toBe({ hidden: "hidden", friends_only: "friends", guest_block: "guest" }[k]);
    }
  });

  it("guest_block and friends_only describe the submission: a viewer Inkbunny sent the file to sees it (3996334, live)", () => {
    for (const k of ["friends_only", "guest_block"]) {
      const p = one({ [k]: "t" });
      expect(p.files.original.url, k).toBe(`${W}/img/files/screen/1/0_x_page0.jpg`);
      expect(p.ib!.blocked, k).toBeUndefined();
    }
    // hidden is the viewer's own rating filter: still left out, file or not
    expect(one({ hidden: "t" }).files.original.url).toBeNull();
  });

  it("pages: one post per submission carrying every page in order, each with its own key", () => {
    const p = one({ files: [file(2), file(0), file(1)], pagecount: "3" });
    expect(p.id).toBe(ibKey(4512345, 0));
    const pages = p.ib!.pages!;
    expect(pages.map((q) => q.id)).toEqual([0, 1, 2].map((n) => ibKey(4512345, n)));
    expect(pages[2].files.original.url).toBe(`${W}/img/files/screen/1/2_x_page2.jpg`);
    expect(pages.every((q) => q.ib!.pages === undefined && q.ib!.pageCount === 3)).toBe(true);
    // no cycle: it serialises
    expect(() => JSON.stringify(p)).not.toThrow();
    expect(one().ib!.pages).toBeUndefined();
  });

  it("hashes: the four of the page's file, lowercased; only clean ones; each page its own (PLAN P9, P10)", () => {
    const a = "A".repeat(32);
    const b = "b".repeat(32);
    const f = (n: number, over = {}) => file(n, { full_file_md5: a, initial_file_md5: ` ${b} `, large_file_md5: "not a hash", small_file_md5: null, ...over });
    expect(one({ files: [f(0)] }).ib!.md5).toEqual({ full: a.toLowerCase(), initial: b });
    expect(one({ files: [file(0)] }).ib!.md5).toBeUndefined(); // the fixture's md5 isn't a hash: nothing is carried
    const c = "c".repeat(32);
    const pages = one({ files: [f(0), f(1, { full_file_md5: c })], pagecount: "2" }).ib!.pages!;
    expect(pages.map((q) => q.ib!.md5!.full)).toEqual([a.toLowerCase(), c]);
    expect(pages[0].files.meta.md5).toBe(a); // e621-shaped field untouched
  });

  it("refuses what isn't a submission", () => {
    expect(adapt.adaptSubmission(submission(1, { submission_id: "0" }))).toBeNull();
    expect(adapt.adaptSubmission(submission(1, { submission_id: "12x" }))).toBeNull();
    expect(adapt.adaptSubmission(submission(1, { username: "" }))).toBeNull();
    expect(one().id).not.toBe(e6Id(4512345));
  });
});

describe("ibImage: every picture through the Worker (O1.1)", () => {
  it("keeps the path of any metapix mirror", () => {
    for (const host of ["sf", "va", "tx1", "nl"]) expect(adapt.ibImage(`https://${host}.ib.metapix.net/files/full/1/a.png`)).toBe(`${W}/img/files/full/1/a.png`);
    expect(adapt.ibImage(`${M}/usericons/large/1/x.png`)).toBe(`${W}/img/usericons/large/1/x.png`);
  });

  it("anything else is null", () => {
    for (const u of [
      "https://inkbunny.net/files/a.png",
      "http://sf.ib.metapix.net/files/a.png",
      "https://sf.ib.metapix.net.evil.test/files/a.png",
      "https://sf.ib.metapix.net/other/a.png",
      "https://sf.ib.metapix.net/files/../x.png",
      "https://sf.ib.metapix.net/files/a.png?x=1",
      "",
      null,
    ])
      expect(adapt.ibImage(u), String(u)).toBeNull();
  });
});
