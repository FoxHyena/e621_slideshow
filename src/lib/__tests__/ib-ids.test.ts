import { describe, expect, it } from "vitest";
import { e6Id, e6Number, ibArtistUrl, ibKey, ibPageUrl, idFrom, isIb, pageOf, siteOf, submissionOf, type PostId } from "@/lib/ib/ids";

describe("post ids for both sites (PLAN P6, O6.1–O6.2)", () => {
  it("an Inkbunny key is −(submission × 10,000 + page)", () => {
    expect(ibKey(123, 0) as unknown).toBe(-1_230_000);
    expect(ibKey(123, 2) as unknown).toBe(-1_230_002);
    expect(ibKey(1) as unknown).toBe(-10_000);
  });

  it("siteOf, submissionOf and pageOf round-trip", () => {
    for (const [sub, page] of [
      [1, 0],
      [3_512_345, 51],
      [99, 9_999],
    ]) {
      const id = ibKey(sub, page);
      expect(siteOf(id)).toBe("ib");
      expect(siteOf({ id })).toBe("ib");
      expect(isIb(id)).toBe(true);
      expect(submissionOf(id)).toBe(sub);
      expect(pageOf(id)).toBe(page);
      expect(idFrom(id as unknown as number)).toBe(id);
    }
    const e = e6Id(4_000_000);
    expect(siteOf(e)).toBe("e6");
    expect(siteOf({ id: e })).toBe("e6");
    expect(isIb(e)).toBe(false);
    expect(e6Number(e)).toBe(4_000_000);
    expect(idFrom(4_000_000)).toBe(e);
  });

  it("keys never collide across sites, submissions or pages", () => {
    const seen = new Set<PostId>([e6Id(1), e6Id(10_000), e6Id(1_230_002)]);
    for (const sub of [1, 2, 123]) for (const page of [0, 1, 2, 9_999]) seen.add(ibKey(sub, page));
    expect(seen.size).toBe(3 + 3 * 4);
  });

  it("refuses what isn't an id", () => {
    for (const n of [0, -1, 1.5, NaN, Infinity, 2 ** 53]) expect(() => e6Id(n)).toThrow(RangeError);
    for (const [s, p] of [
      [0, 0],
      [-1, 0],
      [1.5, 0],
      [1, -1],
      [1, 10_000],
      [1, 0.5],
      [2 ** 50, 0],
    ])
      expect(() => ibKey(s, p)).toThrow(RangeError);
    for (const n of [0, -1, -9_999, 1.5, -10_000.5, NaN]) expect(idFrom(n)).toBeNull();
  });

  it("an e621 call never gets an Inkbunny id, and the other way round", () => {
    expect(() => e6Number(ibKey(5, 1))).toThrow(TypeError);
    // a 0, NaN or fraction from storage is not an e621 id either (S1a round 1, #2)
    for (const n of [0, NaN, 1.5]) expect(() => e6Number(n as unknown as ReturnType<typeof e6Id>)).toThrow(/not an e621 post id/);
    expect(() => submissionOf(e6Id(5))).toThrow(TypeError);
    expect(() => pageOf(e6Id(5))).toThrow(TypeError);
  });

  it("links to Inkbunny's own pages", () => {
    expect(ibPageUrl(123)).toBe("https://inkbunny.net/s/123");
    expect(ibArtistUrl("Some_Artist-2")).toBe("https://inkbunny.net/Some_Artist-2");
    expect(ibArtistUrl("../x")).toBeNull();
    expect(ibArtistUrl("")).toBeNull();
  });

  it("the sign can't be read by accident (checked by tsc, O6.1)", () => {
    const id: PostId = ibKey(7, 0);
    // @ts-expect-error a PostId isn't a number: no `> 0`
    expect(id > 0).toBe(false);
    // @ts-expect-error no Math.abs
    expect(Math.abs(id)).toBe(70_000);
    // @ts-expect-error no arithmetic
    expect(id - 1).toBe(-70_001);
    // @ts-expect-error no compare with a bare number
    expect(id === 5).toBe(false);
    // @ts-expect-error a bare number isn't a PostId
    const bad: PostId = 5;
    expect(bad).toBe(5);
  });
});
