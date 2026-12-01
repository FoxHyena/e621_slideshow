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
export { getIbSession };
void getIbSession();

// S3b: the member's Inkbunny favorites, found on e621, count in For You's profile; started as the chunk loads, so what the
// device kept reaches For You before its first ranking (a page only: the unit tests that load this file have no window)
import { getIbSeeds } from "@/state/ibSeeds";
export { getIbSeeds };
if (typeof window !== "undefined") void getIbSeeds();
