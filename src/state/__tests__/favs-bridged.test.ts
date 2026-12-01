import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, ibKey, submissionOf } from "@/lib/ib/ids";
import { createFavs, favCountOf, favedOf, heartOf } from "../favs";

/**
 * The e621 heart on an Inkbunny post that has an e621 twin (S3a, UX §9): the heart does e621, with e621's
 * own state and count, through the existing e621 favorites code. Fakes only.
 */

const KEY = { username: "fox", apiKey: "k123" };

/** An Inkbunny post whose file is e621 post 4512345, which has 10 favorites there and none from this user. */
const bridged = (over: { faved?: boolean } = {}) =>
  makePost({
    id: ibKey(3812345, 0),
    stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 99, is_favorited: false },
    ib: { sub: 3812345, page: 0, pageCount: 1, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null, e6Id: e6Id(4512345), e6Stats: { faved: over.faved ?? false, favs: 10 } },
  });
const alone = () => makePost({ id: ibKey(3812346, 0), stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 5, is_favorited: false } });

describe("the heart on a bridged Inkbunny post (O-S3a.4)", () => {
  it("reads e621's state and count, not Inkbunny's", () => {
    const f = createFavs(() => KEY, () => {}, { add: vi.fn(), remove: vi.fn() });
    expect(heartOf(bridged()).id).toBe(e6Id(4512345));
    expect(favedOf(f.store.get(), bridged({ faved: true }))).toBe(true);
    expect(favCountOf(f.store.get(), bridged())).toBe(10);
  });

  it("favorites the e621 twin through e621's call, and shows it at once, counted", async () => {
    const add = vi.fn().mockResolvedValue(undefined);
    const f = createFavs(() => KEY, () => {}, { add, remove: vi.fn() });
    const post = bridged();
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(true);
    expect(favCountOf(f.store.get(), post)).toBe(11);
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    // the e621 post's number, never the Inkbunny key
    expect(add).toHaveBeenCalledWith(4512345, KEY);
    // the twin is the same heart wherever it appears: the e621 post itself shows it too
    expect(favedOf(f.store.get(), makePost({ id: e6Id(4512345), stats: { score: { up: 1, down: 0, total: 1 }, fav_count: 10, is_favorited: false } }))).toBe(true);
  });

  it("un-favorites an e621 favorite the same way", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const f = createFavs(() => KEY, () => {}, { add: vi.fn(), remove });
    const post = bridged({ faved: true });
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(false);
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith(4512345, KEY));
  });

  it("signed out of e621: nothing changes, and it offers e621's sign-in (not Inkbunny's words)", () => {
    const errors: string[] = [];
    const needs = vi.fn();
    const add = vi.fn();
    const f = createFavs(() => null, (m) => errors.push(m), { add, remove: vi.fn() }, needs);
    const post = bridged();
    f.toggle(post);
    expect(needs).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
    expect(favedOf(f.store.get(), post)).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it("a failed e621 favorite rolls back and says so", async () => {
    const errors: string[] = [];
    const f = createFavs(() => KEY, (m) => errors.push(m), { add: vi.fn().mockRejectedValue(new Error("down")), remove: vi.fn() });
    const post = bridged();
    f.toggle(post);
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(favedOf(f.store.get(), post)).toBe(false);
  });

  it("an Inkbunny post with no twin keeps its own heart (keyed by its submission), which signed out asks for Inkbunny's sign-in", () => {
    const errors: string[] = [];
    const add = vi.fn();
    const f = createFavs(() => KEY, (m) => errors.push(m), { add, remove: vi.fn() });
    const post = alone();
    expect(heartOf(post).id).toBe(ibKey(submissionOf(post.id), 0));
    f.toggle(post);
    expect(errors).toEqual(["Sign in to Inkbunny to favorite"]);
    expect(add).not.toHaveBeenCalled();
    expect(favCountOf(f.store.get(), post)).toBe(5);
  });

  it("a flag read as another e621 account is not this one's (and its favorite isn't counted)", () => {
    const f = createFavs(() => KEY, () => {}, { add: vi.fn(), remove: vi.fn() });
    const other = bridged({ faved: true });
    other.ib!.e6Stats = { faved: true, favs: 10, reader: "someone_else" };
    // no session in this process: the reader now is nobody, which isn't someone_else
    expect(favedOf(f.store.get(), other)).toBe(false);
    expect(favCountOf(f.store.get(), other)).toBe(9);
    const mine = bridged({ faved: true });
    mine.ib!.e6Stats = { faved: true, favs: 10, reader: null };
    expect(favedOf(f.store.get(), mine)).toBe(true);
  });

  it("reset forgets the toggle", async () => {
    const f = createFavs(() => KEY, () => {}, { add: vi.fn().mockResolvedValue(undefined), remove: vi.fn() });
    const post = bridged();
    f.toggle(post);
    f.reset();
    expect(favedOf(f.store.get(), post)).toBe(false);
  });
});
