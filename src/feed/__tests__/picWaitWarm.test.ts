import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Pictures fetched and decoded ahead (a comic's next pages): held, the last few used, and let go when they fail. */
const made: FakeImage[] = [];
class FakeImage {
  src = "";
  decoding = "";
  fetchPriority = "";
  settle!: (ok: boolean) => void;
  constructor() {
    made.push(this);
  }
  decode() {
    return new Promise<void>((res, rej) => (this.settle = (ok) => (ok ? res() : rej(new Error("bad")))));
  }
}

let warm: typeof import("../picWaitWarm").warm;
let isWarm: typeof import("../picWaitWarm").isWarm;
beforeEach(async () => {
  made.length = 0;
  vi.stubGlobal("Image", FakeImage);
  vi.resetModules();
  ({ warm, isWarm } = await import("../picWaitWarm"));
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("warm", () => {
  it("fetches once, the next pages first, and is warm once decoded", async () => {
    warm("a.jpg", true);
    warm("b.jpg");
    warm("a.jpg");
    expect(made.map((i) => [i.src, i.fetchPriority])).toEqual([
      ["a.jpg", "high"],
      ["b.jpg", "low"],
    ]);
    expect(isWarm("a.jpg")).toBe(false);
    made[0].settle(true);
    await flush();
    expect(isWarm("a.jpg")).toBe(true);
    expect(isWarm(null)).toBe(false);
  });
  it("lets go of one that fails, so it can be asked again", async () => {
    warm("bad.jpg");
    made[0].settle(false);
    await flush();
    expect(isWarm("bad.jpg")).toBe(false);
    warm("bad.jpg");
    expect(made).toHaveLength(2);
  });
  it("holds the last eight used: asking again keeps one", async () => {
    for (let i = 0; i < 8; i++) warm(`${i}.jpg`);
    made.forEach((m) => m.settle(true));
    await flush();
    // 0 is used again, so 1 is the oldest when a ninth comes
    warm("0.jpg");
    warm("8.jpg");
    expect(isWarm("0.jpg")).toBe(true);
    expect(isWarm("1.jpg")).toBe(false);
    expect(isWarm("7.jpg")).toBe(true);
  });
});
