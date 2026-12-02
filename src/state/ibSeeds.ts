/**
 * Your Inkbunny favorites as For You's seeds (S3b, UX §17, PLAN P10), in the Inkbunny chunk. While Inkbunny is on, a member is
 * signed in on it and e621 is signed in, the newest favorites are read and looked up on e621 by file hash (`readSeeds`), and
 * the e621 posts they match are given to `rec`, which counts them as favorites. Nothing here runs with Inkbunny off or signed
 * out, and `rec` then has none: For You is as it was.
 *
 * What was found is kept for a day on the device (IndexedDB, only with Remember: a sign-in held in memory keeps nothing) and
 * used at once the next visit, so For You's first ranking has it; a read happens when what was kept is older, or none was. A
 * failed or partial read changes nothing kept. Signing out of Inkbunny forgets what the device kept.
 */
import { bigStorage } from "@/lib/bigStorage";
import { readSeeds, type SeedRead } from "@/lib/ib/seeds";
import type { Seed } from "@/lib/recommend/profile";
import { getIbFlags } from "./ibFlags";
import { getIbSession } from "./ib";
import { getRec } from "./rec";
import type { Store } from "./store";

/** A store as this reads it. */
type Watch<T> = Pick<Store<T>, "get" | "subscribe">;

/** What was found is used for this long before it is read again. */
export const SEEDS_TTL_MS = 24 * 3600_000;
const cacheKey = (user: string) => `ib-seeds:${user}`;

interface Kept {
  v: 1;
  at: number;
  seeds: Seed[];
}

const RATINGS = new Set(["s", "q", "e"]);
/** What a device kept is trusted only in this shape. */
export function keptSeeds(x: unknown): Kept | null {
  const k = x as Kept | null | undefined;
  if (!k || k.v !== 1 || typeof k.at !== "number" || !Array.isArray(k.seeds)) return null;
  const ok =
    k.seeds.length <= 2000 &&
    k.seeds.every((s) => s && Number.isSafeInteger(s.id) && s.id > 0 && RATINGS.has(s.rating) && s.tags && typeof s.tags === "object" && Object.values(s.tags).every((t) => Array.isArray(t) && t.every((n) => typeof n === "string")));
  return ok ? k : null;
}

export interface IbSeedsApi {
  /** Resolves once what the device kept is in use (or there is nothing that will be). Never rejects; may wait for an account. */
  settled(): Promise<void>;
}

export interface IbSeedsDeps {
  flags: Watch<{ on: boolean; user: string | null }>;
  /** e621's side: the account whose profile it is, null when none */
  rec: { store: Watch<{ name: string | null }>; setSeeds(seeds: readonly Seed[]): void };
  session: Watch<{ user: string | null; userId: string | null; remember: boolean }>;
  read?: (who: { name: string; id?: string | null }, signal: AbortSignal) => Promise<SeedRead>;
  kept?: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown>; del(key: string): Promise<unknown> };
  now?: () => number;
}

export function createIbSeeds(deps: IbSeedsDeps): IbSeedsApi {
  const { flags, rec, session } = deps;
  const read = deps.read ?? ((who, signal) => readSeeds(who, { signal }));
  const kept = deps.kept ?? bigStorage;
  const now = deps.now ?? Date.now;
  let current: { key: string; user: string; abort: AbortController } | null = null;
  let who: string | null = flags.get().user?.toLowerCase() ?? null;
  // what `settled()` hands out: released once, and made new for a later target only after that
  let pending = true;
  let wait: Promise<void>;
  let resolve: () => void;
  const arm = () => {
    pending = true;
    wait = new Promise<void>((r) => (resolve = r));
  };
  const release = () => {
    pending = false;
    resolve();
  };
  arm();

  function evaluate() {
    const f = flags.get();
    const user = f.user?.toLowerCase() ?? null;
    // signing out of Inkbunny forgets what this device kept of it
    if (who && who !== user) void kept.del(cacheKey(who));
    who = user;
    const name = rec.store.get().name;
    const key = f.on && user && name ? `${name}\n${user}` : null;
    // Inkbunny off or signed out: nothing is coming. (Only e621's account missing: it may yet be.)
    if (!f.on || !user) release();
    if (key === (current?.key ?? null)) return;
    current?.abort.abort();
    // another Inkbunny account's seeds are not this one's, not even for a moment (an e621 account's change keeps them)
    const sameUser = current?.user === user;
    current = null;
    if (!key || !user) {
      rec.setSeeds([]);
      return;
    }
    if (!sameUser) rec.setSeeds([]);
    const ctl = new AbortController();
    current = { key, user, abort: ctl };
    // an earlier target's wait is over; this one is a new wait
    if (!pending) arm();
    const done = () => {
      if (current?.abort === ctl) release();
    };
    void (async () => {
      const s = session.get();
      const ck = cacheKey(user);
      try {
        const old = s.remember ? keptSeeds(await kept.get(ck)) : null;
        if (ctl.signal.aborted) return;
        // what was kept helps even when it is old: until the new read lands, it is the best there is
        if (old) rec.setSeeds(old.seeds);
        done();
        if (old && now() - old.at < SEEDS_TTL_MS && now() >= old.at) return;
        // a sign-in as the same member bumps Inkbunny's epoch and drops a call in flight (an abort not ours): once more
        let r: SeedRead;
        try {
          r = await read({ name: s.user ?? user, id: s.userId }, ctl.signal);
        } catch (e) {
          if (ctl.signal.aborted || !(e instanceof DOMException && e.name === "AbortError")) throw e;
          r = await read({ name: s.user ?? user, id: s.userId }, ctl.signal);
        }
        if (ctl.signal.aborted) return;
        // a read that fell short (e621 or Inkbunny failed part way) doesn't replace a whole one that was kept
        if (r.complete || !old) rec.setSeeds(r.seeds);
        if (r.complete && session.get().remember) await kept.set(ck, { v: 1, at: now(), seeds: r.seeds } satisfies Kept);
      } catch {
        // Inkbunny or e621 didn't answer: what the device kept stays in use, and the next visit asks again
      } finally {
        done();
      }
    })();
  }

  flags.subscribe(evaluate);
  rec.store.subscribe(evaluate);
  session.subscribe(evaluate);
  evaluate();
  return { settled: () => wait };
}

/**
 * Signing out of (or changing) the Inkbunny account forgets what the device kept of it, even when the seeds themselves were
 * never started this visit (they start with For You, not with the chunk): the one thing the chunk's boot does, and it touches
 * neither e621's profile nor the network. Returns what stops it (tests).
 */
export function forgetKeptOnSignOut(flags: Watch<{ user: string | null }>, kept: { del(key: string): Promise<unknown> } = bigStorage): () => void {
  let who = flags.get().user?.toLowerCase() ?? null;
  return flags.subscribe(() => {
    const user = flags.get().user?.toLowerCase() ?? null;
    if (who && who !== user) void kept.del(cacheKey(who));
    who = user;
  });
}

let instance: IbSeedsApi | null = null;
export function getIbSeeds(): IbSeedsApi {
  instance ??= createIbSeeds({ flags: getIbFlags().store, rec: getRec(), session: getIbSession().store });
  return instance;
}
/** Tests only. */
export function resetIbSeeds(): void {
  instance = null;
}
