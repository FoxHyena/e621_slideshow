import { describe, expect, it } from "vitest";
import type { Post } from "@/lib/e621/types";
import { tilePages } from "../tileMark";

type P = Pick<Post, "pools" | "ib">;
const e6 = (pools?: number[]) => ({ pools }) as P;
const ib = (pageCount: number) => ({ ib: { pageCount } }) as P;

describe("tilePages: what a grid tile's pages mark says", () => {
  it("an Inkbunny post with more than one page says the number", () => {
    expect(tilePages(ib(5))).toEqual({ count: 5, say: "5 pages" });
    expect(tilePages(ib(2))).toEqual({ count: 2, say: "2 pages" });
  });
  it("an Inkbunny post of one page has no mark", () => {
    expect(tilePages(ib(1))).toBeNull();
  });
  it("an e621 post in a pool has the glyph alone, and says it is in a comic", () => {
    expect(tilePages(e6([77]))).toEqual({ count: null, say: "in a comic" });
    expect(tilePages(e6([77, 88]))).toEqual({ count: null, say: "in a comic" });
  });
  it("an e621 post in no pool has no mark", () => {
    expect(tilePages(e6([]))).toBeNull();
    expect(tilePages(e6(undefined))).toBeNull();
  });
  it("an Inkbunny post is never read for pools", () => {
    expect(tilePages({ pools: [1], ib: { pageCount: 1 } } as P)).toBeNull();
  });
});
