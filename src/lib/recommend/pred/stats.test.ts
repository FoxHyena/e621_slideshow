import { describe, expect, it } from "vitest";
import { bootstrap90, mean, sd, seeded, verdict } from "./stats";

describe("lab statistics", () => {
  it("means, spreads and repeatable draws", () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([])).toBe(0);
    expect(sd([1, 2, 3])).toBe(1);
    expect(sd([5])).toBe(0);
    const [a, b] = [seeded(3), seeded(3)];
    expect([a(), a()]).toEqual([b(), b()]);
  });
  it("an interval holds the mean, and a constant gain has no width", () => {
    const [lo, hi] = bootstrap90([-1, 0, 1, 2, 3]);
    expect(lo).toBeLessThan(1);
    expect(hi).toBeGreaterThan(1);
    expect(bootstrap90([2, 2, 2])).toEqual([2, 2]);
  });
  it("the bar: proven, unproven, worse", () => {
    const flat = { gains: [0, 0, 0, 0], noise: 0.1 };
    expect(verdict({ gains: [1, 1, 2, 1], noise: 0.1 }, [flat])).toBe("proven");
    expect(verdict({ gains: [3, -1, -1, 0], noise: 0.1 }, [flat])).toBe("unproven");
    // a gain on the main score doesn't excuse a drop elsewhere
    expect(verdict({ gains: [1, 1, 2, 1], noise: 0.1 }, [{ gains: [-1, -1, 0, 0], noise: 0.1 }])).toBe("worse");
    expect(verdict({ gains: [-0.05, -0.05], noise: 0.1 }, [])).toBe("unproven");
  });
});
