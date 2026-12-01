import { beforeEach, describe, expect, it, vi } from "vitest";
import { e6Id, ibKey } from "@/lib/ib/ids";

/** Phase 6 final review: on Both, a held tag acts on its post's own site. */
const feedTag = vi.fn();
const ibResults = vi.fn();
const ibArtist = vi.fn();
const blacklist = vi.fn();
vi.mock("@/screens/actions", () => ({ onFeedTag: feedTag, blacklistLine: blacklist }));
vi.mock("../nav", () => ({ openIbResults: ibResults, openIbArtist: ibArtist }));

beforeEach(() => vi.clearAllMocks());

describe("onSiteTag", () => {
  it("an Inkbunny post's keyword searches Inkbunny, with spaces", async () => {
    const { onSiteTag } = await import("../tags");
    onSiteTag("red_fox", "search", "general", ibKey(5, 0));
    expect(ibResults).toHaveBeenCalledWith("red fox");
    expect(feedTag).not.toHaveBeenCalled();
  });

  it("an Inkbunny artist: Open is Inkbunny's page, Blacklist is ib:<name>", async () => {
    const { onSiteTag } = await import("../tags");
    onSiteTag("Fox_Painter", "open", "artist", ibKey(5, 0));
    expect(ibArtist).toHaveBeenCalledWith("Fox_Painter");
    onSiteTag("Fox_Painter", "blacklist", "artist", ibKey(5, 0));
    expect(blacklist).toHaveBeenCalledWith("ib:Fox_Painter", "Fox_Painter (Inkbunny)");
    expect(feedTag).not.toHaveBeenCalled();
  });

  it("an e621 post keeps e621's handler; so does a tag with no post", async () => {
    const { onSiteTag } = await import("../tags");
    onSiteTag("wolf", "search", "general", e6Id(7));
    onSiteTag("wolf", "blacklist", "general");
    expect(feedTag.mock.calls).toEqual([
      ["wolf", "search"],
      ["wolf", "blacklist"],
    ]);
    expect(ibResults).not.toHaveBeenCalled();
  });
});
