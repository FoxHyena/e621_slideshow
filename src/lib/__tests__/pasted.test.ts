import { describe, expect, it } from "vitest";
import { readPasted } from "../query/pasted";

const post = (id: number) => ({ kind: "post", id });
const tags = (t: string) => ({ kind: "tags", tags: t });

describe("readPasted", () => {
  it("opens a post from its e621 or e926 link", () => {
    expect(readPasted("https://e621.net/posts/5983958?q=southnorth")).toEqual(post(5983958));
    expect(readPasted("  https://e926.net/posts/12345  ")).toEqual(post(12345));
    expect(readPasted("http://www.e621.net/posts/12345/")).toEqual(post(12345));
    expect(readPasted("e621.net/posts/12345#comments")).toEqual(post(12345));
    expect(readPasted("HTTPS://E621.NET/posts/12345")).toEqual(post(12345));
    expect(readPasted("https://e621.net/post/show/12345")).toEqual(post(12345));
  });

  it("opens a post from this app's own link", () => {
    expect(readPasted("https://e621.cumdump.dog/post/5983958")).toEqual(post(5983958));
    expect(readPasted("http://localhost:3000/post/42")).toEqual(post(42));
  });

  it("opens a post from #n, id:n, post #n, and a long bare number", () => {
    expect(readPasted("#42")).toEqual(post(42));
    expect(readPasted("id:42")).toEqual(post(42));
    expect(readPasted("ID:42")).toEqual(post(42));
    expect(readPasted("post #42")).toEqual(post(42));
    expect(readPasted("post 42")).toEqual(post(42));
    expect(readPasted("post#42")).toEqual(post(42));
    expect(readPasted("5983958")).toEqual(post(5983958));
    expect(readPasted("12345")).toEqual(post(12345));
  });

  it("plays a pool, or runs a search, from its link", () => {
    expect(readPasted("https://e621.net/pools/1234")).toEqual(tags("pool:1234"));
    expect(readPasted("https://e621.net/posts?tags=wolf+solo&page=2")).toEqual(tags("wolf solo"));
    expect(readPasted("https://e621.net/posts?tags=%20fox%20%20rating:s")).toEqual(tags("fox rating:s"));
  });

  it("leaves tags, short numbers, and other links as a search", () => {
    for (const s of [
      "",
      "wolf",
      "2024",
      "1234",
      "wolf 5983958",
      "post42",
      "id:>5000",
      "id:0",
      "#0",
      "12345678901",
      "m.u.g.e.n",
      "3/4_view",
      "https://e621.net/",
      "https://e621.net/posts",
      "https://e621.net/users/1",
      "https://e621.net/posts/abc",
      "https://example.com/posts/123",
      "e621.cumdump.dog/post/42",
      "ftp://e621.net/posts/1",
    ])
      expect(readPasted(s), s).toBeNull();
  });
});
