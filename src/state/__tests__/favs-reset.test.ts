import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { ibKey } from "@/lib/ib/ids";

/** The wiring in `getFavs()`: an Inkbunny account change resets Inkbunny's hearts and only those (OR.2); a pending heart's life. */
const send = vi.fn(async () => "ok" as const);
vi.mock("@/shell/lazy", () => ({ ibCore: () => Promise.resolve({ ibHeart: send, readingOnlyTap: () => {} }) }));
vi.mock("@/shell/toast", () => ({ toast: Object.assign(() => {}, { error: vi.fn() }) }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: { username: "fox", apiKey: "k" } }), subscribe: () => () => {} } }) }));

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const ibPost = () => makePost({ id: ibKey(5, 0), stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 5, is_favorited: false } });

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 });
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  send.mockClear();
  vi.resetModules();
});

describe("getFavs and the Inkbunny account", () => {
  it("signing out of Inkbunny forgets its hearts", async () => {
    const { getIbFlags } = await import("@/state/ibFlags");
    const { getFavs, favedOf } = await import("@/state/favs");
    (await import("@/lib/ib/heartWire")).wireHearts();
    const flags = getIbFlags();
    flags.signedIn("me", "ok");
    const favs = getFavs();
    favs.toggle(ibPost());
    await tick();
    expect(send).toHaveBeenCalledWith(5, true);
    expect(favedOf(favs.store.get(), ibPost())).toBe(true);
    flags.setUser(null);
    expect(favedOf(favs.store.get(), ibPost())).toBe(false);
    expect(favs.store.get().overlay.size).toBe(0);
  });

  it("another Inkbunny account starts clean too", async () => {
    const { getIbFlags } = await import("@/state/ibFlags");
    const { getFavs, favedOf } = await import("@/state/favs");
    (await import("@/lib/ib/heartWire")).wireHearts();
    const flags = getIbFlags();
    flags.signedIn("me", "ok");
    const favs = getFavs();
    favs.toggle(ibPost());
    await tick();
    flags.signedIn("someone_else", "ok");
    expect(favedOf(favs.store.get(), ibPost())).toBe(false);
  });
});
