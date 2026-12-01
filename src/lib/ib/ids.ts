/**
 * Post ids for both sites (docs/inkbunny/PLAN.md P6, ENGINEERING §2). First load, so it stays tiny.
 *
 * An e621 post keeps its own (positive) number. An Inkbunny page is `−(submission × 10,000 + page)`,
 * `page` being the page's 0-based place when sorted by Inkbunny's `submission_file_order`. The sign is the only thing telling the sites
 * apart, so to the compiler an id is opaque: arithmetic, `> 0`, `Math.abs` or a compare with a number
 * on a `PostId` doesn't compile. Only `e6Number` (e621 calls), `submissionOf` and `pageOf` read the
 * number; `e6Id` and `ibKey` make one. At run time it is still the plain number, so Maps, Sets, `===`,
 * JSON and the URL forms work as before.
 */
declare const E6: unique symbol;
declare const IB: unique symbol;
export type E6Id = { readonly [E6]: true };
export type IbKey = { readonly [IB]: true };
export type PostId = E6Id | IbKey;
export type Site = "e6" | "ib";

/** Pages per submission in a key (the most seen is 51). */
const PAGES = 10_000;
const raw = (id: PostId) => id as unknown as number;
const whole = (n: number, min: number) => Number.isSafeInteger(n) && n >= min;

/** An e621 post's id. Throws on anything but a positive whole number. */
export function e6Id(n: number): E6Id {
  if (!whole(n, 1)) throw new RangeError(`not an e621 post id: ${n}`);
  return n as unknown as E6Id;
}

/** An Inkbunny page's id: submission ≥ 1, page 0 … 9,999. */
export function ibKey(sub: number, page = 0): IbKey {
  if (!whole(sub, 1) || !whole(page, 0) || page >= PAGES || !Number.isSafeInteger(sub * PAGES + page))
    throw new RangeError(`not an Inkbunny page: ${sub}.${page}`);
  return -(sub * PAGES + page) as unknown as IbKey;
}

/** Which site an id (or a post) is from. */
export function siteOf(x: PostId | { id: PostId }): Site {
  const n = typeof (x as unknown) === "number" ? raw(x as PostId) : raw((x as { id: PostId }).id);
  return n < 0 ? "ib" : "e6";
}

export const isIb = (id: PostId): id is IbKey => raw(id) < 0;

/** The number an e621 call needs. Throws on an Inkbunny id: an e621 call never gets one. */
export function e6Number(id: PostId): number {
  const n = raw(id);
  if (n < 0) throw new TypeError("an Inkbunny id in an e621 call");
  if (!whole(n, 1)) throw new TypeError(`not an e621 post id: ${n}`);
  return n;
}

/** An Inkbunny id's submission number. Throws on an e621 id. */
export function submissionOf(id: PostId): number {
  const n = raw(id);
  if (n >= 0) throw new TypeError("an e621 id where an Inkbunny one belongs");
  return Math.floor(-n / PAGES);
}

/** An Inkbunny id's 0-based page. Throws on an e621 id. */
export function pageOf(id: PostId): number {
  const n = raw(id);
  if (n >= 0) throw new TypeError("an e621 id where an Inkbunny one belongs");
  return -n % PAGES;
}

/**
 * The plain number behind an id, for the places that only keep it: a comic's page list and the reader's
 * `Read` (`idFrom` is the way back). Never sent to a site and never compared with `> 0`: `siteOf` says whose it is.
 */
export const idNumber = (id: PostId): number => raw(id);

/** A URL or storage form back into an id: e621's positive numbers, Inkbunny's negative keys. Null otherwise. */
export function idFrom(n: number): PostId | null {
  if (whole(n, 1)) return n as unknown as E6Id;
  if (whole(-n, PAGES)) return n as unknown as IbKey;
  return null;
}

/** Inkbunny's own page for a submission (the P6 "Links" rows: Open on Inkbunny). */
export const ibPageUrl = (sub: number) => `https://inkbunny.net/s/${sub}`;
/** Inkbunny's own page for an artist. Names are `[\w-]+`, so no escaping is needed beyond the check. */
export const ibArtistUrl = (name: string) => (/^[\w-]+$/.test(name) ? `https://inkbunny.net/${name}` : null);

/**
 * A positive number standing for any post, for what only needs a stable seed (the stages' motion and
 * shuffles): e621's own number, an Inkbunny key's size. Never a site's id: e621 calls take `e6Number`.
 */
export const idSeed = (id: PostId): number => Math.abs(raw(id));
