/**
 * The Inkbunny core (docs/inkbunny/ENGINEERING.md §3): reached only through `src/shell/lazy.ts`'s
 * `ibCore()`, so none of it is in the first load or in any e621 chunk (the import rule in
 * eslint.config.mjs). `IB_CHUNK` is the marker the OR.1 check looks for: with Inkbunny off, no script
 * the browser fetches contains it.
 */
export const IB_CHUNK = "ib-chunk-v1";

export { adaptSubmission, ibImage, isoTime, type IbSubmissionRaw } from "./adapt";
export { ibCall, ibEpoch, IbError, ibPausedUntil, isIbAbort, resetIbLane, setIbAccount, skipIbBackOff, type IbErrorKind } from "./client";
export { ibFeed, ibFeedKey, POPULAR_DAYS, searchFields, type IbFeedEnv, type IbFeedSpec, type IbOrder } from "./feeds";
export { IB_CAP, IbQueue, resetIbCap } from "./queue";
export { MergedQueue } from "./merge";
export { bothFavorites, bothFeedKey, bothFollowing, bothFollowingEnv } from "./bothFeeds";
export { heartFailure, ibHeart, READING_LINE, readingOnlyTap } from "./heart";
export { cachedSubmission, ibSubmission, rememberSubmission } from "./submission";

// The guest screens ride in the core's chunk: a chunk of their own would cost the first load its name (S1f).
export { BothFavoritesScreen, BothFollowingScreen, IbArtistBridge, IbArtistScreen, IbComicScreen, IbFavoritesScreen, IbFollowingScreen, IbResultsScreen, IbSearchPane, IbSignInSheet, IbWatchRows } from "@/screens/ib";
export { suggestArtists, suggestKeywords, parseArtists, parseKeywords, SUGGEST_DEBOUNCE_MS, SUGGEST_MIN } from "./suggest";

// S1h: a held tag on an Inkbunny post's page (the post page asks for its submission through `ibSubmission`, above)
export { onIbTag } from "@/screens/ib/tags";

// S2a: the sign-in (the sheet is above; the store and its sign-out here), made as the chunk loads so a sign-in
// kept on this device reaches the lane before any call
import { getIbSession } from "@/state/ib";
export { getIbSession };
void getIbSession();

// S3b: the member's Inkbunny favorites, found on e621, count in For You's profile; started as the chunk loads, so what the
// device kept reaches For You before its first ranking (a page only: the unit tests that load this file have no window)
import { getIbSeeds } from "@/state/ibSeeds";
export { getIbSeeds };
if (typeof window !== "undefined") void getIbSeeds();
