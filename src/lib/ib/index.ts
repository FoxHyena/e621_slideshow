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
export { IbQueue } from "./queue";
export { IB_CAP, IB_RESUME_SLOTS, IB_WINDOW_MS, ibCounted, ibResumeAt, resetIbCap, setIbClock } from "./visit";
export { MergedQueue } from "./merge";
export { bothFavorites, bothFeedKey, bothFollowing, bothFollowingEnv, bothSearch, bothSearchKey } from "./bothFeeds";
export { heartFailure, heartNote, heartSignInOffer, ibHeart, READING_LINE, readingOnlyTap } from "./heart";
export { cachedSubmission, freshSubmission, ibSubmission, rememberSubmission, resetSubmissions, staleSubmission } from "./submission";

// the same page on the other site, for the site switch (src/shell/switchTo.ts)
export { crossTo, type Crossing } from "./cross";

// The guest screens ride in the core's chunk: a chunk of their own would cost the first load its name (S1f).
export { BothFavoritesScreen, BothFollowingScreen, BothResultsScreen, BothSearchForm, IbArtistBridge, IbArtistScreen, IbComicScreen, IbFavoritesScreen, IbFollowingScreen, IbPopularScreen, IbResultsScreen, IbNag, IbOpenPill, IbPhotoMark, IbSearchPane, IbSignInSheet, IbWatchRows, SignInE621Row } from "@/screens/ib";
export { suggestArtists, suggestKeywords, parseArtists, parseKeywords, SUGGEST_DEBOUNCE_MS, SUGGEST_MIN } from "./suggest";

// S1h: a held tag on an Inkbunny post's page (the post page asks for its submission through `ibSubmission`, above)
export { onIbTag } from "@/screens/ib/tags";

// S2a, S3b: what a chunk starts as it loads (boot.ts: the session, the seeds' sign-out), shared with the inbox's own entry (inbox.ts)
import { getIbSession } from "./boot";
export { getIbSession };
// the seeds themselves (and with them e621's profile) only in the core: For You and Artists ask for them (`ibSeedsWait.ts`)
export { getIbSeeds } from "@/state/ibSeeds";
