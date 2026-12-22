import { describe, expect, it } from "vitest";
import { FLUNG_MS, GridSeen, IDLE_MS, LookClock, SKIP_MS, TILE_MS, longLimits, saysOf, type Front, type Look } from "./looks";

const pic = (id: number, more: Partial<Front> = {}): Front => ({ id, s: "feed", m: "image", ...more });
function clock() {
  const out: Look[] = [];
  return { c: new LookClock((l) => out.push(l), 0), out };
}

describe("the look clock", () => {
  it("times one post at a time", () => {
    const { c, out } = clock();
    c.front(pic(1, { n: 0, by: "pred" }), 0);
    c.front(pic(2), 4000);
    c.front(null, 6500);
    expect(out).toEqual([
      { id: 1, at: 0, s: "feed", m: "image", ms: 4000, n: 0, by: "pred" },
      { id: 2, at: 4000, s: "feed", m: "image", ms: 2500 },
    ]);
  });
  it("counts only while the page is visible and nothing covers the post, and one look stays one row", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.setVisible(false, 1000);
    c.setVisible(true, 61_000);
    c.setCovered(true, 62_000);
    c.touched(63_000); // a tap in the sheet
    c.setCovered(false, 90_000);
    c.front(null, 91_000);
    expect(out).toHaveLength(1);
    expect(out[0].ms).toBe(3000);
  });
  it("a post that comes in front behind a sheet or a hidden page waits", () => {
    const { c, out } = clock();
    c.setCovered(true, 0);
    c.front(pic(1), 100);
    c.setCovered(false, 5000);
    c.front(null, 6000);
    expect(out[0].ms).toBe(1000);
  });
  it("stops on a still picture nobody touches, and carries on with the next input", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.touched(600_000);
    c.front(null, 602_000);
    expect(out[0].ms).toBe(IDLE_MS + 2000);
  });
  it("lets a video run without input, by its length, replays capped", () => {
    const { c, out } = clock();
    c.front(pic(1, { m: "video", length: 60 }), 0);
    c.front(pic(2, { m: "video", length: 10 }), 45_000);
    c.front(null, 345_000);
    expect(out.map((l) => l.part)).toEqual([0.75, 2]);
  });
  it("a fling is not a look, unless you did something", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.front(pic(2), FLUNG_MS - 1);
    c.did("fav", FLUNG_MS + 10);
    c.front(null, FLUNG_MS + 20);
    expect(out.map((l) => [l.id, l.did])).toEqual([[2, ["fav"]]]);
  });
  it("Play turning by itself says nothing; what you do there does, without a time", () => {
    const { c, out } = clock();
    c.front(pic(1, { s: "play" }), 0);
    c.front(pic(2, { s: "play" }), 6000);
    c.did("pause", 7000);
    c.did("pause", 7500);
    c.front(pic(3, { s: "play" }), 12_000);
    c.front(null, 18_000);
    expect(out).toEqual([{ id: 2, at: 6000, s: "play", m: "image", did: ["pause"] }]);
  });
  it("doesn't credit a late act to the post that came after", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.front(pic(2), 1000);
    c.did("fav", 1100, 1);
    c.front(null, 2000);
    expect(out[1].did).toBeUndefined();
  });
});

describe("Play's Next, and the grid", () => {
  it("Next is a skip only when it comes soon", () => {
    const { c, out } = clock();
    c.front(pic(1, { s: "play" }), 0);
    c.did("skip", SKIP_MS - 1);
    c.front(pic(2, { s: "play" }), SKIP_MS);
    c.did("skip", SKIP_MS * 3);
    c.front(null, SKIP_MS * 3);
    expect(out.map((l) => [l.id, l.did])).toEqual([[1, ["skip"]]]);
  });
  it("a fling through the grid marks nothing seen; a tile that stayed is seen once", () => {
    const seen: number[] = [];
    const g = new GridSeen((id) => seen.push(id));
    for (let i = 0; i < 100; i++) g.inView([i * 3, i * 3 + 1, i * 3 + 2], i * 50);
    g.inView([900, 901], 10_000);
    g.inView([901, 902], 10_000 + TILE_MS);
    g.inView([900, 901], 10_000 + TILE_MS + 100);
    g.inView([], 30_000);
    expect(seen).toEqual([297, 298, 299, 900, 901].filter((id) => id >= 297));
  });
});

describe("what a look says", () => {
  const look = (ms: number, more: Partial<Look> = {}): Look => ({ id: 1, at: 0, s: "feed", m: "image", ms, ...more });
  it("long is relative to your own looks on that surface and kind, once there are enough", () => {
    const slow = Array.from({ length: 50 }, (_, i) => look(10_000 + i * 100));
    const limit = longLimits(slow);
    expect(saysOf(look(9000), longLimits([]))).toBe("long");
    expect(saysOf(look(9000), limit)).toBe(null);
    expect(saysOf(look(20_000), limit)).toBe("long");
    // looks in the feed say nothing about how long the viewer's are
    expect(limit(look(0, { s: "viewer" }))).toBe(longLimits([])(look(0, { s: "viewer" })));
  });
  it("a quick one in the feed is a pass; a grid tile never is", () => {
    const limit = longLimits([]);
    expect(saysOf(look(500), limit)).toBe("pass");
    expect(saysOf(look(3000), limit)).toBe(null);
    expect(saysOf(look(500, { s: "viewer" }), limit)).toBe(null);
    expect(saysOf({ id: 1, at: 0, s: "grid", m: "image" }, limit)).toBe(null);
  });
  it("what you did outweighs the time", () => {
    const limit = longLimits([]);
    expect(saysOf(look(400, { did: ["fav"] }), limit)).toBe("long");
    expect(saysOf(look(60_000, { did: ["open", "no"] }), limit)).toBe("pass");
    expect(saysOf({ id: 1, at: 0, s: "play", m: "image", did: ["skip"] }, limit)).toBe("pass");
  });
});
