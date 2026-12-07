/**
 * The empty starting values `storage.ts` reads with, apart from the modules that use them (`sync.ts`, `weights.ts`), so the
 * first load, which reads settings through `storage.ts`, doesn't carry For You's sync and weighting code.
 */
import type { TagCache } from "./sync";
import type { Overrides } from "./weights";

export const EMPTY_TAG_CACHE: TagCache = { counts: {}, site: null };

export const NO_OVERRIDES: Overrides = { pinned: [], muted: [] };
