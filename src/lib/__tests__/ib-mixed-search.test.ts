import { describe, expect, it } from "vitest";
import type { Post } from "@/lib/e621/types";
import { bothSearchKey, timeKey, type BothSearchEnv } from "@/lib/ib/bothFeeds";
import { MergedQueue, type MergeChild } from "@/lib/ib/merge";
import type { PostId } from "@/lib/ib/ids";
import { mergeSuggestions, minusRules, mixedNote, turnKeys } from "@/lib/ib/mixed";
import { blacklistedBy } from "@/lib/query/blacklist";
import { e6ParamsOfBoth, e6Words, ibWords, normMixed, splitMixed } from "@/lib/query/mixed";
import { isBothResults, parseRoute } from "@/nav/routes";
import type { QueueCause, SlideQueue } from "@/lib/slideshow/queue";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

/** Search on Both (S6; owner-locked 2026-12-01): the words, the line, the order that takes turns, the one suggestion list. */

const kinds = (text: string) => splitMixed(text).map((t) => `${t.kind}:${t.raw}`);

describe("splitting a Both query into words", () => {
  it("plain words go to both sites; a minus hides on both", () => {
    expect(kinds("red_fox -comic otter")).toEqual(["plain:red_fox", "minus:-comic", "plain:otter"]);
    const t = splitMixed("red_fox -comic otter");
    expect(ibWords(t)).toBe("red_fox otter");
    expect(e6Words(t)).toBe("red_fox -comic otter");
  });

  it("words only e621 has narrow e621 only: score:, rating:, fav:, any metatag, ~, and wildcards", () => {
    expect(kinds("fox score:>200 rating:s fav:me ~wolf ~otter wolf*")).toEqual(["plain:fox", "e6:score:>200", "e6:rating:s", "e6:fav:me", "e6:~wolf", "e6:~otter", "e6:wolf*"]);
    const t = splitMixed("fox score:>200 -rating:e ~wolf");
    // a negated metatag is still e621's: Inkbunny never sees it, and it is not a keyword to hide by
    expect(kinds("fox -rating:e")).toEqual(["plain:fox", "e6:-rating:e"]);
    expect(ibWords(t)).toBe("fox");
    expect(e6Words(t)).toBe("fox score:>200 -rating:e ~wolf");
  });

  it("a typed order: is not used on Both, whichever way it is written", () => {
    expect(kinds("fox order:score -order:id")).toEqual(["plain:fox", "order:order:score", "order:-order:id"]);
    expect(e6Words(splitMixed("fox order:score"))).toBe("fox");
    expect(ibWords(splitMixed("fox order:score"))).toBe("fox");
  });

  it("lone signs and extra space are nothing; case is kept for display", () => {
    expect(kinds("  - ~   Red_Fox  ")).toEqual(["plain:Red_Fox"]);
    expect(kinds("")).toEqual([]);
    expect(normMixed("  red   fox ")).toBe("red fox");
  });

  it("a minus word is hidden by keyword on Inkbunny: a post carrying it is out, a post without it stays", () => {
    const rules = minusRules(splitMixed("fox -comic -red_fox"));
    const withKeyword = ibPost(7);
    withKeyword.tags = { ...withKeyword.tags, general: ["comic", "autumn"] };
    const other = ibPost(8);
    other.tags = { ...other.tags, general: ["autumn"] };
    const twoWords = ibPost(9);
    twoWords.tags = { ...twoWords.tags, general: ["red_fox"] };
    expect(blacklistedBy(rules, withKeyword)).not.toBeNull();
    expect(blacklistedBy(rules, twoWords)).not.toBeNull();
    expect(blacklistedBy(rules, other)).toBeNull();
    // each minus is its own rule: a post with only one of them is still hidden
    expect(rules).toHaveLength(2);
    expect(minusRules(splitMixed("fox score:>1"))).toHaveLength(0);
  });
});

describe("the line under the chips names the words typed (the designer's wording)", () => {
  it("one e621-only word", () => {
    expect(mixedNote(splitMixed("red_fox -comic score:>200"))).toBe("score:>200 narrows e621 only. Inkbunny has no score.");
  });
  it("two or more name them all (a long list is counted); a word that isn't a score says it isn't read", () => {
    expect(mixedNote(splitMixed("fox rating:s fav:me"))).toBe("rating:s and fav:me narrow e621 only. Inkbunny doesn't read them.");
    expect(mixedNote(splitMixed("fox ~a ~b ~c ~d ~e"))).toBe("~a, ~b, ~c, and 2 more narrow e621 only. Inkbunny doesn't read them.");
    expect(mixedNote(splitMixed("fox rating:s"))).toBe("rating:s narrows e621 only. Inkbunny doesn't read it.");
  });
  it("a typed order: is said not to be used", () => {
    expect(mixedNote(splitMixed("fox order:score"))).toBe("order:score isn't used on Both: the Order chip sorts both sites.");
  });
  it("plain and minus words alone have no line", () => {
    expect(mixedNote(splitMixed("red_fox otter -comic"))).toBeNull();
    expect(mixedNote([])).toBeNull();
  });
  it("with no plain word Inkbunny has nothing to search, and the line says so", () => {
    expect(mixedNote(splitMixed("score:>200"))).toBe("score:>200 narrows e621 only. Inkbunny has no score. Inkbunny needs a plain word to search.");
    expect(mixedNote(splitMixed("-comic"))).toBe("Inkbunny needs a plain word to search.");
  });
});

describe("a Both link for someone without Inkbunny gets e621's half", () => {
  it("the words e621 reads, Media, and Most favorited as favcount; no order: and no site", () => {
    expect(e6ParamsOfBoth("site=both&text=red_fox+-comic+score%3A%3E200+order%3Ascore&o=pop&m=ig")).toBe("tags=red_fox+-comic+score%3A%3E200&m=ig&order=favcount");
    expect(e6ParamsOfBoth("site=both&text=fox")).toBe("tags=fox");
  });
  it("routes: Both results in a build with Inkbunny, e621's tags in a build without", () => {
    const params = "site=both&text=fox+-comic&o=pop";
    expect(isBothResults(params)).toBe(true);
    expect(isBothResults("site=both")).toBe(false);
    expect(isBothResults("site=both&text=fox&tags=wolf")).toBe(false);
    expect(isBothResults("site=ib&text=fox")).toBe(false);
    expect(parseRoute("/search", `?${params}`, true).screen).toEqual({ kind: "results", params });
    expect(parseRoute("/search", `?${params}`, false).screen).toEqual({ kind: "results", params: "tags=fox+-comic&order=favcount" });
    expect(parseRoute("/search", "?site=both", true).screen).toEqual({ kind: "search" });
  });
});

/** A child whose posts come three at a time, in its own order (the merge tests' fake). */
class Fake implements SlideQueue {
  posts: Post[] = [];
  exhausted = false;
  loading = false;
  error: string | null = null;
  cause: QueueCause | null = null;
  stats = { hidden: 0, blacklisted: 0 };
  query = "fake";
  constructor(
    private all: Post[],
    private failAt: number | null = null,
  ) {}
  private pages = 0;
  async ensure(index: number) {
    if (this.exhausted || this.error) return;
    if (this.posts.length - 1 - index > 10) return;
    await Promise.resolve();
    if (this.failAt !== null && this.pages === this.failAt) {
      this.error = "down";
      this.cause = "unreachable";
      return;
    }
    this.pages++;
    this.posts.push(...this.all.slice(this.posts.length, this.posts.length + 3));
    if (this.posts.length >= this.all.length) this.exhausted = true;
  }
  remove(id: PostId) {
    this.posts = this.posts.filter((p) => p.id !== id);
  }
  patch() {}
  retry() {}
  setRules() {}
}

const day = (n: number) => `2026-11-${String(10 + n).padStart(2, "0")} 00:00:00.000000`;
const e6At = (id: number, d: number) => e6Post(id, hex(id), {}, { created_at: day(d) });
const ibAt = (sub: number, d: number) => {
  const p = ibPost(sub);
  p.ib = { ...p.ib!, created: day(d) };
  return p;
};
const label = (p: Post) => (p.ib ? `i${p.ib.sub}` : `e${p.id}`);
async function drain(q: MergedQueue) {
  for (let n = 0; n < 200 && !q.exhausted && q.error === null; n++) await q.ensure(q.posts.length);
}

describe("the order chip on Both", () => {
  // each site's own order is what it would give alone; the two orders disagree on purpose
  const e6 = () => new Fake([e6At(5, 2), e6At(4, 9), e6At(3, 1), e6At(2, 8)]);
  const ib = () => new Fake([ibAt(9, 7), ibAt(8, 3), ibAt(7, 6)]);

  it("Newest mixes by upload time across both sites", async () => {
    // newest order: each side's own list is already newest first
    const e = new Fake([e6At(4, 9), e6At(2, 8), e6At(5, 2), e6At(3, 1)]);
    const i = new Fake([ibAt(9, 7), ibAt(7, 6), ibAt(8, 3)]);
    const q = new MergedQueue("both:search", (): MergeChild[] => [
      { site: "e6", queue: e, key: (p) => timeKey(p.created_at) },
      { site: "ib", queue: i, key: (p) => timeKey(p.ib?.created) },
    ]);
    await drain(q);
    expect(q.posts.map(label)).toEqual(["e4", "e2", "i9", "i7", "i8", "e5", "e3"]);
  });

  it("Most favorited has the sites take turns, each in its own order, whatever the dates are", async () => {
    const turns = turnKeys();
    const q = new MergedQueue("both:search", (): MergeChild[] => [
      { site: "e6", queue: e6(), key: turns.e6 },
      { site: "ib", queue: ib(), key: turns.ib },
    ]);
    await drain(q);
    // e621 first, then Inkbunny, and so on; when Inkbunny has run out e621 goes on alone
    expect(q.posts.map(label)).toEqual(["e5", "i9", "e4", "i8", "e3", "i7", "e2"]);
  });

  it("the bigger site does not bury the smaller one: 30 against 3 still alternates at the top", async () => {
    const many = Array.from({ length: 30 }, (_, k) => e6At(5000 + k, 5));
    const few = [ibAt(1, 1), ibAt(2, 1), ibAt(3, 1)];
    const turns = turnKeys();
    const q = new MergedQueue("both:search", (): MergeChild[] => [
      { site: "e6", queue: new Fake(many), key: turns.e6 },
      { site: "ib", queue: new Fake(few), key: turns.ib },
    ]);
    await drain(q);
    expect(q.posts.slice(0, 6).map(label)).toEqual(["e5000", "i1", "e5001", "i2", "e5002", "i3"]);
    expect(q.posts).toHaveLength(33);
  });

  it("cross-posted art shows once in Most favorited too: an e621 copy that comes pages after its Inkbunny twin is dropped", async () => {
    const e6 = [...Array.from({ length: 8 }, (_, k) => e6At(6000 + k, 5)), e6Post(6100, hex(100), {}, { created_at: day(1) })];
    const turns = turnKeys();
    const q = new MergedQueue("both:search", (): MergeChild[] => [
      { site: "e6", queue: new Fake(e6), key: turns.e6 },
      { site: "ib", queue: new Fake([ibAt(1, 1), ibAt(2, 1)]), key: turns.ib },
    ]);
    await drain(q);
    expect(q.posts.map(label)).toContain("i1");
    expect(q.posts.map(label)).not.toContain("e6100");
    expect(q.posts).toHaveLength(9 + 2 - 1);
  });

  it("one site failing leaves the other's posts going, and the failure is that site's own", async () => {
    const turns = turnKeys();
    const q = new MergedQueue("both:search", (): MergeChild[] => [
      { site: "e6", queue: new Fake([e6At(5, 2), e6At(4, 3)]), key: turns.e6 },
      { site: "ib", queue: new Fake([ibAt(9, 7), ibAt(8, 6), ibAt(7, 5), ibAt(6, 4)], 0), key: turns.ib },
    ]);
    await drain(q);
    expect(q.posts.map(label)).toEqual(["e5", "e4"]);
    expect(q.failures.map((f) => f.site)).toEqual(["ib"]);
    expect(q.error).toBeNull();
  });
});

describe("one list of suggestions for both sites", () => {
  const tag = (name: string, post_count: number, category = 0, antecedent_name: string | null = null) => ({ id: post_count, name, post_count, category, antecedent_name });
  const kw = (keyword: string, count: number | null) => ({ keyword, count });

  it("a word both sites have is one row with both counts; one site's word shows its own count only", () => {
    const rows = mergeSuggestions([tag("red_fox", 182000), tag("red_fur", 96000), tag("red_feathers", 21000)], [kw("red fox", 9400), kw("red fur", 2100), kw("red fox girl", 310)], []);
    expect(rows).toEqual([
      { kind: "word", name: "red_fox", e6: { count: 182000, category: "general", was: null }, ib: { count: 9400 } },
      { kind: "word", name: "red_fur", e6: { count: 96000, category: "general", was: null }, ib: { count: 2100 } },
      { kind: "word", name: "red_feathers", e6: { count: 21000, category: "general", was: null }, ib: null },
      { kind: "word", name: "red_fox_girl", e6: null, ib: { count: 310 } },
    ]);
  });

  it("e621's tag colours stay: the category rides on the row; an alias keeps what it was", () => {
    const rows = mergeSuggestions([tag("fox", 5, 5, "vulpes")], [], []);
    expect(rows[0]).toMatchObject({ kind: "word", e6: { category: "species", was: "vulpes" } });
  });

  it("an artist row says which site: e621's from its tags, Inkbunny's from its names, one of each in turn", () => {
    const rows = mergeSuggestions([tag("red_fern", 40, 1), tag("red_moss", 30, 1), tag("red_fox", 9)], [kw("redmoss", 3)], [{ name: "redmoss", icon: "x" }, { name: "red_otter", icon: null }]);
    expect(rows.map((r) => (r.kind === "artist" ? `${r.site}:${r.name}` : r.name))).toEqual(["red_fox", "redmoss", "e6:red_fern", "ib:redmoss", "e6:red_moss", "ib:red_otter"]);
  });

  it("a site that failed or was not asked leaves the other's rows; both empty is no list", () => {
    expect(mergeSuggestions([], [kw("otter", 4)], []).map((r) => r.kind)).toEqual(["word"]);
    expect(mergeSuggestions([tag("otter", 4)], [], []).map((r) => r.kind)).toEqual(["word"]);
    expect(mergeSuggestions([], [], [])).toEqual([]);
  });

  it("the artists keep their places in the seven rows the list shows: the words give way", () => {
    const e6 = [...Array.from({ length: 10 }, (_, i) => tag(`w${i}`, 10 - i)), tag("a1", 3, 1), tag("a2", 2, 1)];
    const rows = mergeSuggestions(e6, [], [{ name: "ib1", icon: null }, { name: "ib2", icon: null }]);
    expect(rows).toHaveLength(7);
    expect(rows.filter((r) => r.kind === "artist")).toHaveLength(4);
  });

  it("no more than six words", () => {
    const e6 = Array.from({ length: 10 }, (_, i) => tag(`w${i}`, 10 - i));
    expect(mergeSuggestions(e6, [kw("w9", 1)], []).filter((r) => r.kind === "word")).toHaveLength(6);
  });
});

describe("Search on Both's feed is its own, named by everything that changes its posts", () => {
  const env = (over: Partial<BothSearchEnv> = {}): BothSearchEnv => ({
    text: "red_fox -comic",
    order: "new",
    ratings: { s: true, q: true, e: false },
    media: { image: true, gif: true, video: true },
    e6: { creds: { username: "tester", apiKey: "secret" }, user: { name: "tester" } },
    ib: { user: "Some_One" },
    ...over,
  });
  it("is dropped with the others when an account changes (it starts `both:`), and names no credential", () => {
    expect(bothSearchKey(env()).startsWith("both:")).toBe(true);
    expect(bothSearchKey(env())).not.toContain("secret");
  });
  it("another text, order, account, ratings or media is another feed; spacing and Inkbunny's case are not", () => {
    const base = bothSearchKey(env());
    expect(bothSearchKey(env({ text: "  red_fox   -comic " }))).toBe(base);
    expect(bothSearchKey(env({ ib: { user: "some_one" } }))).toBe(base);
    for (const o of [{ text: "red_fox" }, { order: "pop" as const }, { ib: { user: null } }, { ratings: { s: true, q: true, e: true } }, { media: { image: true, gif: false, video: true } }, { e6: { creds: null, user: null } }])
      expect(bothSearchKey(env(o)), JSON.stringify(o)).not.toBe(base);
  });
});
