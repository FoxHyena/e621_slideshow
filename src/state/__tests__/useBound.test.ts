// @vitest-environment jsdom
import { createElement, act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FILTERS } from "@/lib/feed/filters";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const { createRegistry } = await import("../feeds");
const { useBoundFrom } = await import("../useBound");

const env = { ratings: { s: true, q: true, e: true }, creds: null, user: null };
const spec = (tags: string) => ({ kind: "search" as const, tags, filters: DEFAULT_FILTERS });
const tick = () => act(async () => void (await Promise.resolve()));

describe("useBound", () => {
  let unmount: (() => void) | null = null;
  afterEach(() => unmount?.());

  function mount(reg: ReturnType<typeof createRegistry>, key: string) {
    const seen: (string | undefined)[] = [];
    const Probe = (): ReactNode => {
      seen.push(useBoundFrom(reg, key)?.key);
      return null;
    };
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));
    unmount = () => act(() => root.unmount());
    return seen;
  }

  it("re-renders when a screen binds its feed after the reader mounted, and not for the same feed again or another entry", async () => {
    const reg = createRegistry(() => vi.fn().mockResolvedValue([]));
    const wolf = reg.get(spec("wolf"), env);
    const seen = mount(reg, "entry");
    expect(seen).toEqual([undefined]);
    reg.bind("entry", wolf);
    await tick();
    expect(seen).toEqual([undefined, wolf.key]);
    reg.bind("entry", wolf);
    await tick();
    expect(seen).toHaveLength(2);
    reg.bind("other", reg.get(spec("fox"), env));
    await tick();
    expect(seen).toHaveLength(2);
    const fox = reg.get(spec("fox"), env);
    reg.bind("entry", fox);
    await tick();
    expect(seen).toEqual([undefined, wolf.key, fox.key]);
  });
});
