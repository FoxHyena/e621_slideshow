// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { createStore } from "@/state/store";
import type { IbFlags } from "@/state/ibFlags";

/** Phase 6 final review: For You's wait for the Inkbunny seeds starts again when the member signs back in during the same visit. */
const flags = createStore<IbFlags>({ on: true, user: "me", hearts: "ok" });
vi.mock("@/state/ibFlags", () => ({ getIbFlags: () => ({ store: flags }) }));
let release: () => void = () => {};
vi.mock("@/shell/lazy", () => ({
  ibCore: () => Promise.resolve({ getIbSeeds: () => ({ settled: () => new Promise<void>((r) => (release = r)) }) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useIbSeedsWait", () => {
  it("waits, ends, and waits again after a sign-out and a sign-in", async () => {
    const { useIbSeedsWait } = await import("@/screens/ibSeedsWait");
    const seen: boolean[] = [];
    const Probe = () => (seen.push(useIbSeedsWait()), null);
    const root = createRoot(document.createElement("div"));
    const last = () => seen[seen.length - 1];
    await act(async () => root.render(createElement(Probe)));
    expect(last()).toBe(true);
    await act(async () => release());
    expect(last()).toBe(false);
    await act(async () => flags.set((f) => ({ ...f, user: null })));
    expect(last()).toBe(false);
    await act(async () => flags.set((f) => ({ ...f, user: "me" })));
    expect(last()).toBe(true);
    await act(async () => release());
    expect(last()).toBe(false);
    await act(async () => root.unmount());
  });
});
