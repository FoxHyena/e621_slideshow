/**
 * How many favorites the signed-in Inkbunny account has, as far as the app has read (the first page of its favorites carries the
 * total). Kept so Search's "Your favorites" row on Both can say "1,284 on e621 · 312 on Inkbunny" (S5). Null until read.
 */
import { createStore } from "./store";

export const ibFavCount = createStore<{ user: string | null; n: number | null }>({ user: null, n: null });

/** The line under Your favorites on Both. */
export function bothFavLine(e6: number, ib: number | null): string | null {
  if (e6 <= 0 && ib === null) return null;
  const n = (x: number) => x.toLocaleString("en-US");
  return [e6 > 0 ? `${n(e6)} on e621` : null, ib !== null ? `${n(ib)} on Inkbunny` : null].filter(Boolean).join(" · ");
}
