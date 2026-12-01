import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppMark } from "@/components/Avatar";

/** Where the theme reaches into components (UX §14; S1c rounds 1 and 2). */
const src = (p: string) => readFileSync(join(__dirname, "../..", p), "utf8");

describe("the app mark and the sign-in sheet under the site themes", () => {
  it("the logo mark keeps its literal gold and navy; a themed one reads the screen's tokens", () => {
    const logo = renderToStaticMarkup(createElement(AppMark));
    expect(logo).toContain("stop-color:#2B4D80");
    expect(logo).toContain("fill:#E8C446");
    expect(logo).not.toContain("var(--color-");
    const themed = renderToStaticMarkup(createElement(AppMark, { themed: true }));
    for (const t of ["raised-hi", "raised", "lip-gold", "gold"]) expect(themed).toContain(`var(--color-${t})`);
    expect(themed).not.toMatch(/#2B4D80|#E8C446/i);
  });

  it("FeedView's feed-end and caught-up marks are the themed ones; the sidebar's and Settings' are the logo", () => {
    const marks = (f: string) => [...src(f).matchAll(/<AppMark\b[^>]*>/g)].map((m) => m[0]);
    const feed = marks("feed/FeedView.tsx");
    expect(feed.length).toBe(2);
    for (const m of feed) expect(m).toMatch(/\bthemed\b/);
    for (const f of ["shell/Sidebar.tsx", "screens/SettingsHome.tsx"]) for (const m of marks(f)) expect(m, f).not.toMatch(/\bthemed\b/);
  });

  it("the e621 sign-in sheet keeps e621's colours over an Inkbunny screen", () => {
    expect(src("screens/SignIn.tsx")).toMatch(/<Sheet [^>]*site="e6"/);
    expect(src("shell/Sheet.tsx")).toMatch(/className="sheet-layer"[^>]*data-site=\{site\}/);
  });
});
