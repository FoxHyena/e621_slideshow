/**
 * The favorites profile behind For You (ENGINEERING.md §2 `rec`): read once per sign-in, kept in sync
 * in the background, shared by For You, Tune and the interim home. Loaded from storage at once, then
 * refreshed incrementally on sign-in, page load and Rebuild.
 *
 * A borrowed sign-in (a share link's) never reads or stores the sharer's profile.
 */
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
import { seedKey, withSeeds } from "@/lib/recommend/seeds";
import { e6Id } from "@/lib/ib/ids";
import { countsOf, impliedBy, refreshImplied, refreshTagCache, syncProfile, tagsToLookUp, type RecApi, type TagCache } from "@/lib/recommend/sync";
import { computeWeights, coveredTags, NO_OVERRIDES, topTags, withoutCovered, type Implied, type Overrides } from "@/lib/recommend/weights";
import { storage } from "@/lib/storage";
import { toast } from "@/shell/toast";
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

/** Changes whenever ranking inputs do, so a ranked list knows it's stale. */
export function signatureOf(s: RecState): string {
  const fit = s.profile && s.fit?.favKey === favKey(s.profile) ? s.fit : null;
  const sig: unknown[] = [s.profile?.favIds.length ?? 0, s.profile?.favIds[0] ?? null, s.overrides, fit?.negAt ?? null];
  // implications between this profile's tags change what's covered and searched; with none, the signature reads as it did
  if (s.profile?.ib) sig.push(seedKey(s.profile.ib));
  const implied = impliedKey(s);
  if (implied) sig.push(implied);
  return JSON.stringify(sig);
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

export function createRec(warn: (msg: string) => void, now: () => number = Date.now): Rec {
  const store = createStore<RecState>({
    name: null,
    profile: null,
    cache: storage.loadTagCache(),
    fit: null,
    overrides: NO_OVERRIDES,
    syncing: false,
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
    merged = false;
    again = false;
    const { name, creds } = a;
    const api = recApi(a.userId, creds);
    const onProgress = (next: Step) => {
      if (!cancelled) store.set((s) => ({ ...s, step: stamp(s.step, next, now()) }));
    };
    void (async () => {
      patch({ syncing: true, error: null });
      onProgress({ phase: "favorites" });
      try {
        // The learned ranking needs each favorite's tags, which older profiles never kept:
        // read every favorite once to fill them in.
        // only with Remember: otherwise they live in memory and go with the tab (ENGINEERING.md)
        const keep = getSession().store.get().remember;
        const canLearn = await bigStorage.available();
        const storedFeats = canLearn ? (keep ? await bigStorage.get<FavFeatures>(featKey(name)) : own ? ownFeats : undefined) : undefined;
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
        patch({ profile: m });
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
        if (canLearn) {
          try {
            const feats = mergeFeatures(storedFeats, m, [...read, ...mine.map((x) => ({ ...x, id: e6Id(x.id) }))]);
            if (keep) await bigStorage.set(featKey(name), feats);
            else ownFeats = feats;
            const search = (q: string, page: number, limit: number) => searchPosts(q, page, limit, creds, undefined, "bg");
            const neg = await refreshNegatives(await bigStorage.get<Negatives>(NEG_KEY), search, now(), onProgress);
            await bigStorage.set(NEG_KEY, neg);
            onProgress({ phase: "learn", done: 0 });
            const l = await fitLearned(keep ? await bigStorage.get<Learned>(learnedKey(name)) : undefined, m, feats, neg, () => cancelled, onProgress);
            if (cancelled || !l) return;
            patch({ fit: l });
            if (keep) await bigStorage.set(learnedKey(name), l);
          } catch (e) {
            // Ranking falls back to tag match; the profile itself is fine.
            if (!cancelled) warn(`Couldn't learn your taste: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } catch (e) {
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
      const same = next.length === seeds.length && next.every((x, i) => x.id === seeds[i].id);
      if (same) return;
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
    const rec = createRec((m) => toast(m));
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
