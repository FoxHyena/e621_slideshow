import { describe, expect, it } from "vitest";
import { BEND, CAP, CAP_GAP, CAP_MARK, capAngle, capWidth, trackPath, edgeAt, gooColor, gooEdge, gooGeo, gooTarget, tabAngle, TUBE, tubeGeo } from "../tube";

describe("the tab bar tube", () => {
  it("is 343 × 64 on a phone, its middle 10 higher: a bend of radius about 978", () => {
    const g = tubeGeo(343);
    expect(g.H).toBe(TUBE + BEND);
    expect(g.R).toBeCloseTo(978, 0);
    // each of the four tabs gets about 83 along the centre line
    expect(g.tw).toBeGreaterThan(82);
    expect(g.tw).toBeLessThan(85);
  });

  it("lays the tabs symmetrically about the middle, the secret one a tab past the end", () => {
    const g = tubeGeo(343);
    expect(tabAngle(g, 0)).toBeCloseTo(-tabAngle(g, 3));
    expect(tabAngle(g, 1)).toBeCloseTo(-tabAngle(g, 2));
    expect(tabAngle(g, 4) - tabAngle(g, 3)).toBeCloseTo(g.tw / g.R);
  });

  it("finds a point's place along the top edge and back", () => {
    const q = gooGeo(tubeGeo(343));
    for (const u of [0, q.L * 0.25, q.L * 0.5, q.L * 0.9, q.L]) {
      const e = gooEdge(q, u);
      expect(edgeAt(q, e.x)).toBeCloseTo(u, 3);
    }
    // the middle of the top edge is the bar's highest point
    expect(gooEdge(q, q.L / 2).y).toBeCloseTo(0, 5);
  });
});

describe("the goo on it", () => {
  const q = gooGeo(tubeGeo(343));

  it("is nothing at zero", () => {
    const t = gooTarget(0, q);
    expect(t.t).toBe(0);
    expect(t.drips).toEqual([]);
  });

  it("lands at 90% along and grows thicker, wider and yellower with each favourite", () => {
    let prev = gooTarget(1, q);
    expect(prev.hu).toBeCloseTo(q.L * 0.9);
    for (const n of [2, 5, 10, 30, 100, 400]) {
      const t = gooTarget(n, q);
      expect(t.t).toBeGreaterThan(prev.t);
      expect(t.uR - t.uL).toBeGreaterThanOrEqual(prev.uR - prev.uL);
      expect(t.tint).toBeGreaterThan(prev.tint);
      prev = t;
    }
    // the bead is 6 to 10 px thick, however much there is
    expect(gooTarget(1, q).t).toBeGreaterThanOrEqual(6);
    expect(gooTarget(100_000, q).t).toBeLessThanOrEqual(10);
  });

  it("keeps drips apart, on the bar, and never longer than the bar is deep", () => {
    const t = gooTarget(200, q);
    expect(t.drips.length).toBeGreaterThan(0);
    const us = t.drips.map((d) => d.u).sort((a, b) => a - b);
    for (let i = 1; i < us.length; i++) expect(us[i] - us[i - 1]).toBeGreaterThanOrEqual(20);
    for (const d of t.drips) {
      expect(d.len).toBeLessThanOrEqual(gooEdge(q, d.u).room);
      expect(d.d).toBeGreaterThanOrEqual(10);
      expect(d.d).toBeLessThanOrEqual(17);
    }
  });

  it("is a pure function of the count, so a reload draws the same goo", () => {
    expect(gooTarget(37, q)).toEqual(gooTarget(37, q));
  });

  it("is white when fresh and cream when old", () => {
    expect(gooColor(0)).toBe("#ffffff");
    expect(gooColor(1)).toBe("#f3e6a8");
    expect(gooColor(5)).toBe("#f3e6a8");
  });
});

describe("the switch's room on the bar (S5)", () => {
  const g = tubeGeo(343, undefined, 72);
  const lc = g.tw * 4 + 72;
  it("tabs are 65.5 wide at 343, touching from the track's start, the last 6 short of the divider", () => {
    expect(g.tw).toBeCloseTo(65.5, 0);
    expect(tabAngle(g, 0) * g.R - g.tw / 2).toBeCloseTo(-lc / 2);
    const lastRight = tabAngle(g, 3) * g.R + g.tw / 2;
    expect(capAngle(g, "divider") * g.R - lastRight).toBeCloseTo(6);
  });
  it("the switch is 66 and ends at the track's end; the secret tab is one tab past Settings, so one tab's scroll brings it to Settings' place", () => {
    expect(capAngle(g, "cap") * g.R + 33).toBeCloseTo(lc / 2);
    expect(tabAngle(g, 4) * g.R - g.tw).toBeCloseTo(tabAngle(g, 3) * g.R);
  });
  it("narrower than a 360 phone (a bar under 328) the switch is its mark alone, 46 wide; the tabs get the 20 back (owner: A. Mark only)", () => {
    expect([capWidth(280), capWidth(288), capWidth(327)]).toEqual([CAP_MARK, CAP_MARK, CAP_MARK]);
    expect([capWidth(328), capWidth(343), capWidth(398)]).toEqual([CAP, CAP, CAP]);
    const n = tubeGeo(288, undefined, CAP_MARK + CAP_GAP);
    const ln = n.tw * 4 + CAP_MARK + CAP_GAP;
    // the designer's measure on a 320 phone: each tab 56.8 where it would be 51.8
    expect(n.tw).toBeCloseTo(56.8, 0);
    expect(tubeGeo(288, undefined, CAP + CAP_GAP).tw).toBeCloseTo(51.8, 0);
    expect(n.sw).toBe(CAP_MARK);
    // the same 6 before the divider, and the switch still ends at the track's end
    expect(capAngle(n, "divider") * n.R - (tabAngle(n, 3) * n.R + n.tw / 2)).toBeCloseTo(6);
    expect(capAngle(n, "cap") * n.R + CAP_MARK / 2).toBeCloseTo(ln / 2);
    expect(capAngle(n, "divider") * n.R + CAP_MARK).toBeCloseTo(ln / 2);
  });
  it("the track ends 3 before the divider, cut along the radius; without the switch it is the round-ended track", () => {
    expect(trackPath(tubeGeo(343))).toBe(tubeGeo(343).di);
    const d = trackPath(g);
    expect(d).not.toBe(g.di);
    // one straight cut (an L) and one round cap, not two
    expect(d.match(/L/g)).toHaveLength(1);
    expect(d.match(/A27 27/g)).toHaveLength(1);
    // the cut is at the divider's angle less 3.75 px (3 and its half width), about the bend's centre, at every width
    for (const W of [320, 343, 430]) {
      const h = tubeGeo(W, undefined, 72);
      const m = trackPath(h).match(/L([\d.-]+) ([\d.-]+)A/)!;
      const a = Math.atan2(+m[1] - W / 2, h.R + 32 - +m[2]);
      expect(a).toBeCloseTo(capAngle(h, "divider") - 3.75 / h.R, 2);
    }
  });
});
