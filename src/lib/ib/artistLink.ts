import { getAlias, getTags } from "@/lib/e621/client";
import { bridgeArtist, validE6TagName, type ArtistBridge, type ArtistCandidate, type ArtistSearch } from "./artistBridge";

/**
 * What the screens show of an Inkbunny artist's e621 side (UX §17, PLAN P11): "Also on e621 as x" for an
 * artist e621 itself links, or for a name the user said yes to, and a question ("Same artist as x on
 * e621?") for a guess by name, which is never believed unasked. The answers are the user's: kept on this
 * device, with no expiry, so a yes isn't asked again and a no isn't either. The lookup itself is
 * `bridgeArtist` (one request, cached a week).
 */

export type ArtistLink =
  /** an e621 artist, by name: e621 links it, or you said so */
  | { kind: "match"; name: string }
  /** ask first: the same name on e621, or the e621 artists that link this Inkbunny name */
  | { kind: "ask"; names: string[] }
  /** nothing to show: no such artist on e621, a no, or e621 couldn't be asked */
  | { kind: "none" };

const KEY = "e6ss:v1:ib-artist-links";
/** Answers kept at most, oldest out (each is a few dozen bytes). */
export const LINKS_MAX = 300;
/** Candidates offered at once. */
const OFFERED = 3;

type Answers = Record<string, string | null>;

const lower = (s: string) => s.toLowerCase();

function read(): Answers {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    // only well-shaped answers: an e621 tag name, or null for a no
    return Object.fromEntries(Object.entries(v).filter(([, a]) => a === null || validE6TagName(a)));
  } catch {
    return {};
  }
}

function write(a: Answers) {
  try {
    const keys = Object.keys(a);
    for (const k of keys.slice(0, Math.max(0, keys.length - LINKS_MAX))) delete a[k];
    localStorage.setItem(KEY, JSON.stringify(a));
    memory = {};
  } catch {
    // storage full or off: the answer holds for this visit only
    memory = { ...a };
  }
}

/** What couldn't be written (storage off): held for the visit. */
let memory: Answers = {};
const answers = (): Answers => ({ ...read(), ...memory });

/** "Yes, this is that e621 artist". */
export function confirmArtist(ibName: string, e6Name: string): void {
  if (!validE6TagName(e6Name)) return;
  const a = answers();
  delete a[lower(ibName)];
  write({ ...a, [lower(ibName)]: e6Name });
}

/** "No": not asked again for this name. */
export function declineArtist(ibName: string): void {
  const a = answers();
  delete a[lower(ibName)];
  write({ ...a, [lower(ibName)]: null });
}

/** The Inkbunny artist you said is this e621 one (the newest yes), or null. */
export function saidIbNameOf(e6Name: string): string | null {
  return Object.entries(answers()).findLast(([, e6]) => e6 !== null && lower(e6) === lower(e6Name))?.[0] ?? null;
}

/** You said this Inkbunny artist is not this e621 one: a No, or a Yes to another. */
export function saidOtherwise(ibName: string, e6Name: string): boolean {
  const a = answers();
  const said = Object.hasOwn(a, lower(ibName)) ? a[lower(ibName)] : undefined;
  return said !== undefined && (said === null || lower(said) !== lower(e6Name));
}

/** Tests: a clean device. */
export function resetArtistLinks(): void {
  memory = {};
  asked.clear();
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * e621's artist tag for this name, if it is one with posts, asked once a visit; null otherwise. A name e621
 * has aliased away keeps its own tag at 0 posts (`cobaltsnow` → `cobalt_snow`): then it is the tag the alias
 * points to. A name e621 doesn't know isn't worth asking about.
 */
const asked = new Map<string, Promise<string | null>>();
function artistTagName(name: string, lane: "user" | "bg", signal?: AbortSignal): Promise<string | null> {
  const k = lower(name);
  let p = asked.get(k);
  if (!p) {
    p = (async () => {
      const tag = (await getTags([k], null, lane, true)).find((t) => lower(t.name) === k);
      if (!tag) return null;
      if (tag.post_count > 0) return tag.category === 1 ? tag.name : null;
      const to = await getAlias(k, null, lane);
      if (!to || !validE6TagName(to)) return null;
      const real = (await getTags([to], null, lane, true)).find((t) => t.name === to);
      return real && real.category === 1 && real.post_count > 0 ? real.name : null;
    })();
    p.catch(() => asked.delete(k));
    asked.set(k, p);
  }
  return signal ? raceAbort(p, signal) : p;
}

const raceAbort = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException("The request was cancelled", "AbortError"));
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });

/**
 * What to show for this Inkbunny artist. An abort throws; e621 not answering is `none`, or with `strict` an error (the site switch says
 * "couldn't look", never "not there", when nobody answered).
 */
export async function artistLinkFor(ibName: string, search?: ArtistSearch, { strict = false, ...opts }: { signal?: AbortSignal; strict?: boolean } = {}): Promise<ArtistLink> {
  const all = answers();
  const key = lower(ibName);
  // an own entry only: a name like `constructor` is a legal Inkbunny name and an inherited key
  if (Object.hasOwn(all, key)) {
    const said = all[key];
    return typeof said === "string" ? { kind: "match", name: said } : { kind: "none" };
  }
  let found: ArtistBridge;
  try {
    found = await bridgeArtist(ibName, search, { ...opts, again: strict });
  } catch (e) {
    if (strict || opts.signal?.aborted) throw e;
    return { kind: "none" };
  }
  if (found.kind === "match") return { kind: "match", name: found.name };
  if (strict && found.kind === "unavailable") throw new Error("e621 didn't answer");
  if (found.kind !== "guess") return { kind: "none" };
  // e621 artists that link this name, none named like it: choose among them
  const offered = (found.candidates ?? []).slice(0, OFFERED).map((c: ArtistCandidate) => c.name).filter(validE6TagName);
  if (offered.length) return { kind: "ask", names: offered };
  // the same name as a tag: only worth asking if e621 has it as an artist with posts
  if (!validE6TagName(found.name)) return { kind: "none" };
  try {
    const real = await artistTagName(found.name, strict ? "user" : "bg", opts.signal);
    return real ? { kind: "ask", names: [real] } : { kind: "none" };
  } catch (e) {
    if (strict || opts.signal?.aborted) throw e;
    return { kind: "none" };
  }
}
