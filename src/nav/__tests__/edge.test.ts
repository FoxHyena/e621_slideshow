import { describe, expect, it } from "vitest";
import { COMMIT_SHARE, FLING, releaseGoesBack, velocity } from "../edgeSwipe";
import { overscrolled } from "../viewport";

describe("the edge swipe's release", () => {
  const W = 390;
  it("goes back past a third of the width, and springs back short of it", () => {
    expect(releaseGoesBack(W * COMMIT_SHARE + 1, 0, W)).toBe(true);
    expect(releaseGoesBack(W * COMMIT_SHARE - 1, 0, W)).toBe(false);
  });
  it("a flick to the right goes back from anywhere; one to the left stays", () => {
    expect(releaseGoesBack(30, FLING, W)).toBe(true);
    expect(releaseGoesBack(W * 0.8, -FLING, W)).toBe(false);
    // a slow drift left past the line still goes back
    expect(releaseGoesBack(W * 0.6, -0.1, W)).toBe(true);
  });
});

describe("the edge swipe's velocity", () => {
  it("is px per ms over the last ~80 ms", () => {
    expect(velocity([])).toBe(0);
    expect(velocity([[0, 0]])).toBe(0);
    expect(velocity([[0, 0], [100, 10], [150, 60], [180, 90]])).toBeCloseTo((90 - 10) / 80);
    expect(velocity([[0, 0], [16, 16]])).toBe(1);
  });
});

describe("the window after the keyboard", () => {
  it("is past the page's end by how much the window is scrolled beyond it", () => {
    expect(overscrolled(0, 800, 800)).toBe(0);
    expect(overscrolled(300, 800, 800)).toBe(300); // a short page iOS left scrolled
    expect(overscrolled(1000, 3000, 800)).toBe(0);
    expect(overscrolled(2500, 3000, 800)).toBe(300);
  });
});
