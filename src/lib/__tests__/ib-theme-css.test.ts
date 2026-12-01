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
      ["danger", "bar"],
      ["link", "raised-hi"],
      ["link", "well"],
      ["muted", "raised-hi"],
      ["muted", "well"],
      ["score", "bar"],
    ];
    for (const [a, b] of pairs) expect(contrast(c(a), c(b)), `${a} on ${b}`).toBeGreaterThanOrEqual(4.5);
  });

  it("no literal of an e621 site colour is left outside the tokens (ENGINEERING §8b)", () => {
    // every colour the e621 block names, as hex and as rgb()/rgba() in either comma or space form
    const forms = new Set<string>();
    for (const v of e6.values()) {
      const h = /^#([0-9a-f]{6})$/i.exec(v)?.[1];
      const rgb = h ? hex(`#${h}`) : /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v)?.slice(1).map(Number);
      if (!rgb) continue;
      if (h) forms.add(`#${h.toLowerCase()}`);
      forms.add(`rgba?\\(${rgb.join(",\\s*")}\\b`);
      forms.add(`rgba?\\(${rgb.join("\\s+")}\\b`);
    }
    const sites = /\[data-site="(?:e6|ib)"\] \{[^}]*\}/g;
    const outside = css.slice(css.indexOf("}", css.indexOf("@theme {"))).replace(sites, "");
    const hits = [...outside.matchAll(new RegExp([...forms].join("|"), "gi"))].map((m) => m[0]);
    expect(hits).toEqual([]);
    expect(forms.size).toBeGreaterThan(40);
  });

  it("every @theme token made from another colour token is declared again on [data-site] (it'd keep e621's on :root)", () => {
    const again = block("[data-site]");
    for (const [k, v] of theme) if (/var\(--color-/.test(v)) expect(again.has(k) || e6.has(k), k).toBe(true);
    // @theme inline's are inlined into the utilities, where var() resolves on the element; read through
    // var() in plain CSS they'd resolve on :root, so they mustn't be
    const inline = block("@theme inline");
    const derivedInline = [...inline].filter(([, v]) => /var\(--color-/.test(v)).map(([k]) => k);
    expect(derivedInline.length).toBeGreaterThan(0);
    for (const k of derivedInline) expect(again.has(k) || !css.includes(`var(${k})`), k).toBe(true);
    // and the ones made from literal e621 colours, like the art's sunk ring
    expect(again.get("--shadow-sunk-art")).toMatch(/var\(--color-ground\)/);
  });

  it("the status bar colour is each site's ground, and layout's first paint is e621's (THEME_COLOR)", async () => {
    const { THEME_COLOR } = await import("@/nav/theme");
    expect(THEME_COLOR.e6.toLowerCase()).toBe(e6.get("--color-ground"));
    expect(THEME_COLOR.ib.toLowerCase()).toBe(ib.get("--color-ground"));
    const layout = readFileSync(join(__dirname, "../../app/layout.tsx"), "utf8");
    expect(layout).toContain(`themeColor: "${THEME_COLOR.e6}"`);
  });

  it("a site flip shows the tab bar's new colours at once, both ways (S1c round 3, #1)", () => {
    for (const part of ["old", "new"]) {
      expect(css).toContain(`:root[data-site-was="e6"][data-site="ib"]::view-transition-${part}(tabbar)`);
      expect(css).toContain(`:root[data-site-was="ib"]:not([data-site="ib"])::view-transition-${part}(tabbar)`);
    }
    const t = readFileSync(join(__dirname, "../../nav/transition.ts"), "utf8");
    expect(t).toContain('root.dataset.siteWas = root.dataset.site ?? "e6"');
    expect(t.match(/delete root\.dataset\.siteWas/g)).toHaveLength(2);
  });
});
