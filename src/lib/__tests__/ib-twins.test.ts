import { describe, expect, it } from "vitest";
import type { Post } from "@/lib/e621/types";
import { e6Id } from "@/lib/ib/ids";
import { e621Copies, isTwin, SHOWN_CAP, ShownMd5s, twinVerdict } from "@/lib/ib/twins";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

/** Cross-posted art shows once, and nothing is wrongly dropped (PLAN P9, O9.1–O9.3). */

const shown = (...posts: Post[]) => {
  const s = new ShownMd5s();
  s.addAll(posts);
  return s;
};

describe("O9.1: a single-page twin is dropped", () => {
  it("O9.1 · single page, full hash equals a shown e621 MD5", () => {
    expect(isTwin(ibPost(1), shown(e6Post(10, hex(100))))).toBe(true);
  });

  it.each(["initial", "large", "small"] as const)("O9.1 · any of the four hashes counts: %s", (kind) => {
    const p = ibPost(1, 1, { [`${kind}_file_md5`]: hex(5, kind) });
    expect(isTwin(p, shown(e6Post(10, hex(5, kind))))).toBe(true);
  });

  it("O9.1 · nothing shown, or other bytes shown: kept", () => {
    expect(isTwin(ibPost(1), shown())).toBe(false);
    expect(isTwin(ibPost(1), shown(e6Post(10, hex(999))))).toBe(false);
  });

  it("O9.1 · the match is case-blind and an e621 post with no clean hash never matches", () => {
    expect(isTwin(ibPost(1), shown(e6Post(10, hex(100).toUpperCase())))).toBe(true);
    expect(isTwin(ibPost(1), shown(e6Post(10, "")))).toBe(false);
  });

  it("an e621 post is never a twin of anything", () => {
    expect(isTwin(e6Post(10, hex(100)), shown(e6Post(11, hex(100))))).toBe(false);
  });
});

describe("O9.2: a multi-page submission is kept and linked", () => {
  const multi = ibPost(7, 3);

  it("O9.2 · never dropped, though a page's bytes are shown on e621", () => {
    const s = shown(e6Post(10, hex(701)));
    expect(isTwin(multi, s)).toBe(false);
    expect(isTwin(multi.ib!.pages![1], s)).toBe(false); // nor a page taken on its own
  });

  it("O9.2 · linked to the e621 posts that hold its pages, each once, in page order", () => {
    const s = shown(e6Post(30, hex(702)), e6Post(10, hex(700)), e6Post(20, hex(700)), e6Post(40, hex(555)));
    expect(e621Copies(multi, s)).toEqual([e6Id(20), e6Id(30)]); // the later add of one hash wins; page 0 first
    expect(twinVerdict(multi, s)).toEqual({ drop: false, links: [e6Id(20), e6Id(30)] });
  });

  it("a single-page twin is dropped and still names the copy it duplicates", () => {
    expect(twinVerdict(ibPost(1), shown(e6Post(10, hex(100))))).toEqual({ drop: true, links: [e6Id(10)] });
  });

  it("nothing to link when nothing matches", () => {
    expect(twinVerdict(multi, shown(e6Post(10, hex(1))))).toEqual({ drop: false, links: [] });
  });
});

describe("O9.3: the same source with different bytes is kept", () => {
  it("O9.3 · an e621 post that cites the Inkbunny page as its source, with other bytes, is not a twin", () => {
    const ib = ibPost(1);
    const cites = e6Post(10, hex(424242), { general: ["fox"] }, { sources: ["https://inkbunny.net/s/1", "https://inkbunny.net/s/1-p0-"] });
    expect(isTwin(ib, shown(cites))).toBe(false);
    expect(twinVerdict(ib, shown(cites))).toEqual({ drop: false, links: [] });
  });

  it("O9.3 · the source never decides: the same bytes with no source at all are still a twin", () => {
    const bare = e6Post(10, hex(100), { general: ["fox"] }, { sources: [] });
    expect(isTwin(ibPost(1), shown(bare))).toBe(true);
  });
});

describe("the set of shown MD5s", () => {
  it("is capped at about 3,000 posts, forgetting the oldest first", () => {
    expect(SHOWN_CAP).toBe(3000);
    const s = new ShownMd5s(); // the real cap
    for (let i = 1; i <= SHOWN_CAP + 5; i++) s.add(e6Post(i, hex(i, "e")));
    expect(s.size).toBe(SHOWN_CAP);
    expect(s.has(hex(1, "e"))).toBe(false);
    expect(s.has(hex(5, "e"))).toBe(false);
    expect(s.has(hex(6, "e"))).toBe(true);
    expect(s.has(hex(SHOWN_CAP + 5, "e"))).toBe(true);
  });

  it("an md5 two shown posts share survives the older one leaving", () => {
    const s = new ShownMd5s(2);
    s.addAll([e6Post(1, hex(1)), e6Post(2, hex(1)), e6Post(3, hex(3))]);
    expect(s.has(hex(1))).toBe(true);
    expect(s.get(hex(1))).toBe(e6Id(2));
    s.add(e6Post(4, hex(4)));
    expect(s.has(hex(1))).toBe(false);
  });

  it("counts a post once and ignores Inkbunny posts", () => {
    const s = shown(e6Post(1, hex(1)), e6Post(1, hex(1)), ibPost(3));
    expect(s.size).toBe(1);
  });
});
