import { describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, ibKey, submissionOf } from "@/lib/ib/ids";
import { createFavs, favCountOf, favedOf, heartOf, heartPops, opensInstead, type IbHeartDeps } from "../favs";

/**
 * The heart on an Inkbunny post that is also on e621 (UX §9; owner, 2026-11-30: "in Inkbunny mode it should
 * be just Inkbunny and there should only be one heart"): Inkbunny's heart, with Inkbunny's state and count;
 * e621 is never asked. A mixed feed's heart favoriting both is S4's. Fakes only.
 */

const KEY = { username: "fox", apiKey: "k123" };

/** An Inkbunny post whose file is e621 post 4512345 (10 favorites there, faved by this user); 99 on Inkbunny. */
const bridged = (faved = false) =>
  makePost({
    id: ibKey(3812345, 2),
    stats: { score: { up: 0, down: 0, total: 0 }, fav_count: 99, is_favorited: faved },
    ib: { sub: 3812345, page: 2, pageCount: 3, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null, e6Id: e6Id(4512345), e6Stats: { faved: true, favs: 10 } },
  });

const make = (user: string | null = "me") => {
  const sent: [number, boolean][] = [];
  const log: string[] = [];
  const ib: IbHeartDeps = {
    state: () => ({ user, hearts: "ok" }),
    send: async (sub, add) => {
      sent.push([sub, add]);
      return "ok";
    },
    signIn: () => void log.push("sign-in"),
    open: (sub) => void log.push(`open ${sub}`),
  };
  const e6 = { add: vi.fn().mockResolvedValue(undefined), remove: vi.fn().mockResolvedValue(undefined) };
  return { f: createFavs(() => KEY, (m) => log.push(`error ${m}`), e6, ib), sent, log, e6 };
};

describe("one heart on an Inkbunny post also on e621: Inkbunny's", () => {
  it("reads Inkbunny's state and count, keyed by the submission, not e621's", () => {
    const { f } = make();
    expect(heartOf(bridged()).id).toBe(ibKey(submissionOf(bridged().id), 0));
    expect(favedOf(f.store.get(), bridged())).toBe(false);
    expect(favCountOf(f.store.get(), bridged())).toBe(99);
    expect(favedOf(f.store.get(), bridged(true))).toBe(true);
  });

  it("a tap favorites on Inkbunny only; e621 is never asked, and its post isn't lit", async () => {
    const { f, sent, e6 } = make();
    const post = bridged();
    f.toggle(post);
    expect(favedOf(f.store.get(), post)).toBe(true);
    expect(favCountOf(f.store.get(), post)).toBe(100);
    await vi.waitFor(() => expect(sent).toEqual([[3812345, true]]));
    expect(e6.add).not.toHaveBeenCalled();
    expect(favedOf(f.store.get(), makePost({ id: e6Id(4512345) }))).toBe(false);
  });

  it("signed out of Inkbunny it offers Inkbunny's sign-in, whatever e621 says", () => {
    const { f, log, sent, e6 } = make(null);
    f.toggle(bridged());
    expect(log).toEqual(["sign-in"]);
    expect(sent).toEqual([]);
    expect(e6.add).not.toHaveBeenCalled();
  });

  it("its celebration and Reading only follow Inkbunny's account, not e621's sign-in", () => {
    // no Inkbunny account in this process: the heart doesn't land, so it doesn't pop, and isn't Reading only
    expect(heartPops(bridged())).toBe(false);
    expect(opensInstead(bridged())).toBe(false);
  });
});
