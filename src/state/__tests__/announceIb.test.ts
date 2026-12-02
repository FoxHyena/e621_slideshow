import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANNOUNCED_KEY, announced, gateOpen, markAnnounced, verdict, type Moment } from "../announceIb";

/**
 * The one-time "Inkbunny is here" announcement (docs/inkbunny/UX.md "The announcement", DECISIONS 2026-12-01): the release gate
 * reads only "1"; it shows once per device, never with Inkbunny on, and only when nothing else is up.
 */

const clear: Moment = { hasIb: true, ibOn: false, seen: false, covered: false, onFollowing: false, settling: false, firstRun: false };

describe("the release gate", () => {
  it("is open for 1 and nothing else", () => {
    expect(gateOpen("1")).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes", " 1", "1 "]) expect(gateOpen(v)).toBe(false);
  });

  describe("as the app reads it (NEXT_PUBLIC_IB_ANNOUNCE, a build-time constant)", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });
    const lazyWith = async (value: string | undefined) => {
      vi.resetModules();
      if (value === undefined) vi.stubEnv("NEXT_PUBLIC_IB_ANNOUNCE", undefined as unknown as string);
      else vi.stubEnv("NEXT_PUBLIC_IB_ANNOUNCE", value);
      return (await import("@/shell/lazy")).IbAnnounce;
    };
    it("leaves no sheet at all when unset or anything but 1", async () => {
      for (const v of [undefined, "", "0", "true"]) expect(await lazyWith(v)).toBeNull();
    });
    it("has the lazy sheet when 1", async () => {
      expect(await lazyWith("1")).not.toBeNull();
    });
  });
});

describe("once per device", () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is not seen on a fresh device, and is once marked", () => {
    expect(announced()).toBe(false);
    markAnnounced();
    expect(kept.get(ANNOUNCED_KEY)).toBe("1");
    expect(announced()).toBe(true);
  });

  it("never nags a device that cannot remember", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    expect(announced()).toBe(true);
    expect(() => markAnnounced()).not.toThrow();
  });
});

describe("when it shows", () => {
  it("shows on a clear first screen", () => {
    expect(verdict(clear)).toBe("show");
  });
  it("never when seen, when Inkbunny is already on, or when this build has no Inkbunny", () => {
    expect(verdict({ ...clear, seen: true })).toBe("never");
    expect(verdict({ ...clear, ibOn: true })).toBe("never");
    expect(verdict({ ...clear, hasIb: false })).toBe("never");
  });
  it("not over a sheet, the player, the viewer or the reader (one of them is `covered`)", () => {
    expect(verdict({ ...clear, covered: true })).toBe("not now");
  });
  it("on Following it waits for the sign-in check and the follows, and not over the first-run list", () => {
    expect(verdict({ ...clear, onFollowing: true, settling: true })).toBe("wait");
    expect(verdict({ ...clear, onFollowing: true, firstRun: true })).toBe("not now");
    expect(verdict({ ...clear, onFollowing: true })).toBe("show");
    // the same facts on another screen change nothing
    expect(verdict({ ...clear, settling: true, firstRun: true })).toBe("show");
  });
  it("seen wins over everything else", () => {
    expect(verdict({ ...clear, seen: true, covered: true, onFollowing: true, settling: true })).toBe("never");
  });
});
