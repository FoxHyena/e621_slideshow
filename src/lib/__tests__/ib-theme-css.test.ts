import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The site themes in globals.css (docs/inkbunny/UX.md §14, ENGINEERING §8b). */
const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");

function block(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf("}", start));
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => {
  const [r, g, b] = hex(h).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("the site theme blocks", () => {
  const e6 = block('[data-site="e6"]');
  const ib = block('[data-site="ib"]');
  const theme = block("@theme");

  it("name the same tokens", () => {
    expect([...ib.keys()].sort()).toEqual([...e6.keys()].sort());
    expect(e6.size).toBeGreaterThan(15);
  });

  it("the e621 block is @theme's own values, so it can't drift", () => {
    for (const [k, v] of e6) expect(theme.get(k), k).toBe(v);
  });

  it("Inkbunny's small-text pairs read at 4.5:1 or better (UX §14)", () => {
    const c = (t: string) => ib.get(`--color-${t}`) ?? (t === "fg" ? "#ffffff" : t === "heart" ? theme.get("--color-heart")! : "");
    const pairs: [string, string][] = [
      ["fg", "ground"],
      ["fg", "panel"],
      ["muted", "panel"],
      ["muted", "raised"],
      ["link", "panel"],
      ["link", "bar"],
      ["on-gold", "gold"],
      ["gold", "raised-hi"],
      ["fg", "raised-hi"],
      ["score", "panel"],
      ["score", "raised"],
      ["heart", "fav-on"],
      ["fg", "fav-on"],
      ["danger", "raised"],
      ["danger", "panel"],
    ];
    for (const [a, b] of pairs) expect(contrast(c(a), c(b)), `${a} on ${b}`).toBeGreaterThanOrEqual(4.5);
  });

  it("no literal e621 navy, link blue or gold is left outside the tokens (ENGINEERING §8b)", () => {
    const outside = css.slice(css.indexOf("}", css.indexOf("@theme {"))).replace(/\[data-site="e6"\] \{[^}]*\}/, "");
    expect(outside).not.toMatch(/rgba\(2,\s*15,\s*35|rgb\(2 15 35|rgba\(180,\s*199,\s*217|rgb\(232 196 70|#071631|#0a1d3b/);
  });
});
