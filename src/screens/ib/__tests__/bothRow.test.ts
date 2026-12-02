import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SiteFailure } from "@/lib/ib/merge";
import { ScreenContext } from "@/shell/context";

/**
 * Which of Both's failures are a row and which are not (DESIGN.md "Notices on Both: a toast, or a row with a button"): a notice that
 * stays true and has a button is a row; the hour's limit and "isn't available" are toasts, so no row is drawn for them.
 */
const fail = (site: "e6" | "ib", cause: SiteFailure["cause"], resumeAt?: number): SiteFailure => ({ site, cause, message: "", resumeAt });

async function rows(failures: SiteFailure[]) {
  const { BothRow } = await import("../BothRow");
  const ctx = { entry: {} as never, visible: true, sheet: null, play: null };
  return renderToStaticMarkup(createElement(ScreenContext.Provider, { value: ctx }, createElement(BothRow, { failures, retry: () => {} })));
}
const text = (html: string) => html.replace(/<(?:svg|button)[^>]*>.*?<\/(?:svg|button)>/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replaceAll("&#x27;", "'");

describe("Both's rows", () => {
  it("posts are missing: the two-line banner with Retry, for either site", async () => {
    const ib = await rows([fail("ib", "unreachable")]);
    expect(text(ib)).toBe("|Inkbunny posts are missing|");
    expect(ib).toContain("nobody-banner");
    expect(ib).toContain('data-testid="both-retry"');
    expect(text(await rows([fail("e6", "unreachable")]))).toBe("|e621 posts are missing|");
  });

  it("signed out: the banner with Sign in", async () => {
    const html = await rows([fail("ib", "signed-out")]);
    expect(text(html)).toBe("|Inkbunny signed you out|");
    expect(html).toContain('data-testid="both-sign-in"');
    expect(html).not.toContain('data-testid="both-retry"');
  });

  it("slowing down: a second line that counts the 30 s, and Retry", async () => {
    const html = await rows([fail("ib", "busy", Date.now() + 30_000)]);
    expect(text(html)).toBe("|Inkbunny asked us to slow down|Trying again in 30 s.|");
    expect(html).toContain('data-testid="both-retry"');
  });

  it("the hour's limit and 'isn't available' are toasts: no row, nothing to press", async () => {
    expect(await rows([fail("ib", "cap", Date.now() + 5 * 60_000)])).toBe("");
    expect(await rows([fail("ib", "off")])).toBe("");
  });

  it("a toast's cause beside a row's: only the row is drawn, in its place", async () => {
    const html = await rows([fail("e6", "unreachable"), fail("ib", "cap", Date.now() + 5 * 60_000)]);
    expect(text(html)).toBe("|e621 posts are missing|");
    expect(html).not.toContain("both-row-ib");
  });
});
