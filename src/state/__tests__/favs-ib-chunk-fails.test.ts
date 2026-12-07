import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { ibKey } from "@/lib/ib/ids";
import { createFavs, favedOf, type IbHeartDeps } from "../favs";

/** P6 (2026-12-07): an Inkbunny heart whose chunk can't load (offline, a deploy meanwhile) goes back and says so; it never stays lit. */
const stats = { score: { up: 0, down: 0, total: 0 }, fav_count: 1, is_favorited: false };

describe("an Inkbunny heart that can't be sent", () => {
  it("rolls back and says why when the chunk fails to load", async () => {
    const said: string[] = [];
    const ib: IbHeartDeps = {
      state: () => ({ user: "me", hearts: "ok" }),
      send: () => Promise.reject(new Error("Loading chunk 123 failed")),
      signIn: () => {},
      open: () => {},
    };
    const f = createFavs(() => null, (m) => said.push(m), undefined, ib);
    const post = makePost({ id: ibKey(5, 0), stats });
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(true);
    await vi.waitFor(() => expect(favedOf(f.store.get(), post)).toBe(false));
    expect(said).toEqual(["Couldn't reach Inkbunny"]);
    expect(f.store.get().changedIb).toBe(0);
  });

  it("says nothing when the tap was undone before the chunk failed: the heart already shows what Inkbunny has", async () => {
    const said: string[] = [];
    let fail!: () => void;
    const sent: boolean[] = [];
    const ib: IbHeartDeps = {
      state: () => ({ user: "me", hearts: "ok" }),
      send: (_, add) => {
        sent.push(add);
        return new Promise((_, reject) => (fail = () => reject(new Error("Loading chunk 123 failed"))));
      },
      signIn: () => {},
      open: () => {},
    };
    const f = createFavs(() => null, (m) => said.push(m), undefined, ib);
    const post = makePost({ id: ibKey(5, 0), stats });
    f.toggle(post);
    await vi.waitFor(() => expect(sent).toEqual([true]));
    // undone while the code is still loading
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(false);
    fail();
    await new Promise((r) => setTimeout(r, 0));
    expect(favedOf(f.store.get(), post)).toBe(false);
    expect(said).toEqual([]);
    expect(sent).toEqual([true]);
  });
});
