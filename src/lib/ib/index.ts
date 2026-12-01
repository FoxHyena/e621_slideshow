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
export { cachedSubmission, ibSubmission, rememberSubmission } from "./submission";

// The guest screens ride in the core's chunk: a chunk of their own would cost the first load its name (S1f).
export { IbArtistScreen, IbComicScreen, IbResultsScreen, IbSearchPane } from "@/screens/ib";
export { suggestArtists, suggestKeywords, parseArtists, parseKeywords, SUGGEST_DEBOUNCE_MS, SUGGEST_MIN } from "./suggest";

// S1h: one post by its submission (the post page, the viewer), and a held tag on an Inkbunny post's page
export { onIbTag } from "@/screens/ib/tags";
export { knownIbPost, loadIbPost, resetIbPosts, type IbPostFound } from "./post";
