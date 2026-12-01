import { getFavs } from "@/state/favs";
import { getIbFlags } from "@/state/ibFlags";

/**
 * What `state/favs.ts` (first load) leaves to the chunk: an Inkbunny account change and a sign-in that a heart asked for. Only the
 * chunk changes the account, so it wires them as it loads (`boot.ts`, before the session is made), and the first load carries none of it.
 * (A function, not a side effect of the file: `heart.ts` takes `holdHeart` from here in tests that have no window.)
 */

/** The pending heart: what a "Sign in" toast was shown for, done once that sign-in gets a website session. It lapses after a minute (a sheet closed without signing in). */
const PENDING_MS = 60_000;
let pending: { retry: () => void; at: number } | null = null;

/** The heart a "Sign in" toast was shown for. */
export function holdHeart(retry: () => void): void {
  pending = { retry, at: Date.now() };
}

export function wireHearts(): void {
  const favs = getFavs();
  const flags = getIbFlags();
  // another Inkbunny account (or none): its favorites are not this one's (OR.2)
  let ibWho = flags.store.get().user;
  flags.store.subscribe(() => {
    const now = flags.store.get().user;
    if (now === ibWho) return;
    const was = ibWho;
    ibWho = now;
    // (a sign-in that began from a heart's toast keeps its pending heart: `onSignIn` below decides)
    if (now === null || was !== null) pending = null;
    favs.reset("ib");
  });
  // a sign-in that got a website session does the heart that asked for it, under its own toast; one that
  // ended in Reading only drops it (UX §2, §9)
  flags.onSignIn((hearts) => {
    const p = pending;
    pending = null;
    if (p && hearts === "ok" && Date.now() - p.at < PENDING_MS) p.retry();
  });
}
