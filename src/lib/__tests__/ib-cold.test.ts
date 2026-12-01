import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Inkbunny links opened cold (S1h; docs/inkbunny/UX.md §13, §1): the "Show Inkbunny in the app" switch, and
 * the state a build without Inkbunny shows for those links.
 */
beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
});
afterAll(() => vi.unstubAllEnvs());

describe("turning Inkbunny on from a cold link", () => {
  it("loads the code, turns it on in place and offers Undo (which turns it off)", async () => {
    const { turnInkbunnyOn } = await import("@/screens/ShowInkbunny");
    const setOn = vi.fn();
    const say = vi.fn();
    expect(await turnInkbunnyOn(() => Promise.resolve({}), setOn, say)).toBe("on");
    expect(setOn).toHaveBeenCalledExactlyOnceWith(true);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][0]).toBe("Inkbunny turned on");
    const action = (say.mock.calls[0][1] as { action: { label: string; onClick: () => void } }).action;
    expect(renderToStaticMarkup(action.label as never)).toContain("Undo");
    action.onClick();
    expect(setOn).toHaveBeenLastCalledWith(false);
  });

  it("when the code won't load: nothing changes, no toast, and the caller says why (§1's footnote)", async () => {
    const { turnInkbunnyOn, CANT_LOAD_INKBUNNY } = await import("@/screens/ShowInkbunny");
    const setOn = vi.fn();
    const say = vi.fn();
    expect(await turnInkbunnyOn(() => Promise.reject(new Error("chunk")), setOn, say)).toBe("failed");
    expect(setOn).not.toHaveBeenCalled();
    expect(say).not.toHaveBeenCalled();
    expect(CANT_LOAD_INKBUNNY).toBe("Couldn't load Inkbunny. Check your connection and try again.");
  });
});

describe("a build without Inkbunny (NEXT_PUBLIC_IB_WORKER unset)", () => {
  it("says it isn't available yet, with the way out to Inkbunny", async () => {
    const { IbUnavailableScreen } = await import("@/shell/screens");
    const html = renderToStaticMarkup(createElement(IbUnavailableScreen, { href: "https://inkbunny.net/s/123", onBack: () => {} }));
    expect(html).toContain("Inkbunny isn&#x27;t available on this site yet");
    expect(html).toContain('href="https://inkbunny.net/s/123"');
    expect(html).toContain("Open on Inkbunny");
    // an artist's name that can't be Inkbunny's has no way out, but still the words
    const none = renderToStaticMarkup(createElement(IbUnavailableScreen, { href: null, onBack: () => {} }));
    expect(none).toContain("isn&#x27;t available");
    expect(none).not.toContain("Open on Inkbunny");
  });

  it("the shell's guard: the three screens have a way out, any other screen none, and it runs before anything loads", async () => {
    const { ibLinkOut } = await import("@/nav/postLinks");
    expect(ibLinkOut({ kind: "ibPost", sub: 5, page: 2 })).toBe("https://inkbunny.net/s/5");
    expect(ibLinkOut({ kind: "ibComic", sub: 5 })).toBe("https://inkbunny.net/s/5");
    expect(ibLinkOut({ kind: "ibArtist", name: "some_one" })).toBe("https://inkbunny.net/some_one");
    expect(ibLinkOut({ kind: "ibArtist", name: "a b" })).toBeNull();
    expect(ibLinkOut({ kind: "post", id: 5 })).toBeUndefined();
    expect(ibLinkOut({ kind: "results", params: "site=ib&text=fox" })).toBeUndefined();
    // The shell asks it first, ahead of the switch that would load `ibCore` for any of these screens. This reads the source: PushedScreen
    // is lazy components under a Next shell, which this node-only vitest can neither render nor run effects for (a render test would
    // need a DOM and the whole shell). The behaviour itself is e2e: the unavailable screen is not reachable there, the Worker being set.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/shell/Shell.tsx", "utf8");
    const at = src.indexOf("function PushedScreen");
    const guard = src.indexOf("ibLinkOut(screen)", at);
    expect(guard).toBeGreaterThan(at);
    expect(guard).toBeLessThan(src.indexOf("switch (screen.kind)", at));
    expect(src.slice(at, src.indexOf("switch (screen.kind)", at))).toContain("IB_WORKER ? undefined");
  });

  it("its three links parse, and Inkbunny's other forms stay out", async () => {
    vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "");
    vi.resetModules();
    const { parseRoute } = await import("@/nav/routes");
    const { IB_WORKER } = await import("@/lib/ib/worker");
    expect(IB_WORKER).toBeNull();
    expect(parseRoute("/ib-post/12", "").screen).toEqual({ kind: "ibPost", sub: 12, page: 0 });
    expect(parseRoute("/ib-comic/12", "").screen).toEqual({ kind: "ibComic", sub: 12 });
    expect(parseRoute("/ib-artist/some_one", "").screen).toEqual({ kind: "ibArtist", name: "some_one" });
    expect(parseRoute("/following", "?view=ib12.0")).toEqual({ screen: { kind: "tab", tab: "following" }, play: null });
    vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  });
});
