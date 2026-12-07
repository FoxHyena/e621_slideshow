/**
 * Where the device keeps an Inkbunny member's seeds (`ibSeeds.ts`), and the forgetting of them at sign-out: apart from the seeds
 * themselves, so an Inkbunny chunk's boot (`src/lib/ib/boot.ts`) can forget them without bringing e621's profile (`rec`) into the
 * cold load of a signed-in Inkbunny user.
 */
import { bigStorage } from "@/lib/bigStorage";
import type { Store } from "./store";

/** The bigStorage key of what was kept for `user` (lowercased). */
export const cacheKey = (user: string) => `ib-seeds:${user}`;

/**
 * Signing out of (or changing) the Inkbunny account forgets what the device kept of it, even when the seeds themselves were
 * never started this visit (they start with For You, not with the chunk): the one thing the chunk's boot does, and it touches
 * neither e621's profile nor the network. Returns what stops it (tests).
 */
export function forgetKeptOnSignOut(flags: Pick<Store<{ user: string | null }>, "get" | "subscribe">, kept: { del(key: string): Promise<unknown> } = bigStorage): () => void {
  let who = flags.get().user?.toLowerCase() ?? null;
  return flags.subscribe(() => {
    const user = flags.get().user?.toLowerCase() ?? null;
    if (who && who !== user) void kept.del(cacheKey(who));
    who = user;
  });
}
