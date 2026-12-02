import { getFeeds, type Feed, type Registry } from "./feeds";
import { useStore } from "./store";

/**
 * The feed the screen of history entry `key` shows, or undefined until that screen has bound it. A show over a screen can
 * render before the screen does (their chunks come in either order), so this asks again when the registry's `bindings`
 * moves, and the reader re-renders only if this entry's feed is a different one.
 */
export function useBoundFrom(reg: Registry, key: string): Feed | undefined {
  return useStore(reg.bindings, () => reg.bound(key));
}

export const useBound = (key: string): Feed | undefined => useBoundFrom(getFeeds(), key);
