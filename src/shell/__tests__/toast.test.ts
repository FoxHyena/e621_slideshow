import { beforeEach, describe, expect, it, vi } from "vitest";

type Mod = typeof import("../toast");
let mod: Mod;

/** A stand-in for Sonner: records what it was asked to show. */
function fakeSonner(shown: string[]) {
  const toast = Object.assign((m: unknown) => void shown.push(`plain ${m}`), { error: (m: unknown) => void shown.push(`error ${m}`) });
  return { toast } as unknown as typeof import("sonner");
}
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.resetModules();
  mod = await import("../toast");
});

describe("toast without Sonner in the first load", () => {
  it("holds toasts until the Toaster is on the page, then shows them in order", async () => {
    const want = vi.fn();
    mod.onToastWanted(want);
    mod.toast("one");
    mod.toast.error("two");
    expect(want).toHaveBeenCalled();
    const shown: string[] = [];
    await settle();
    expect(shown).toEqual([]);
    mod.toasterMounted(fakeSonner(shown));
    await settle();
    expect(shown).toEqual(["plain one", "error two"]);
    mod.toast("three");
    await settle();
    expect(shown).toEqual(["plain one", "error two", "plain three"]);
  });

  it("a toast asked for before the Shell is listening fetches the Toaster as soon as it is", () => {
    mod.toast("early");
    const want = vi.fn();
    mod.onToastWanted(want);
    expect(want).toHaveBeenCalledTimes(1);
  });

  it("asks again at each toast until the Toaster mounts (a chunk that failed is fetched again), and not after", async () => {
    const want = vi.fn();
    mod.onToastWanted(want);
    mod.toast("a");
    mod.toast("b");
    expect(want).toHaveBeenCalledTimes(2);
    mod.toasterMounted(fakeSonner([]));
    mod.toast("c");
    expect(want).toHaveBeenCalledTimes(2);
  });
});
