/**
 * The favorites profile behind For You (ENGINEERING.md §2 `rec`): read once per sign-in, kept in sync
 * in the background, shared by For You, Tune and the interim home. Loaded from storage at once, then
 * refreshed incrementally on sign-in, page load and Rebuild.
 *
 * A borrowed sign-in (a share link's) never reads or stores the sharer's profile.
 */
import type { SlideQueue } from "@/lib/slideshow/queue";
import { bigStorage } from "@/lib/bigStorage";
import { getFavorites, getImplications, getTags, getUser, newestPostId, searchPosts, type Credentials } from "@/lib/e621/client";
import type { CurrentUser, Post } from "@/lib/e621/types";
import { stamp, type Step } from "@/lib/progress";
import {
  covers,
  favKey,
  fitLearned,
  mergeFeatures,
  refreshNegatives,
  withOverrides,
  type FavFeatures,
  type Learned,
  type Negatives,
} from "@/lib/recommend/model";
import type { Profile, Seed } from "@/lib/recommend/profile";
import { sameSeeds, seedKey, withSeeds } from "@/lib/recommend/seeds";
import { e6Id } from "@/lib/ib/ids";
import { countsOf, impliedBy, refreshImplied, refreshTagCache, syncProfile, tagsToLookUp, type RecApi, type TagCache } from "@/lib/recommend/sync";
import { computeWeights, coveredTags, exceptPinned, NO_OVERRIDES, pickedFor, reasonWeights, topTags, withoutCovered, type Implied, type Overrides, type Shares } from "@/lib/recommend/weights";
import { storage } from "@/lib/storage";
import { toast } from "@/shell/toast";
import { getFavs } from "./favs";
import { getSession } from "./session";
import { createStore, type Store } from "./store";

export interface RecState {
  /** whose profile this is; null when signed out or on a borrowed sign-in */
  name: string | null;
  profile: Profile | null;
  cache: TagCache;
  /** the last learned fit (model.ts); only used while it matches the profile */
  fit: Learned | null;
  overrides: Overrides;
  syncing: boolean;
  /** the running sync has checked the favorites: the profile holds them, though their tags and the fit may still be on the way */
  checked: boolean;
  /** what a running sync is doing, and how far along it is */
  step: Step | null;
  error: string | null;
  /** last session's learned fit has been looked for, so ranking inputs won't shift on their own */
  loaded: boolean;
}

export interface Rec {
  store: Store<RecState>;
  setAccount(creds: Credentials | null, user: CurrentUser | null): void;
  /** Re-read every favorite from scratch. */
  rebuild(): void;
  /** What the last fit was made from: each favorite's features and the sample (Pred mode makes its own from them). */
  learnedFrom(): Promise<{ favs?: FavFeatures; neg?: Negatives }>;
  /** Check for favorites given since the last sync (one or two requests, unless some were taken back). One running already counts. */
  resync(): void;
  /** Hearts given or taken back in the app since the last sync began: "added" when none were taken back. */
  behind(): "added" | "mixed" | null;
  togglePin(tag: string): void;
  toggleMute(tag: string): void;
  /** Tune's "Filter artists" */
  setNoArtists(on: boolean): void;
  /**
   * The e621 posts the account's Inkbunny favorites matched (S3b): they count as favorites in the profile, after the
   * real ones. `[]` takes them out again. The Inkbunny chunk calls this; with it never loaded nothing differs.
   */
  setSeeds(seeds: readonly Seed[]): void;
}

function recApi(userId: number, creds: Credentials): RecApi {
  return {
    // The favorites sync runs behind whatever is on screen.
    favoriteCount: async () => (await getUser(userId, creds, "bg")).favorite_count ?? 0,
    favorites: (page, limit) => getFavorites(userId, page, limit, creds, "bg"),
    tagCounts: (names) => getTags(names, creds, "bg"),
    implications: (names, page) => getImplications(names, page, creds, "bg"),
    newestPostId: () => newestPostId(creds, "bg"),
  };
}

const featKey = (name: string) => `favFeatures:${name}`;
const learnedKey = (name: string) => `learned:${name}`;
const NEG_KEY = "negatives";
/** How long For You waits for last session's fit before ranking without it. */
const FIT_WAIT_MS = 3000;
const NO_HEARTS = { changed: 0, removed: 0 };
const without = (list: string[], tag: string) => list.filter((t) => t !== tag);

/** Every profile tag's weight, covered ones included (Tune lists those apart). */
export function allWeightsOf(s: RecState): Map<string, number> {
  return s.profile ? computeWeights(s.profile, countsOf(s.cache), s.cache.site?.n ?? 0, s.overrides) : new Map();
}

/** What each tag implies on e621, as far as the cache knows. */
export function impliedOf(s: RecState): Implied {
  return impliedBy(s.cache);
}

/** Broader tags covered by a narrower one, each with that tag (weights.ts `coveredTags`). */
export function coveredOf(s: RecState, all: Map<string, number> = allWeightsOf(s)): Map<string, string> {
  return s.profile ? coveredTags(s.profile, all, impliedOf(s), s.overrides) : new Map();
}

/** Tag weights for ranking and the candidate search (weights.ts), without the covered tags. */
export function weightsOf(s: RecState): Map<string, number> {
  const all = allWeightsOf(s);
  return withoutCovered(all, coveredOf(s, all));
}

/** The learned weights with pins and mutes applied, when the fit matches this exact profile. */
export function learnedOf(s: RecState): Map<string, number> | null {
  const p = s.profile;
  return p && s.fit?.favKey === favKey(p) ? withOverrides(s.fit, s.overrides, (t) => p.tags[t]?.cat === "artist") : null;
}

/**
 * Whether the running sync may still change what a ranking is made from: the favorites aren't checked yet, new ones' tags aren't
 * looked up, or the fit for them isn't learned (a ranking then would fall back to plain tag match), or the one kept
 * is from before tags were weighed as now (model.ts TELLING). With nothing new it is over as soon as the favorites are checked.
 */
export function settling(s: RecState): boolean {
  return s.syncing && !(s.checked && learnedOf(s) !== null && !!s.fit?.telling && lookingUp(s) === 0);
}

/**
 * What a ranking was made from (For You keeps it with the list, and a saved list with its ids), in two
 * parts. What you did: the favorites (e621's and Inkbunny's), pins and mutes, and Tune's own settings
 * (`tune`); a change there offers **Update ranking**, saying which. And what only the model did: a fit
 * learned again against a new sample, implications looked up again. Those change the order a little and
 * are taken by the next ranking (a pull, ⋯ › Refresh, the 30 minutes running out) without a pill:
 * owner, 2026-12-07, "the update ranking will mysteriously appear... and I don't know why".
 */
export function inputsOf(s: RecState, tune: readonly unknown[] = []): string {
  const fit = s.profile && s.fit?.favKey === favKey(s.profile) ? s.fit : null;
  const ib = s.profile?.ib;
  // `withSeeds` puts Inkbunny's after e621's own: these are e621's, newest first
  const own = s.profile ? s.profile.favIds.slice(0, s.profile.favIds.length - (ib?.length ?? 0)) : [];
  const asked: Inputs = {
    v: 2,
    favs: own.length,
    first: own[0] ?? null,
    recent: own.slice(0, RECENT_KEPT),
    ib: ib?.length ?? 0,
    ibKey: seedKey(ib),
    overrides: s.overrides,
    tune: [...tune],
    looking: lookingUp(s) > 0,
    quiet: [fit?.negAt ?? null, impliedKey(s), !!fit?.telling],
  };
  return JSON.stringify(asked);
}

/** The newest e621 favorites kept with a ranking's inputs, to count the new ones by. */
const RECENT_KEPT = 100;

interface Inputs {
  v: 2;
  /** e621's own favorites, without Inkbunny's (`ib`) */
  favs: number;
  first: number | null;
  /** the newest of them, at most RECENT_KEPT (missing in inputs read from the older format) */
  recent?: number[];
  ib: number;
  ibKey: string;
  overrides: Overrides;
  tune: unknown[];
  /** some of the profile's tags weren't looked up yet (`lookingUp`): a ranking then can't weigh them */
  looking: boolean;
  quiet: unknown[];
}

/** Whether `s` is inputs as `inputsOf` makes them now (a saved ranking may hold the older one-string form). */
export function isInputs(s: string): boolean {
  return parseInputs(s) !== null;
}

function parseInputs(s: string): Inputs | null {
  try {
    const x = JSON.parse(s) as Partial<Inputs> | null;
    return x && typeof x === "object" && !Array.isArray(x) && x.v === 2 ? (x as Inputs) : null;
  } catch {
    return null;
  }
}

/**
 * The parts of the older one-string inputs (`[signature, breadth, rounds?]`, the signature `[favorites, first,
 * overrides, ...]`) that still say what you changed: the pins and mutes, and Tune's settings. Its favorites
 * counted Inkbunny's too, so they're taken as `now`'s; only a pin, a mute or Tune can then offer the pill.
 */
function parseLegacy(s: string, now: Inputs): Inputs | null {
  try {
    const outer = JSON.parse(s) as unknown[];
    const sig = JSON.parse(String(outer[0])) as unknown[];
    const overrides = sig[2] as Overrides;
    if (!Array.isArray(outer) || typeof outer[1] !== "number" || !overrides || !Array.isArray(overrides.pinned)) return null;
    return { ...now, overrides, tune: [outer[1], outer[2] ?? 1], quiet: [] };
  } catch {
    return null;
  }
}

/** Why a ranking is out of date, for the Update ranking pill. */
export type Stale =
  | { why: "favs"; n: number }
  | { why: "ib"; n: number }
  | { why: "pins" | "mutes" | "tune" | "learned" | "predOn" | "predOff" | "predCleared" };

/**
 * How the inputs a ranking was made from (`was`) differ from the profile's now (`now`), both
 * `inputsOf`: null when they don't, "quiet" when only the model's own part did (or `was` was saved
 * before the inputs had parts), else the first of what you changed.
 */
export function staleOf(was: string, now: string): Stale | "quiet" | null {
  if (was === now) return null;
  const b = parseInputs(now);
  const a = b && (parseInputs(was) ?? parseLegacy(was, b));
  if (!a || !b) return "quiet";
  if (a.favs !== b.favs || a.first !== b.first) {
    // how many of the newest are new (an unfavorite meanwhile doesn't take one off); without the older list, the change in count
    const seen = a.recent && new Set(a.recent);
    const n = seen && b.recent ? b.recent.filter((id) => !seen.has(id)).length : b.favs - a.favs;
    return { why: "favs", n };
  }
  if (a.ibKey !== b.ibKey) return { why: "ib", n: b.ib - a.ib };
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  if (!same(a.overrides.pinned, b.overrides.pinned)) return { why: "pins" };
  if (!same(a.overrides.muted, b.overrides.muted)) return { why: "mutes" };
  // Pred mode's part of `tune` (ForYou.tsx) is its name and what it had learned from: an id, new after Clear
  const [was1, now1] = [a.tune.includes("pred"), b.tune.includes("pred")];
  if (was1 !== now1) return { why: now1 ? "predOn" : "predOff" };
  if (now1 && !same(a.tune.slice(-1), b.tune.slice(-1))) return { why: "predCleared" };
  if (!same(a.overrides, b.overrides) || !same(a.tune, b.tune)) return { why: "tune" };
  // ranked while new favorites' tags were being looked up: those tags weighed nothing in it
  if (a.looking && !b.looking) return { why: "learned" };
  return "quiet";
}

/** Whether what differs is Tune's: pins, mutes or its settings, and not only the favorites. */
export function tunedSince(was: string, now: string): boolean {
  const [a, b] = [parseInputs(was), parseInputs(now)];
  return !!a && !!b && JSON.stringify([a.overrides.pinned, a.overrides.muted, a.overrides.noArtists, a.tune]) !== JSON.stringify([b.overrides.pinned, b.overrides.muted, b.overrides.noArtists, b.tune]);
}

/** The pill's few words for a `Stale` ("3 new favorites"). */
export function staleWords(s: Stale): string {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  switch (s.why) {
    case "favs":
      return s.n > 0 ? plural(s.n, "new favorite") : "Favorites changed";
    case "ib":
      return s.n > 0 ? plural(s.n, "new Inkbunny favorite") : "Inkbunny favorites changed";
    case "pins":
      return "Pins changed";
    case "mutes":
      return "Mutes changed";
    case "tune":
      return "Tune changed";
    case "learned":
      return "Taste updated";
    case "predOn":
      return "Pred mode on";
    case "predOff":
      return "Pred mode off";
    case "predCleared":
      return "Pred mode cleared";
  }
}

/**
 * The weights For You names a post's reasons by (its marked tags, Post info's "For you because"), and
 * the implications that keep a broader tag from being named beside its narrower one. The learned ones
 * when fit, by what each did beside the other posts found (weights.ts `reasonWeights`), else tag match's own.
 */
export interface Reasons {
  weights: Map<string, number>;
  implied: Implied;
  /** weights.ts `pickedFor`'s `held`: "named" for the learned ranking, where every tag counts in full */
  held: "weighted" | "named";
}

/** `shares`: the list's (queue.ts `shares`); without them, how common a tag is on e621 stands in. */
export function reasonsOf(s: RecState, shares?: Shares): Reasons {
  const implied = exceptPinned(impliedOf(s), s.overrides.pinned);
  const learned = learnedOf(s);
  if (!learned) return { weights: weightsOf(s), implied, held: "weighted" };
  const [counts, site] = [countsOf(s.cache), s.cache.site?.n ?? 0];
  const share = (t: string) => (shares ? (shares.get(t) ?? 0) : site ? Math.min(1, (counts[t] ?? 0) / site) : 0);
  return { weights: reasonWeights(learned, share, s.overrides.pinned), implied, held: "named" };
}

/** A post's `n` reasons by `reasonsOf`, strongest first. */
export function reasonTags(post: Pick<Post, "tags">, r: Reasons, n = 2): string[] {
  return pickedFor(post, r.weights, n, r.implied, r.held);
}

/**
 * The marker For You's list on show names its posts' reasons by (its cards' marked tags), so Post info's
 * "For you because" names the same ones; null when For You hasn't made one. For You sets it.
 */
let shownMarks: ((post: Post) => string[]) | null = null;
/** The list For You has on show: Pred mode's says why a post is there, and whose pick it is while the two rankings are compared. */
let shownList: SlideQueue | null = null;
/** …whose picks outlive it by a moment: the look that leaving For You ends is told of after the list has gone. Looks elsewhere are nobody's. */
let shownTeams: SlideQueue["teams"];
export function setShownList(q: SlideQueue | null): void {
  shownList = q;
  if (q) shownTeams = q.teams;
  else setTimeout(() => shownList ?? (shownTeams = undefined));
}
export const shownListOf = () => shownList;
export const shownTeamOf = (id: number) => shownTeams?.get(id);
export const setShownMarks = (m: ((post: Post) => string[]) | null) => void (shownMarks = m);
export const shownMarksOf = () => shownMarks;

const lookups = new WeakMap<RecState, number>();
/**
 * How many of the profile's tags that ranking weighs by their e621 count (sync.ts `tagsToLookUp`) have no count
 * yet: a sync merges new favorites (or Inkbunny's) into the profile before it looks their tags up. For You waits
 * for these before a first ranking, and a ranking made without them offers Update ranking once they're in.
 */
export function lookingUp(s: RecState): number {
  let n = lookups.get(s);
  if (n === undefined) {
    n = s.profile ? tagsToLookUp(s.profile).filter((t) => !s.cache.counts[t]).length : 0;
    lookups.set(s, n);
  }
  return n;
}

const impliedKeys = new WeakMap<RecState, string>();
/**
 * A short key for the implications between this profile's weighted tags, "" for none. Only those change
 * what's covered and searched: another account's tags, or a weekly lookup that finds the same, don't.
 */
function impliedKey(s: RecState): string {
  let key = impliedKeys.get(s);
  if (key === undefined) {
    const all = allWeightsOf(s);
    const implied = impliedOf(s);
    let h = 0;
    let n = 0;
    for (const tag of [...all.keys()].sort()) {
      const to = implied(tag).filter((b) => all.has(b));
      if (!to.length) continue;
      n++;
      for (const ch of `${tag}>${to.join(",")};`) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    }
    key = n ? `${n}:${(h >>> 0).toString(36)}` : "";
    impliedKeys.set(s, key);
  }
  return key;
}

export function createRec(
  warn: (msg: string) => void,
  now: () => number = Date.now,
  hearts: () => { changed: number; removed: number } = () => NO_HEARTS,
): Rec {
  const store = createStore<RecState>({
    name: null,
    profile: null,
    cache: storage.loadTagCache(),
    fit: null,
    overrides: NO_OVERRIDES,
    syncing: false,
    checked: false,
    step: null,
    error: null,
    loaded: true,
  });
  const patch = (p: Partial<RecState>) => store.set((s) => ({ ...s, ...p }));
  let account: { key: string; userId: number; name: string; creds: Credentials } | null = null;
  let cancel: (() => void) | null = null;
  // The Inkbunny favorites' e621 posts (S3b) and e621's own profile apart from them: only the latter is stored
  let seeds: readonly Seed[] = [];
  let base: Profile | null = null;
  // e621's profile as this visit's last sync made it: where a sync with nothing kept (no Remember) starts, instead of every favorite again
  let own: Profile | null = null;
  // and its favorites' features, for the same reason (nothing is stored without Remember)
  let ownFeats: FavFeatures | undefined;
  // a sync's place: seeds that arrive before `merged` are used by it, later ones need another sync after it
  let running = false;
  let merged = false;
  let again = false;
  /** the hearts landed by the time the last sync began: it reads them */
  let known = hearts();

  function sync(full: boolean) {
    cancel?.();
    cancel = null;
    const a = account;
    if (!a) return;
    let cancelled = false;
    cancel = () => {
      cancelled = true;
    };
    running = true;
    const before = known;
    known = hearts();
    merged = false;
    again = false;
    const { name, creds } = a;
    const api = recApi(a.userId, creds);
    const onProgress = (next: Step) => {
      if (!cancelled) store.set((s) => ({ ...s, step: stamp(s.step, next, now()) }));
    };
    void (async () => {
      patch({ syncing: true, checked: false, error: null });
      onProgress({ phase: "favorites" });
      try {
        // The learned ranking needs each favorite's tags, which older profiles never kept:
        // read every favorite once to fill them in.
        // only with Remember: otherwise they live in memory and go with the tab (ENGINEERING.md)
        const keep = getSession().store.get().remember;
        const canLearn = await bigStorage.available();
        // a read that failed is not "nothing stored": learning then waits for a visit that can read, so the real record isn't overwritten
        const read1 = canLearn && keep ? await bigStorage.getChecked<FavFeatures>(featKey(name)) : null;
        const readable = !read1 || read1.ok;
        const storedFeats = canLearn ? (read1 ? (read1.ok ? read1.value : undefined) : own ? ownFeats : undefined) : undefined;
        const loaded = full ? null : keep ? storage.loadProfile(name) : own;
        const start = loaded && canLearn && !covers(storedFeats, loaded) ? null : loaded;
        const read: Post[] = [];
        const p = await syncProfile(start, name, api, now(), onProgress, (posts) => read.push(...posts));
        if (cancelled) return;
        base = p;
        own = p;
        const mine = seeds;
        // e621's own profile is what is stored; the Inkbunny favorites join it only here, in memory
        const m = withSeeds(p, mine);
        merged = true;
        patch({ profile: m, checked: true });
        if (keep && !storage.saveProfile(p)) warn("Favorites profile is too big to save on this device; it will be rebuilt next visit");
        let c = await refreshTagCache(storage.loadTagCache(), tagsToLookUp(m), api, now(), onProgress);
        if (cancelled) return;
        try {
          // the strongest tags' implications, for covered tags (weights.ts); without them nothing is covered
          const strongest = topTags(computeWeights(m, countsOf(c), c.site?.n ?? 0, store.get().overrides), Infinity);
          c = await refreshImplied(c, strongest, api, now());
        } catch {
          // e621 refused or is down: the tags count as before, and the next sync asks again
        }
        if (cancelled) return;
        patch({ cache: c });
        storage.saveTagCache(c);
        if (canLearn && readable) {
          try {
            const feats = mergeFeatures(storedFeats, m, [...read, ...mine.map((x) => ({ ...x, id: e6Id(x.id) }))]);
            if (keep) await bigStorage.set(featKey(name), feats);
            else ownFeats = feats;
            const search = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds, undefined, "bg");
            const kept = await bigStorage.getChecked<Negatives>(NEG_KEY);
            if (!kept.ok) return;
            const neg = await refreshNegatives(kept.value, search, now(), onProgress);
            await bigStorage.set(NEG_KEY, neg);
            onProgress({ phase: "learn", done: 0 });
            const prior = keep ? await bigStorage.getChecked<Learned>(learnedKey(name)) : null;
            const l = await fitLearned(prior?.ok ? prior.value : undefined, m, feats, neg, () => cancelled, onProgress);
            if (cancelled || !l) return;
            patch({ fit: l });
            if (keep && (!prior || prior.ok)) await bigStorage.set(learnedKey(name), l);
          } catch (e) {
            // Ranking falls back to tag match; the profile itself is fine.
            if (!cancelled) warn(`Couldn't learn your taste: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } catch (e) {
        // the favorites weren't read: hearts given since the last time they were still count as unread
        if (!cancelled && !merged) known = before;
        if (!cancelled) patch({ error: e instanceof Error ? e.message : String(e) });
      } finally {
        if (!cancelled) {
          running = false;
          patch({ syncing: false, step: null });
          // seeds that came after this sync took its profile
          if (again) sync(false);
        }
      }
    })();
  }

  function setOverrides(o: Overrides) {
    const name = store.get().name;
    if (!name) return;
    patch({ overrides: o });
    storage.saveOverrides(name, o);
  }

  return {
    store,
    setAccount(creds, user) {
      const name = user?.id != null ? user.name : null;
      const key = name && creds && user ? `${user.id}\n${name}\n${creds.username}\n${creds.apiKey}` : null;
      if (key === (account?.key ?? null)) return;
      cancel?.();
      cancel = null;
      if (!key || !name || !creds || user?.id == null) {
        account = null;
        base = null;
        own = null;
        ownFeats = undefined;
        running = false;
        patch({ name: null, profile: null, fit: null, overrides: NO_OVERRIDES, syncing: false, step: null, error: null, loaded: true });
        return;
      }
      account = { key, userId: user.id, name, creds };
      own = null;
      ownFeats = undefined;
      base = storage.loadProfile(name);
      patch({ name, profile: base && withSeeds(base, seeds), fit: null, overrides: storage.loadOverrides(name), error: null, loaded: false });
      // Last session's fit, so ranking uses it before this session's sync is done.
      const mine = account;
      const got = bigStorage.get<Learned>(learnedKey(name)).catch(() => undefined);
      void got.then((l) => {
        if (account === mine && l && !store.get().fit) patch({ fit: l });
      });
      // An IndexedDB that never answers (blocked by another tab) mustn't hold For You up.
      const late = new Promise<void>((resolve) => setTimeout(resolve, FIT_WAIT_MS));
      void Promise.race([got, late]).then(() => {
        if (account === mine && !store.get().loaded) patch({ loaded: true });
      });
      sync(false);
    },
    rebuild: () => sync(true),
    async learnedFrom() {
      const a = account;
      if (!a) return {};
      const [favs, neg] = await Promise.all([ownFeats ?? bigStorage.get<FavFeatures>(featKey(a.name)), bigStorage.get<Negatives>(NEG_KEY)]);
      return account === a ? { favs, neg } : {};
    },
    resync() {
      if (!running) sync(false);
      // one under way may have read the favorites already: another follows it, if hearts landed since it began
      else if (hearts().changed !== known.changed) again = true;
    },
    behind() {
      const h = hearts();
      return h.changed === known.changed ? null : h.removed === known.removed ? "added" : "mixed";
    },
    togglePin(tag) {
      const o = store.get().overrides;
      setOverrides({
        ...o,
        pinned: o.pinned.includes(tag) ? without(o.pinned, tag) : [...o.pinned, tag],
        muted: without(o.muted, tag),
      });
    },
    toggleMute(tag) {
      const o = store.get().overrides;
      setOverrides({
        ...o,
        pinned: without(o.pinned, tag),
        muted: o.muted.includes(tag) ? without(o.muted, tag) : [...o.muted, tag],
      });
    },
    setSeeds(next) {
      if (sameSeeds(next, seeds)) return;
      seeds = next;
      if (!account) return;
      if (base) patch({ profile: withSeeds(base, seeds) });
      // the ranking's inputs change: tags to look up, the fit. A sync running takes them if it hasn't merged yet.
      if (!running) sync(false);
      else if (merged) again = true;
    },
    setNoArtists(on) {
      const o = store.get().overrides;
      if (!!o.noArtists === on) return;
      setOverrides({ ...o, noArtists: on || undefined });
    },
  };
}

let instance: Rec | null = null;
/** The app's one profile, following the session's sign-in (never a borrowed one). */
export function getRec(): Rec {
  if (!instance) {
    const rec = createRec((m) => toast(m), undefined, () => getFavs().store.get());
    const session = getSession();
    const follow = () => {
      const s = session.store.get();
      rec.setAccount(s.link ? null : s.creds, s.link ? null : s.user);
    };
    session.store.subscribe(follow);
    follow();
    instance = rec;
  }
  return instance;
}
