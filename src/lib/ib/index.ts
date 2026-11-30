/**
 * The Inkbunny core (docs/inkbunny/ENGINEERING.md §3): reached only through `src/shell/lazy.ts`'s
 * `ibCore()`, so none of it is in the first load or in any e621 chunk (the import rule in
 * eslint.config.mjs). `IB_CHUNK` is the marker the OR.1 check looks for: with Inkbunny off, no script
 * the browser fetches contains it.
 */
export const IB_CHUNK = "ib-chunk-v1";

export { adaptSubmission, ibImage, isoTime, type IbSubmissionRaw } from "./adapt";
export { ibCall, ibEpoch, IbError, isIbAbort, resetIbLane, setIbAccount, skipIbBackOff, type IbErrorKind } from "./client";
export { ibFeed, ibFeedKey, searchFields, type IbFeedEnv, type IbFeedSpec } from "./feeds";
export { IB_CAP, IbQueue, resetIbCap } from "./queue";
