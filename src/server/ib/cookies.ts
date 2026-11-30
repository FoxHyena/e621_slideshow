/**
 * A website session's cookies, held for one request only. The app keeps the jar sealed (src/seal.ts),
 * in a POST body, never a `Cookie` header the browser manages, and sends it back with each heart.
 */
export type Jar = Map<string, string>;

/** name=value, where the value may hold `=` and `,` (base64 padding, lists) but never `;`, space, quote, backslash or a control character. */
const PAIR =
  /^[A-Za-z0-9_.%!#$&'*+^`|~-]+=[A-Za-z0-9_.%!#$&'()*+,/:<=>?@[\]^`{|}~-]*$/;
/** Longest jar the app may send back; Inkbunny's are a few short pairs. */
export const JAR_MAX = 2048;

/** Parse a jar the app sent, or null if it isn't one (no header injection, no oversize). */
export function parseJar(s: string): Jar | null {
  if (!s || s.length > JAR_MAX) return null;
  const jar: Jar = new Map();
  for (const part of s.split("; ")) {
    if (!PAIR.test(part)) return null;
    const i = part.indexOf("=");
    jar.set(part.slice(0, i), part.slice(i + 1));
  }
  return jar;
}

export const serializeJar = (jar: Jar): string =>
  [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

/** Fold a response's `Set-Cookie` lines into the jar: set, or delete when the cookie is expired. */
export function absorb(jar: Jar, setCookies: string[], now = Date.now()): void {
  for (const line of setCookies) {
    const [pair, ...attrs] = line.split(";");
    const i = pair.indexOf("=");
    if (i <= 0) continue;
    const name = pair.slice(0, i).trim();
    const value = pair
      .slice(i + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1");
    const gone =
      value === "" ||
      value === "deleted" ||
      attrs.some((a) => {
        const [k, v = ""] = a.split("=").map((x) => x.trim());
        if (/^max-age$/i.test(k)) return Number(v) <= 0;
        if (/^expires$/i.test(k)) return Date.parse(v) <= now;
        return false;
      });
    if (gone) jar.delete(name);
    else if (PAIR.test(`${name}=${value}`)) jar.set(name, value);
  }
}
