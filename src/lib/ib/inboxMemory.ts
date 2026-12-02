import { normTime } from "./following";

/**
 * What Following remembers of the inbox (docs/inkbunny/DECISIONS.md, "Following remembers inbox posts"): Inkbunny's
 * unread inbox forgets a post the moment it is read on the website, so the app keeps the ids and inbox times it has
 * been sent and mixes them back in by time. Per signed-in account, on this device only; sign-out clears it. Every
 * read and write is guarded: storage that is full, off or full of something else reads as an empty memory.
 */

export const MEMORY_CAP = 1000;
const KEY = "e621.ib.inbox:";
const ID = /^[1-9]\d{0,9}$/;

/** One remembered post: its submission id and its inbox time (`normTime` form). */
export type Remembered = readonly [id: string, at: string];

const keyOf = (user: string) => KEY + user.toLowerCase();

const newestFirst = (a: Remembered, b: Remembered) => (a[1] === b[1] ? Number(b[0]) - Number(a[0]) : a[1] < b[1] ? 1 : -1);

/** The remembered posts of an account, newest inbox time first (ties: higher id first). Corrupt or foreign data is empty. */
export function list(user: string): Remembered[] {
  try {
    const raw = localStorage.getItem(keyOf(user));
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const byId = new Map<string, string>();
    for (const row of parsed) {
      if (!Array.isArray(row) || row.length !== 2) continue;
      const id = row[0];
      const at = typeof row[1] === "string" ? normTime(row[1]) : null;
      if (typeof id !== "string" || !ID.test(id) || at === null) continue;
      const had = byId.get(id);
      if (had === undefined || at > had) byId.set(id, at);
    }
    return [...byId].sort((a, b) => newestFirst(a, b)).slice(0, MEMORY_CAP);
  } catch {
    return [];
  }
}

function save(user: string, rows: Remembered[]): void {
  try {
    if (rows.length === 0) localStorage.removeItem(keyOf(user));
    else localStorage.setItem(keyOf(user), JSON.stringify(rows.slice(0, MEMORY_CAP)));
  } catch {
    // storage full or off: Following just won't remember
  }
}

/** Remember posts: a newer time for an id already held wins (Inkbunny re-adds an updated submission with a new time). */
export function remember(user: string, entries: Iterable<readonly [string, string | null | undefined]>): void {
  const before = list(user);
  const now = new Map<string, string>(before);
  for (const [id, raw] of entries) {
    const at = normTime(raw);
    if (!ID.test(id) || at === null) continue;
    const had = now.get(id);
    if (had === undefined || had < at) now.set(id, at);
  }
  const next = [...now].sort((a, b) => newestFirst(a, b)).slice(0, MEMORY_CAP);
  // nothing new that fits under the cap: leave the storage alone
  if (next.length === before.length && next.every((r, i) => r[0] === before[i][0] && r[1] === before[i][1])) return;
  save(user, next);
}

/** Forget posts (deleted, hidden from you, or by an artist you no longer watch). */
export function forget(user: string, ids: Iterable<string>): void {
  const drop = new Set(ids);
  if (drop.size === 0) return;
  const rows = list(user);
  const kept = rows.filter(([id]) => !drop.has(id));
  if (kept.length !== rows.length) save(user, kept);
}

/** Sign-out: one account's memory, or (no name) every account's on this device. */
export function clearInboxMemory(user?: string | null): void {
  try {
    if (user) return localStorage.removeItem(keyOf(user));
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(KEY)) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    // nothing to clear when storage is off
  }
}
