import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, ibKey } from "@/lib/ib/ids";
import { createFavs, type IbHeartDeps } from "../favs";

/** Phase 6 final review: an Inkbunny heart must not make e621's Favorites read again (and the reverse); fakes only. */
const stats = { score: { up: 0, down: 0, total: 0 }, fav_count: 1, is_favorited: false };
const make = () => {
  const ib: IbHeartDeps = { state: () => ({ user: "me", hearts: "ok" }), send: async () => "ok", signIn: () => {}, open: () => {} };
  const e6 = { add: vi.fn().mockResolvedValue(undefined), remove: vi.fn().mockResolvedValue(undefined) };
  return createFavs(() => ({ username: "fox", apiKey: "k" }), () => {}, e6, ib);
};
const counts = (f: ReturnType<typeof make>) => {
  const { changed, changedIb } = f.store.get();
  return { e6: changed, ib: changedIb };
};

describe("which Favorites a heart makes stale", () => {
  it("an Inkbunny heart bumps Inkbunny's count and leaves e621's", async () => {
    const f = make();
    f.toggle(makePost({ id: ibKey(5, 0), stats }));
    await vi.waitFor(() => expect(counts(f)).toEqual({ e6: 0, ib: 1 }));
  });

  it("an e621 heart bumps e621's count and leaves Inkbunny's", async () => {
    const f = make();
    f.toggle(makePost({ id: e6Id(7), stats }));
    await vi.waitFor(() => expect(counts(f)).toEqual({ e6: 1, ib: 0 }));
  });
});
