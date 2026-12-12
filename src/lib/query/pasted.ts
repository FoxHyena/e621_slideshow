/**
 * What a search box does with a pasted e621 link or a post number, instead of searching for it as a
 * tag (which finds nothing): a post's link or number opens that post, a pool's link plays the pool,
 * and a search's link runs its tags.
 */

export type Pasted = { kind: "post"; id: number } | { kind: "tags"; tags: string };

/** e621 and e926, and this app's own links (any host serving `/post/<n>`). */
const E621_HOST = /^(?:www\.)?(?:e621|e926)\.net$/i;

/** Post ids are positive; longer than 10 digits is not one (e621's own route allows no more). */
const postId = (s: string): number | null => (/^\d{1,10}$/.test(s) && Number(s) > 0 ? Number(s) : null);

/**
 * Bare numbers this many digits or longer are post ids. Shorter ones stay tags: e621 has year tags
 * (`2024`) and a few other number-only tags, and nobody types a 4-digit post id from memory.
 */
const BARE_DIGITS = 5;

function fromUrl(text: string): Pasted | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (E621_HOST.test(url.hostname)) {
    // `/posts/<n>`, and e621's old `/post/show/<n>`
    const post = path.match(/^\/(?:posts|post\/show)\/(\d+)$/);
    if (post) return postId(post[1]) ? { kind: "post", id: postId(post[1])! } : null;
    const pool = path.match(/^\/pools\/(\d+)$/);
    if (pool) return postId(pool[1]) ? { kind: "tags", tags: `pool:${Number(pool[1])}` } : null;
    if (path === "/posts" || path === "") {
      const tags = (url.searchParams.get("tags") ?? "").trim().split(/\s+/).filter(Boolean).join(" ");
      return tags ? { kind: "tags", tags } : null;
    }
    return null;
  }
  // this app's own post links, from any of its hosts (a share, a preview deployment, localhost)
  const own = path.match(/^\/post\/(\d+)$/);
  if (own && /^https?:\/\//i.test(text) && postId(own[1])) return { kind: "post", id: postId(own[1])! };
  return null;
}

/** What a search box's text means when it isn't tags, or null to search it as tags as usual. */
export function readPasted(input: string): Pasted | null {
  const text = input.trim();
  // `#123`, `id:123`, and e621's own way of naming one, `post #123`
  const marked = text.match(/^(?:#|id:|post\s+#?|post\s*#)(\d+)$/i);
  if (marked) return postId(marked[1]) ? { kind: "post", id: postId(marked[1])! } : null;
  // otherwise only a lone word: a link or number among other tags is part of a search
  if (!text || /\s/.test(text)) return null;
  if (/^\d+$/.test(text)) return text.length >= BARE_DIGITS && postId(text) ? { kind: "post", id: postId(text)! } : null;
  if (/[./]/.test(text)) return fromUrl(text);
  return null;
}
