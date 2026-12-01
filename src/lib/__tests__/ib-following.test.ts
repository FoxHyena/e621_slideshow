import { describe, expect, it } from "vitest";
import type { Post } from "@/lib/e621/types";
import { dividerIndex, feedRows, isNew } from "@/lib/following/feed";
import { firstThreshold, inboxTime, isNewIb, isUpdated, laterTime, LONG_AGO, normTime } from "@/lib/ib/following";
import { ibKey } from "@/lib/ib/ids";

/** Inkbunny Following's pure rules (PLAN P7; O7.1, O7.2, O7.3, O7.5). */

/** A post stamped with an inbox time, as the inbox feed leaves it. */
const post = (sub: number, inbox: string | null, artist = "some_artist", again = false) =>
  ({ id: ibKey(sub), tags: { artist: [artist] }, ib: { sub, page: 0, pageCount: 1, ...(inbox ? { inbox } : {}), ...(again ? { again: true } : {}) } }) as never as Post;

describe("normTime (O7.2)", () => {
  it("pads Inkbunny's 4 to 6 fraction digits to six, in UTC", () => {
    expect(normTime("2026-11-29 22:51:15.3758+00")).toBe("2026-11-29 22:51:15.375800");
    expect(normTime("2026-11-29 22:51:15.37586+00")).toBe("2026-11-29 22:51:15.375860");
    expect(normTime("2026-11-29 22:51:15.375861+00")).toBe("2026-11-29 22:51:15.375861");
    expect(normTime("2026-11-29 22:51:15+00")).toBe("2026-11-29 22:51:15.000000");
  });

  it("orders two times one microsecond apart (never parsed to milliseconds)", () => {
    const [a, b] = [normTime("2026-11-29 22:51:15.375861+00")!, normTime("2026-11-29 22:51:15.375862+00")!];
    expect(a < b).toBe(true);
    expect(Date.parse(a.replace(" ", "T") + "Z")).toBe(Date.parse(b.replace(" ", "T") + "Z")); // a Date can't tell them apart
    // a short fraction orders against a long one by its value, not its length: .3758 is .375800, before .375801
    expect(normTime("2026-11-29 22:51:15.3758+00")! < normTime("2026-11-29 22:51:15.375801+00")!).toBe(true);
    expect(normTime("2026-11-29 22:51:15.38+00")! > normTime("2026-11-29 22:51:15.375861+00")!).toBe(true);
  });

  it("reads another offset as UTC, and refuses what isn't a time", () => {
    expect(normTime("2026-11-30 00:51:15.5+02")).toBe("2026-11-29 22:51:15.500000");
    expect(normTime("2026-11-29T22:51:15.25Z")).toBe("2026-11-29 22:51:15.250000");
    for (const bad of ["", "yesterday", "2026-13-40 99:99:99+00", null, undefined]) expect(normTime(bad as never)).toBeNull();
  });
});

describe("isNewIb (O7.1)", () => {
  const T = "2026-11-29 12:00:00.000000";
  it("is New when the inbox time is after T, and not at or before it", () => {
    expect(isNewIb(post(1, "2026-11-29 12:00:00.000001"), T)).toBe(true);
    expect(isNewIb(post(1, "2026-11-29 12:00:00.000000"), T)).toBe(false);
    expect(isNewIb(post(1, "2026-11-29 11:59:59.999999"), T)).toBe(false);
  });

  it("is never New without a threshold or without an inbox time", () => {
    expect(isNewIb(post(1, "2026-11-30 00:00:00.000000"), null)).toBe(false);
    expect(isNewIb(post(1, null), T)).toBe(false);
    expect(inboxTime(post(1, null))).toBeNull();
  });

  it("the threshold, not the marker, decides: moving M past a post doesn't change what is New", () => {
    const posts = [post(3, "2026-11-29 14:00:00.000000"), post(2, "2026-11-29 13:00:00.000000"), post(1, "2026-11-29 11:00:00.000000")];
    const before = posts.map((p) => isNewIb(p, T));
    const marker = laterTime(null, "2026-11-29 14:00:00.000000");
    expect(marker).toBe("2026-11-29 14:00:00.000000");
    expect(posts.map((p) => isNewIb(p, T))).toEqual(before);
  });
});

describe("the divider and the rows take a per-site test (ENGINEERING §10)", () => {
  const T = "2026-11-29 12:00:00.000000";
  const test = (p: Post) => isNewIb(p, T);
  const list = [post(5, "2026-11-29 15:00:00.000000"), post(4, "2026-11-29 13:00:00.000000"), post(3, "2026-11-29 11:00:00.000000"), post(2, "2026-11-29 10:00:00.000000")];

  it("isNew calls the test; an e621 number still compares with an e621 id", () => {
    expect(isNew(list[0], test)).toBe(true);
    expect(isNew(list[2], test)).toBe(false);
    expect(isNew(list[0], null)).toBe(false);
  });

  it("the divider sits before the first post that isn't New", () => {
    expect(dividerIndex(list, test, false)).toBe(2);
    expect(dividerIndex(list.slice(2), test, false)).toBeNull(); // nothing new
    expect(dividerIndex(list.slice(0, 2), test, false)).toBeNull(); // all new, more coming
    expect(dividerIndex(list.slice(0, 2), test, true)).toBe(2); // all new and no more: after the last
  });

  it("a run of one artist's new posts folds at five, never across the divider", () => {
    const run = Array.from({ length: 6 }, (_, i) => post(100 - i, `2026-11-29 15:00:0${5 - i}.000000`, "fox"));
    const older = [post(50, "2026-11-29 10:00:00.000000", "fox")];
    const all = [...run, ...older];
    const rows = feedRows(all, test, dividerIndex(all, test, true), new Set());
    expect(rows.map((r) => r.kind)).toEqual(["post", "post", "post", "more", "divider", "post"]);
    expect(rows[3]).toMatchObject({ kind: "more", count: 3 });
  });
});

describe("isUpdated (O7.3)", () => {
  it("is a file changed after the submission was posted, to the second", () => {
    expect(isUpdated("2026-11-20 10:00:00.1+00", "2026-11-29 22:51:15.375861+00")).toBe(true);
    expect(isUpdated("2026-11-29 22:51:15.1+00", "2026-11-29 22:51:15.9+00")).toBe(false); // the same second
    expect(isUpdated("2026-11-29 22:51:15+00", "2026-11-29 22:51:16+00")).toBe(true);
  });
  it("is not, when either time is missing or not a time", () => {
    expect(isUpdated("2026-11-29 22:51:15+00", null)).toBe(false);
    expect(isUpdated(undefined, "2026-11-29 22:51:15+00")).toBe(false);
    expect(isUpdated("never", "2026-11-29 22:51:15+00")).toBe(false);
  });
});

describe("firstThreshold (O7.5)", () => {
  it("is exactly seven days before now, in the inbox's own form", () => {
    const now = Date.parse("2026-11-30T12:00:00.000Z");
    expect(firstThreshold(now)).toBe("2026-11-23 12:00:00.000000");
    // a post added 6 days 23 hours ago is New on a first sign-in; one added 7 days 1 hour ago is not
    const T = firstThreshold(now);
    expect(isNewIb(post(1, "2026-11-23 13:00:00.000000"), T)).toBe(true);
    expect(isNewIb(post(2, "2026-11-23 11:00:00.000000"), T)).toBe(false);
  });
});

describe("laterTime (M only moves forward)", () => {
  it("keeps the later of two, and takes the one there is", () => {
    expect(laterTime("2026-11-29 10:00:00.000000", "2026-11-29 09:00:00.000000")).toBe("2026-11-29 10:00:00.000000");
    expect(laterTime("2026-11-29 10:00:00.000000", "2026-11-29 11:00:00.000000")).toBe("2026-11-29 11:00:00.000000");
    expect(laterTime(null, "2026-11-29 11:00:00.000000")).toBe("2026-11-29 11:00:00.000000");
    expect(laterTime("2026-11-29 10:00:00.000000", null)).toBe("2026-11-29 10:00:00.000000");
    expect(laterTime(null, null)).toBeNull();
  });
  it("a post whose time can't be read is before every threshold", () => {
    expect(isNewIb(post(1, LONG_AGO), "2026-01-01 00:00:00.000000")).toBe(false);
  });
});
