/**
 * What an Inkbunny chunk starts as it loads, whichever entry brings it (`index.ts`, the whole core; `inbox.ts`, Following's
 * inbox alone): the account and the seeds, so a sign-in kept on this device reaches the lane before any call.
 */

// the account change and the pending heart (before the session below is made, so none of its changes is missed)
import { wireHearts } from "./heartWire";
if (typeof window !== "undefined") wireHearts();

// S2a: the sign-in (the sheet is in the core; the store and its sign-out here), made as the chunk loads so a sign-in
// kept on this device reaches the lane before any call
import { getIbSession } from "@/state/ib";
import { getIbFlags } from "@/state/ibFlags";
export { getIbSession };
void getIbSession();

// S3b: the member's Inkbunny favorites, found on e621, count in For You's profile. Not started here: `getIbSeeds()` makes
// the e621 profile (`getRec()`), whose first sync is a GET of the member's e621 favorites, so starting it as the chunk loads
// ran that sync for an Inkbunny-on user who never opened For You. It starts when For You first asks (`useIbSeedsWait`,
// `src/screens/ibSeedsWait.ts`, which For You waits on before its first ranking) or the Artists list, the other reader, both
// through the core (`index.ts`): not imported here, so the inbox's own entry doesn't carry e621's profile code (`rec`).
// But a sign-out forgets what the device kept of the seeds whether or not they were started (no profile, no network).
import { forgetKeptOnSignOut } from "@/state/ibSeedsKept";
if (typeof window !== "undefined") forgetKeptOnSignOut(getIbFlags().store);

// Snooze (UX "Snooze"): a post's ⋯ menu, which isn't in this chunk, asks whether you watch the post's artist
import { getIbWatches } from "@/state/ibWatches";
import { getSnoozes, registerIbWatching } from "@/state/snoozes";
registerIbWatching({ watching: (name) => getIbWatches().watching(name), ensure: () => getIbWatches().ensure(), subscribe: (l) => getIbWatches().store.subscribe(l) });
// Unwatching (or a watch Inkbunny no longer lists) ends the snooze: watching again shows their posts at once (owner, 2026-12-07)
{
  const watches = getIbWatches().store;
  let prev = watches.get();
  watches.subscribe(() => {
    const next = watches.get();
    const was = prev;
    prev = next;
    if (was.status !== "ready" || next.status !== "ready" || was.user !== next.user) return;
    const kept = new Set(next.watches.map((w) => w.name.toLowerCase()));
    for (const w of was.watches) if (!kept.has(w.name.toLowerCase())) getSnoozes().wake("ib", w.name);
  });
}
