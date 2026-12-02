/**
 * How much Inkbunny one browser shows in an hour (O12.4, UX §12, DECISIONS 2026-12-01): 600 distinct
 * submissions in any trailing 60 minutes. Each submission counts once, when a feed first takes it; the
 * same post met again (another feed, a reopened feed, Popular Week then Month) costs nothing. The record
 * (submission → when it was first counted) lives in sessionStorage so a reload doesn't start over; with
 * no storage it lives in memory only. Following (the inbox) never counts and is never stopped: its queues
 * don't call `admit`.
 */

/** Most distinct submissions shown in one window. */
export const IB_CAP = 600;
/** The feed comes back when this many places are free (a page of 100), not one: it would stop again at once. */
export const IB_RESUME_SLOTS = 100;
/** The window. */
export const IB_WINDOW_MS = 60 * 60 * 1000;
const KEY = "e621.ib.seen";

let record: Map<number, number> | null = null;
let clock: () => number = () => Date.now();

/** Tests: the clock (null restores the real one). */
export function setIbClock(c: (() => number) | null) {
  clock = c ?? (() => Date.now());
}

function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

function load(): Map<number, number> {
  const m = new Map<number, number>();
  try {
    const raw = store()?.getItem(KEY);
    const rows: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(rows)) for (const r of rows) if (Array.isArray(r) && Number.isInteger(r[0]) && Number.isFinite(r[1])) m.set(r[0], r[1]);
  } catch {
    // unreadable: an empty record
  }
  return m;
}

function save(m: Map<number, number>) {
  try {
    store()?.setItem(KEY, JSON.stringify([...m]));
  } catch {
    // full or blocked: counted in memory for this page only
  }
}

/** The record, with what is older than the window dropped. */
function current(): Map<number, number> {
  const now = clock();
  const m = (record ??= load());
  let dropped = false;
  for (const [sub, at] of m) {
    if (now - at >= IB_WINDOW_MS || at > now + IB_WINDOW_MS) {
      m.delete(sub);
      dropped = true;
    }
  }
  if (dropped) save(m);
  return m;
}

/**
 * Counts a submission if the window has room for it. True when it is counted already (free) or has just
 * been; false when the window is full and this one is new.
 */
export function admit(sub: number): boolean {
  const m = current();
  if (m.has(sub)) return true;
  if (m.size >= IB_CAP) return false;
  m.set(sub, clock());
  save(m);
  return true;
}

/** Submissions counted in the window now. */
export function ibCounted(): number {
  return current().size;
}

/** When the window has room for a page again (the `IB_RESUME_SLOTS`-th oldest count ages out), or null when it has room now. */
export function ibResumeAt(): number | null {
  const m = current();
  if (m.size < IB_CAP) return null;
  const times = [...m.values()].sort((a, b) => a - b);
  return times[Math.min(IB_RESUME_SLOTS, times.length) - 1] + IB_WINDOW_MS;
}

/** Tests: a new visit (the record and its storage forgotten); `memoryOnly` forgets the memory alone, as a reload does. */
export function resetIbCap(memoryOnly = false) {
  record = null;
  if (memoryOnly) return;
  try {
    store()?.removeItem(KEY);
  } catch {
    // nothing stored
  }
}
