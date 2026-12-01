import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import { e6Id, ibKey, submissionOf } from "@/lib/ib/ids";

/** When a heart's celebration plays: only where the heart lands, which for an Inkbunny post (matched or not) is its own, signed in to Inkbunny and not Reading only. */
const session = vi.hoisted(() => ({ creds: null as { username: string; apiKey: string } | null }));
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: session.creds }) } }) }));
const { heartLands, heartOf, heartPops } = await import("../favs");

const e621Post = makePost({ id: e6Id(77) });
const twin = makePost({
  id: ibKey(5, 0),
  ib: { sub: 5, page: 0, pageCount: 1, title: "t", full: { width: 1, height: 1, url: null }, created: "", updated: null, icon: null, e6Id: e6Id(4512345), e6Stats: { faved: false, favs: 3, reader: null } },
});
const alone = makePost({ id: ibKey(6, 0) });

beforeEach(() => {
  session.creds = null;
});

describe("the heart's celebration gates", () => {
  it("a matched post's heart is Inkbunny's: e621's sign-in doesn't make it land, and its goo is its submission's", () => {
    session.creds = { username: "fox", apiKey: "k" };
    expect(heartLands(twin)).toBe(false);
    expect(heartPops(twin)).toBe(false);
    expect(heartOf(twin).id).toBe(ibKey(submissionOf(twin.id), 0));
  });

  it("an Inkbunny post with no twin never lands or pops", () => {
    session.creds = { username: "fox", apiKey: "k" };
    expect(heartLands(alone)).toBe(false);
    expect(heartPops(alone)).toBe(false);
  });

  it("an e621 post pops signed out (it is undone if the sign-in is missing, as it always was) and lands signed in", () => {
    expect(heartPops(e621Post)).toBe(true);
    expect(heartLands(e621Post)).toBe(false);
    session.creds = { username: "fox", apiKey: "k" };
    expect(heartLands(e621Post)).toBe(true);
  });
});
