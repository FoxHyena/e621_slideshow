/**
 * Artists' Inkbunny user ids as the submissions this visit read carry them (`user_id` of `api_submissions`), so Watch on an
 * artist's page or a card already knows the id it writes with, and doesn't first ask the lane for it while "Watching …" shows
 * (P6, 2026-12-07). By name, case-blind. A small, visit-long map; Watch still looks a name up when it isn't here.
 */
const ids = new Map<string, string>();
/** Names kept at most (the oldest go first). */
const MAX = 2000;
const ID = /^[1-9]\d{0,11}$/;

export function noteArtistId(name: unknown, id: unknown) {
  if (typeof name !== "string" || !name) return;
  const v = typeof id === "number" ? String(id) : id;
  if (typeof v !== "string" || !ID.test(v)) return;
  const k = name.toLowerCase();
  if (ids.get(k) === v) return;
  ids.delete(k);
  ids.set(k, v);
  while (ids.size > MAX) ids.delete(ids.keys().next().value!);
}

export const knownArtistId = (name: string): string | null => ids.get(name.toLowerCase()) ?? null;

/** Tests: a new visit. */
export function resetArtistIds() {
  ids.clear();
}
