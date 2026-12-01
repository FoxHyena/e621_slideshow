import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `ensureInkbunnyOn` (S1h round 3; docs/inkbunny/UX.md §13, §1): the turn-on a tapped keyword or artist on a cold link, and the row's
 * switch, share. Its collaborators are stubbed: the chunk's loader, the flag, the prefs setter and the toast.
 */
let on = false;
const setIbOn = vi.fn();
const toast = vi.fn();
const load = vi.fn<() => Promise<unknown>>();
vi.mock("@/shell/lazy", () => ({ ibCore: () => load() }));
vi.mock("@/shell/toast", () => ({ toast: (...a: unknown[]) => toast(...a) }));
vi.mock("@/shell/toastLook", () => ({ actionLook: () => ({}), act: (label: string, onClick: () => void) => ({ label, onClick }) }));
vi.mock("@/state/ibFlags", () => ({ getIbFlags: () => ({ store: { get: () => ({ on }) } }) }));
vi.mock("@/state/prefs", () => ({ getPrefs: () => ({ setIbOn }) }));

beforeEach(() => {
  on = false;
  setIbOn.mockReset();
  toast.mockReset();
  load.mockReset();
});

describe("ensureInkbunnyOn", () => {
  it("is true at once when Inkbunny is on already, and loads nothing", async () => {
    on = true;
    const { ensureInkbunnyOn } = await import("@/screens/ibTurnOn");
    expect(await ensureInkbunnyOn()).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it("two calls join one turn-on: one load, one toast, busy while it runs and clear after", async () => {
    let done: () => void = () => {};
    load.mockImplementation(() => new Promise<void>((r) => (done = r)));
    const { ensureInkbunnyOn, turnOnState } = await import("@/screens/ibTurnOn");
    const a = ensureInkbunnyOn();
    const b = ensureInkbunnyOn();
    expect(a).toBe(b);
    expect(turnOnState.get().busy).toBe(true);
    done();
    expect(await a).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(setIbOn).toHaveBeenCalledExactlyOnceWith(true);
    expect(toast.mock.calls.filter((c) => c[0] === "Inkbunny turned on")).toHaveLength(1);
    expect(turnOnState.get()).toEqual({ busy: false, failed: false });
  });

  it("a load that fails, with no row on screen: false, nothing turned on, and a toast says so", async () => {
    load.mockRejectedValue(new Error("chunk"));
    const { ensureInkbunnyOn, turnOnState, CANT_LOAD_INKBUNNY, rows } = await import("@/screens/ibTurnOn");
    expect(rows.count).toBe(0);
    expect(await ensureInkbunnyOn()).toBe(false);
    expect(setIbOn).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledExactlyOnceWith(CANT_LOAD_INKBUNNY);
    expect(turnOnState.get()).toEqual({ busy: false, failed: true });
  });

  it("with a row on screen the footnote says so, not a toast", async () => {
    load.mockRejectedValue(new Error("chunk"));
    const { ensureInkbunnyOn, rows } = await import("@/screens/ibTurnOn");
    rows.count++;
    try {
      expect(await ensureInkbunnyOn()).toBe(false);
      expect(toast).not.toHaveBeenCalled();
    } finally {
      rows.count--;
    }
  });

  it("storage refusing to save the switch is a failure, not a stuck busy flag or a rejection", async () => {
    load.mockResolvedValue({});
    setIbOn.mockImplementation(() => {
      throw new Error("quota");
    });
    const { ensureInkbunnyOn, turnOnState } = await import("@/screens/ibTurnOn");
    expect(await ensureInkbunnyOn()).toBe(false);
    expect(turnOnState.get().busy).toBe(false);
    // and a next tap asks anew
    setIbOn.mockReset();
    expect(await ensureInkbunnyOn()).toBe(true);
  });
});
