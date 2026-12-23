import { describe, expect, it } from "vitest";
import { likedBy, OPENED,
  AWAY_MS, FLUNG_MS, GridSeen, IDLE_MS, LookClock, SKIP_MS, TILE_MS, longLimits, saysOf, type Front, type Look } from "./looks";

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
  it("stops on a still picture nobody touches for a while, and carries on with the next input", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.touched(90_000);
    c.front(null, 92_000);
    expect(out[0]).toMatchObject({ ms: IDLE_MS + 2000 });
    expect(out[0].away).toBeUndefined();
  });
  it("lets a video run without input, by its length, replays capped", () => {
    const { c, out } = clock();
    c.front(pic(1, { m: "video", length: 60 }), 0);
    c.front(pic(2, { m: "video", length: 10 }), 45_000);
    c.front(pic(3, { m: "video", length: 200 }), 145_000);
    c.front(null, 395_000);
    expect(out.map((l) => [l.part, l.away])).toEqual([
      [0.75, undefined],
      [2, undefined],
      [1.25, undefined],
    ]);
  });
  it("a page left open says nothing of the post it was left on, whatever kind it is", () => {
    for (const m of ["image", "gif", "video"] as const) {
      const { c, out } = clock();
      c.front(pic(1, { m, length: m === "video" ? 10 : undefined }), 0);
      c.touched(1000);
      // (what else changes on screen meanwhile isn't someone there)
      c.setCovered(false, 20_000);
      c.setVisible(true, 40_000);
      c.touched(1000 + AWAY_MS);
      c.front(null, 1500 + AWAY_MS);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ ms: 1500, away: true });
      expect(saysOf(out[0], longLimits([]))).toBeNull();
    }
  });
  it("…also when the phone locks itself, long before that; not when you go", () => {
    const left = clock();
    left.c.front(pic(1), 0);
    left.c.setVisible(false, IDLE_MS + 500);
    left.c.soFar(IDLE_MS + 500);
    // (nobody looked at it at all, so it wasn't seen either)
    expect(left.out).toEqual([]);
    const went = clock();
    went.c.front(pic(1), 0);
    went.c.setVisible(false, 12_000);
    went.c.soFar(12_000);
    expect(went.out[0].ms).toBe(12_000);
    expect(saysOf(went.out[0], longLimits([]))).toBe("long");
  });
  it("what you did there, or how long you looked before and after, still counts", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.touched(5000);
    c.did("fav", 900_000);
    c.front(pic(2), 901_000);
    c.touched(909_000);
    c.touched(909_000 + 2 * AWAY_MS);
    c.front(null, 910_000 + 2 * AWAY_MS);
    expect(out.map((l) => [l.ms, l.away, saysOf(l, longLimits([]))])).toEqual([
      [6000, true, "long"],
      [9000, true, "long"],
    ]);
  });
  it("takes back time already counted, once nobody turns out to have been there", () => {
    const { c, out } = clock();
    c.front(pic(1), 0);
    c.soFar(10_000);
    c.touched(AWAY_MS);
    c.front(null, AWAY_MS);
    expect(out.map((l) => l.ms)).toEqual([10_000, 0]);
  });
  it("a look the page was left open on doesn't move how long is long", () => {
    const own = (away?: true): Look[] => Array.from({ length: 40 }, (_, i) => ({ id: i, at: i, s: "feed", m: "image", ms: 100, ...(away && { away }) }));
    expect(longLimits(own())(own()[0])).toBe(100);
    expect(longLimits(own(true))(own()[0])).toBe(6000);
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
  it("an open counts for half once they stay, and for nothing when they leave at once", () => {
    const limit = longLimits([]);
    const opened = (ms: number, s: Look["s"] = "viewer") => look(ms, { s, did: ["open"] });
    expect([saysOf(opened(900), limit), likedBy(opened(900), limit)]).toEqual([null, 0]);
    expect([saysOf(opened(4000), limit), likedBy(opened(4000), limit)]).toEqual(["long", OPENED]);
    expect(likedBy(opened(20_000), limit)).toBe(1);
    // …whatever is long for them
    expect(likedBy(opened(900), () => 500)).toBe(0);
    // the look in the feed it was opened from: no pass, and no like either
    expect(saysOf(opened(400, "feed"), limit)).toBeNull();
    // swiped to in the viewer, not opened
    expect(saysOf(look(4000, { s: "viewer" }), limit)).toBeNull();
    for (const did of ["save", "share", "zoom", "artist"] as const) expect(likedBy(look(400, { did: [did] }), limit)).toBe(1);
  });
  it("a favorite taken back isn't told", () => {
    const out: Look[] = [];
    const clock = new LookClock((l) => out.push(l), 0);
    clock.front({ id: 1, s: "feed", m: "image" }, 0);
    clock.did("fav", 500, 1);
    clock.unfav(2);
    clock.unfav(1);
    clock.close(1000);
    expect(out.map((l) => l.did)).toEqual([["unfav"]]);
    // …nor is it a pass, however short; a long look is still one
    expect(saysOf(out[0], longLimits([]))).toBeNull();
    expect(saysOf({ ...out[0], ms: 20_000 }, longLimits([]))).toBe("long");
  });
});
